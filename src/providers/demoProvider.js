import { esperarConSenal } from './sse.js';

const fmt = (valor) => new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 }).format(valor);

function normalizar(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function textoAyuda() {
  return 'Soy el agente de demostración de Vulpex Agent Bridge. Puedo consultar ventas, stock crítico, equipos en taller, buscar documentos, preparar una propuesta de reposición o recordar una preferencia. Prueba con: "¿Cuánto vendimos este mes?".';
}

function redactarResultado(nombre, contenido) {
  if (contenido && typeof contenido === 'object' && contenido.error) {
    return `No pude completar la herramienta: ${contenido.error}.`;
  }
  if (nombre === 'erp_consultar_ventas') {
    return `En ${contenido.periodo} las ventas suman ${fmt(contenido.total)} ${contenido.moneda} en ${contenido.lineas?.length || 0} líneas.`;
  }
  if (nombre === 'erp_stock_critico') {
    const productos = contenido.productos || [];
    const urgentes = productos.slice(0, 2).map((p) => p.producto).join(' y ');
    return `Hay ${productos.length} productos por debajo del stock mínimo.${urgentes ? ` Los más urgentes son ${urgentes}.` : ''}`;
  }
  if (nombre === 'erp_equipos_taller') {
    const taller = (contenido.equipos || []).filter((e) => e.estado === 'En taller');
    const primero = taller[0];
    return `Hay ${taller.length} equipos en taller.${primero ? ` El de más días es ${primero.equipo} (${primero.diasEnTaller} días).` : ''}`;
  }
  if (nombre === 'erp_proponer_reposicion') {
    const propuesta = contenido.propuesta || {};
    return `Preparé la propuesta ${propuesta.id || ''} de "${propuesta.titulo || 'reposición'}" con ${propuesta.items?.length || 0} productos. Queda pendiente de aprobación humana.`;
  }
  if (nombre === 'docs_buscar') {
    const docs = contenido.resultados || [];
    if (!docs.length) return 'No encontré documentos relacionados en la base ficticia.';
    return `Encontré ${docs.length} documentos: ${docs.map((d) => d.titulo).join('; ')}.`;
  }
  if (nombre === 'memoria_recordar') {
    return `Listo, recordaré: "${contenido.texto}".`;
  }
  return 'Listo, consulta completada.';
}

function elegirHerramienta(mensaje, disponibles) {
  const consulta = normalizar(mensaje);
  if (!consulta || /^(hola|ayuda|que puedes|que sabes|buenas)/.test(consulta)) return { texto: textoAyuda() };

  let nombre = null;
  let argumentos = {};
  if (/(recuerda|recuerdame|prefiero|preferencia)/.test(consulta)) {
    nombre = 'memoria_recordar';
    argumentos = { texto: String(mensaje).trim().slice(0, 240) };
  } else if (/(documento|manual|politica|guia|procedimiento)/.test(consulta)) {
    nombre = 'docs_buscar';
    argumentos = { consulta: String(mensaje).trim().slice(0, 120) };
  } else if (/(equipo|taller|mantenimiento|flota|vehiculo|averi)/.test(consulta)) {
    nombre = 'erp_equipos_taller';
  } else if (/(propuesta|reponer|reposicion|compra)/.test(consulta)) {
    nombre = 'erp_proponer_reposicion';
    argumentos = { prioridad: /urgente|alta/.test(consulta) ? 'alta' : 'normal' };
  } else if (/(venta|vend|ingreso|factur)/.test(consulta)) {
    nombre = 'erp_consultar_ventas';
  } else if (/(stock|inventario|almacen|critico|minimo)/.test(consulta)) {
    nombre = 'erp_stock_critico';
  }
  if (!nombre) return { texto: textoAyuda() };
  if (!disponibles.has(nombre)) {
    return { texto: 'Tu rol no tiene permiso para esa consulta. Prueba con otra pregunta o cambia de usuario.' };
  }
  return { toolCall: { id: `demo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, nombre, argumentos } };
}

export function crearProveedorDemo({ delayMs = 12 } = {}) {
  async function chat({ messages, tools = [], signal, onEvent }) {
    const ultimo = messages.at(-1);
    const disponibles = new Set(tools.map((t) => t.name));

    if (ultimo?.role === 'tool') {
      const asistentePrevio = [...messages].reverse().find((m) => m.role === 'assistant' && m.toolCalls?.length);
      const llamada = asistentePrevio?.toolCalls.find((t) => t.id === ultimo.toolCallId) || asistentePrevio?.toolCalls[0];
      const texto = redactarResultado(llamada?.nombre || '', ultimo.content || {});
      const partes = texto.match(/.{1,36}(\s|$)/g) || [texto];
      for (const parte of partes) {
        if (signal?.aborted) throw new Error('cancelado');
        await esperarConSenal(delayMs, signal);
        onEvent?.({ type: 'text', delta: parte });
      }
      return {
        texto,
        toolCalls: [],
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: 'end_turn',
      };
    }

    if (ultimo?.role === 'user') {
      const decision = elegirHerramienta(ultimo.content, disponibles);
      if (decision.toolCall) {
        return {
          texto: '',
          toolCalls: [decision.toolCall],
          usage: { inputTokens: 0, outputTokens: 0 },
          stopReason: 'tool_use',
        };
      }
      const texto = decision.texto;
      const partes = texto.match(/.{1,36}(\s|$)/g) || [texto];
      for (const parte of partes) {
        if (signal?.aborted) throw new Error('cancelado');
        await esperarConSenal(delayMs, signal);
        onEvent?.({ type: 'text', delta: parte });
      }
      return {
        texto,
        toolCalls: [],
        usage: { inputTokens: 0, outputTokens: 0 },
        stopReason: 'end_turn',
      };
    }

    return { texto: textoAyuda(), toolCalls: [], usage: { inputTokens: 0, outputTokens: 0 }, stopReason: 'end_turn' };
  }

  return { id: 'demo', family: 'demo', model: 'demo-local', chat };
}

export { elegirHerramienta as elegirHerramientaDemo };
