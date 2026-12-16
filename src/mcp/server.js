import { permiteHerramienta, normalizarRol } from './permissions.js';
import { validarEsquema } from './tools.js';

export function crearMcp({ herramientas, store }) {
  const porNombre = new Map(herramientas.map((h) => [h.name, h]));

  function definicionesParaRol(rol) {
    return herramientas
      .filter((h) => permiteHerramienta(rol, h.name))
      .map((h) => ({ name: h.name, description: h.description, inputSchema: h.inputSchema }));
  }

  async function ejecutarHerramienta(nombre, argumentos, ctx) {
    const herramienta = porNombre.get(nombre);
    const rol = normalizarRol(ctx.rol);
    const inicio = Date.now();
    if (!herramienta || !permiteHerramienta(rol, nombre)) {
      store.registrarAuditoria({
        usuarioId: ctx.usuarioId, usuario: ctx.usuario, rol,
        accion: 'MCP_DENEGADO', herramienta: nombre, duracionMs: 0,
        detalle: 'Herramienta no permitida para el rol.',
      });
      return { error: true, mensaje: `Herramienta "${nombre}" no permitida para el rol ${rol}.` };
    }
    const errorEsquema = validarEsquema(argumentos || {}, herramienta.inputSchema);
    if (errorEsquema) {
      store.registrarAuditoria({
        usuarioId: ctx.usuarioId, usuario: ctx.usuario, rol,
        accion: 'MCP_ERROR', herramienta: nombre, duracionMs: Date.now() - inicio,
        detalle: errorEsquema,
      });
      return { error: true, mensaje: `Argumentos inválidos: ${errorEsquema}` };
    }
    try {
      const resultado = await herramienta.execute(argumentos || {}, ctx);
      store.incrementarMetrica('llamadasHerramienta');
      store.registrarAuditoria({
        usuarioId: ctx.usuarioId, usuario: ctx.usuario, rol,
        accion: 'MCP_TOOL', herramienta: nombre, duracionMs: Date.now() - inicio,
        detalle: 'OK',
      });
      return { resultado };
    } catch (error) {
      store.registrarAuditoria({
        usuarioId: ctx.usuarioId, usuario: ctx.usuario, rol,
        accion: 'MCP_ERROR', herramienta: nombre, duracionMs: Date.now() - inicio,
        detalle: 'Error interno de herramienta.',
      });
      return { error: true, mensaje: error?.message || 'Error al ejecutar la herramienta.' };
    }
  }

  async function manejarRpc(mensaje, ctx) {
    if (!mensaje || typeof mensaje !== 'object' || mensaje.jsonrpc !== '2.0' || typeof mensaje.method !== 'string') {
      return { jsonrpc: '2.0', id: mensaje?.id ?? null, error: { code: -32600, message: 'Solicitud JSON-RPC inválida.' } };
    }
    const { id, method, params = {} } = mensaje;
    if (method === 'notifications/initialized') return null;
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params.protocolVersion || '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'vulpex-agent-bridge', version: '1.0.0' },
        },
      };
    }
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: definicionesParaRol(normalizarRol(ctx.rol)) } };
    }
    if (method === 'tools/call') {
      const nombre = params?.name;
      if (typeof nombre !== 'string') {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Parámetro "name" requerido.' } };
      }
      const salida = await ejecutarHerramienta(nombre, params.arguments || {}, ctx);
      if (salida.error) {
        return {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: salida.mensaje }], isError: true },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(salida.resultado) }],
          structuredContent: salida.resultado,
          isError: false,
        },
      };
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Método no soportado: ${method}` } };
  }

  return { definicionesParaRol, ejecutarHerramienta, manejarRpc, herramientas };
}
