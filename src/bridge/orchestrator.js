import { crearTokenAgente } from '../auth/jwt.js';

function sanitizarError(error, secretos) {
  let mensaje = String(error?.message || 'error interno');
  for (const secreto of secretos) {
    if (secreto) mensaje = mensaje.split(secreto).join('[oculta]');
  }
  return mensaje.slice(0, 300);
}

function systemPrompt({ usuario, config, preferencias }) {
  const lineas = [
    `Eres el agente del ERP de demostración "Vulpex Agent Bridge" (proveedor ${config.provider.id}, modelo ${config.provider.model}).`,
    `Usuario autenticado: ${usuario.nombre} (@${usuario.usuario}), rol ${usuario.rol}.`,
    'Usa las herramientas disponibles cuando necesites datos del ERP o documentos. No inventes cifras: si una herramienta falla o no tienes permiso, dilo claramente.',
    'Todos los datos son ficticios y las herramientas son de solo lectura o crean borradores que requieren aprobación humana.',
    'Responde en español, de forma breve y concreta.',
  ];
  if (preferencias?.length) {
    lineas.push(`Preferencias recordadas del usuario: ${preferencias.join('; ')}.`);
  }
  return lineas.join('\n');
}

export function crearOrquestador({ config, provider, mcp, store }) {
  async function ejecutar({ usuario, mensaje, conversacionId, emitir, signal }) {
    const inicio = Date.now();
    let conversacion;
    if (conversacionId) {
      conversacion = store.obtenerConversacion(conversacionId, usuario.id);
      if (!conversacion) {
        const error = new Error('La conversación no existe o no pertenece al usuario.');
        error.code = 'conversacion-no-encontrada';
        throw error;
      }
    } else {
      conversacion = store.crearConversacion({ usuarioId: usuario.id, rol: usuario.rol, titulo: mensaje });
    }

    const preferencias = store.obtenerPreferencias(usuario.id);
    const sistema = systemPrompt({ usuario, config, preferencias });
    const herramientas = mcp.definicionesParaRol(usuario.rol);
    const nombresHerramientas = herramientas.map((h) => h.name);
    const tokenAgente = crearTokenAgente(
      { ...usuario, id: usuario.id, conversacionId: conversacion.id, herramientas: nombresHerramientas },
      config,
    );

    emitir('inicio', {
      conversacionId: conversacion.id,
      proveedor: provider.id,
      modelo: provider.model,
    });
    emitir('token', {
      emitido: true,
      audiencia: 'mcp',
      expiraEnSegundos: tokenAgente.expiraEnSegundos,
      herramientasPermitidas: nombresHerramientas.length,
    });

    const transcripcion = [...conversacion.transcripcion, { role: 'user', content: mensaje }];
    const ctxAgente = {
      usuarioId: usuario.id,
      usuario: usuario.usuario,
      nombre: usuario.nombre,
      rol: usuario.rol,
      jti: tokenAgente.jti,
      conversacionId: conversacion.id,
    };

    let finalTexto = '';
    let pasos = 0;
    store.incrementarMetrica('chats');
    try {
      while (pasos < config.maxSteps) {
        if (signal?.aborted) throw new Error('cancelado');
        pasos += 1;
        store.incrementarMetrica('iteracionesModelo');
        const respuesta = await provider.chat({
          system: sistema,
          messages: transcripcion,
          tools: herramientas,
          signal,
          onEvent: (evento) => {
            if (evento?.type === 'text' && evento.delta) emitir('texto', { delta: evento.delta });
          },
        });
        const texto = String(respuesta.texto || '');
        const toolCalls = Array.isArray(respuesta.toolCalls) ? respuesta.toolCalls : [];
        transcripcion.push({ role: 'assistant', content: texto, toolCalls });
        if (toolCalls.length === 0) {
          finalTexto = texto;
          break;
        }
        for (const llamada of toolCalls) {
          if (signal?.aborted) throw new Error('cancelado');
          const nombre = llamada.nombre || llamada.name;
          const argumentos = llamada.argumentos && typeof llamada.argumentos === 'object' ? llamada.argumentos : {};
          const inicioHerramienta = Date.now();
          emitir('herramienta', { nombre, estado: 'ejecutando' });
          const salida = await mcp.ejecutarHerramienta(nombre, argumentos, ctxAgente);
          if (salida.error) {
            transcripcion.push({
              role: 'tool', toolCallId: llamada.id, nombre,
              content: { error: salida.mensaje }, isError: true,
            });
            emitir('herramienta', {
              nombre, estado: 'error', duracionMs: Date.now() - inicioHerramienta, mensaje: salida.mensaje,
            });
          } else {
            transcripcion.push({
              role: 'tool', toolCallId: llamada.id, nombre, content: salida.resultado,
            });
            emitir('herramienta', { nombre, estado: 'ok', duracionMs: Date.now() - inicioHerramienta });
          }
        }
      }
      if (!finalTexto) {
        finalTexto = 'Alcancé el máximo de pasos permitido sin completar la respuesta.';
        emitir('texto', { delta: finalTexto });
      }
      store.guardarTranscripcion(conversacion.id, transcripcion);
      store.registrarAuditoria({
        usuarioId: usuario.id, usuario: usuario.usuario, rol: usuario.rol,
        accion: 'CHAT', proveedor: provider.id, modelo: provider.model,
        pasos, duracionMs: Date.now() - inicio, detalle: 'OK',
      });
      emitir('fin', {
        conversacionId: conversacion.id,
        texto: finalTexto,
        pasos,
        proveedor: provider.id,
        modelo: provider.model,
      });
      return { conversacionId: conversacion.id, texto: finalTexto, pasos };
    } catch (error) {
      const cancelado = error?.message === 'cancelado' || signal?.aborted;
      const mensaje = cancelado
        ? 'Ejecución cancelada.'
        : sanitizarError(error, [config.provider.apiKey, config.jwtSecret]);
      store.registrarAuditoria({
        usuarioId: usuario.id, usuario: usuario.usuario, rol: usuario.rol,
        accion: cancelado ? 'CANCELADO' : 'ERROR_CHAT', proveedor: provider.id, modelo: provider.model,
        pasos, duracionMs: Date.now() - inicio, detalle: mensaje,
      });
      const fallo = new Error(mensaje);
      fallo.cancelado = cancelado;
      fallo.pasos = pasos;
      throw fallo;
    }
  }

  return { ejecutar };
}
