import { errorHttpProveedor, iterarSse } from './sse.js';

function unirUrl(base, ruta) {
  return `${String(base || '').replace(/\/+$/, '')}${ruta}`;
}

function mapearMensajes(system, mensajes) {
  const salida = [];
  if (system) salida.push({ role: 'system', content: String(system) });
  for (const mensaje of mensajes) {
    if (mensaje.role === 'user') {
      salida.push({ role: 'user', content: String(mensaje.content || '') });
    } else if (mensaje.role === 'assistant') {
      const fila = { role: 'assistant', content: mensaje.content || null };
      if (mensaje.toolCalls?.length) {
        fila.tool_calls = mensaje.toolCalls.map((llamada) => ({
          id: llamada.id,
          type: 'function',
          function: { name: llamada.nombre, arguments: JSON.stringify(llamada.argumentos || {}) },
        }));
      }
      salida.push(fila);
    } else if (mensaje.role === 'tool') {
      salida.push({
        role: 'tool',
        tool_call_id: mensaje.toolCallId,
        content: typeof mensaje.content === 'string' ? mensaje.content : JSON.stringify(mensaje.content),
      });
    }
  }
  return salida;
}

export function crearProveedorOpenAICompatible(perfil, { fetchImpl = fetch } = {}) {
  const url = unirUrl(perfil.baseUrl, '/chat/completions');

  async function chat({ system, messages, tools = [], signal, onEvent }) {
    const cuerpo = {
      model: perfil.model,
      messages: mapearMensajes(system, messages),
      stream: true,
    };
    if (tools.length) {
      cuerpo.tools = tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.inputSchema },
      }));
      cuerpo.tool_choice = 'auto';
    }
    const respuesta = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${perfil.apiKey}`,
        ...(perfil.headers || {}),
      },
      body: JSON.stringify(cuerpo),
      signal,
    });
    if (!respuesta.ok) throw await errorHttpProveedor(respuesta, `Proveedor ${perfil.id}`);
    if (!respuesta.headers?.get?.('content-type')?.includes('text/event-stream')) {
      // Algunos gateways ignoran stream=true y responden JSON completo.
      const datos = await respuesta.json();
      const eleccion = datos.choices?.[0];
      const contenido = eleccion?.message?.content || '';
      if (contenido) onEvent?.({ type: 'text', delta: contenido });
      const toolCalls = (eleccion?.message?.tool_calls || []).map((tc) => ({
        id: tc.id,
        nombre: tc.function?.name,
        argumentos: parsearArgumentos(tc.function?.arguments),
      }));
      return {
        texto: contenido,
        toolCalls,
        usage: {
          inputTokens: datos.usage?.prompt_tokens || 0,
          outputTokens: datos.usage?.completion_tokens || 0,
        },
        stopReason: eleccion?.finish_reason || (toolCalls.length ? 'tool_calls' : 'stop'),
      };
    }

    let texto = '';
    let stopReason = null;
    const usage = { inputTokens: 0, outputTokens: 0 };
    const herramientasPorIndice = new Map();

    for await (const evento of iterarSse(respuesta)) {
      if (!evento.data || evento.data === '[DONE]') continue;
      let payload;
      try {
        payload = JSON.parse(evento.data);
      } catch {
        continue;
      }
      if (payload.error) {
        throw new Error(`${perfil.id}: ${payload.error.message || 'error de streaming'}`);
      }
      if (payload.usage) {
        usage.inputTokens = payload.usage.prompt_tokens ?? usage.inputTokens;
        usage.outputTokens = payload.usage.completion_tokens ?? usage.outputTokens;
      }
      const eleccion = payload.choices?.[0];
      if (!eleccion) continue;
      if (eleccion.finish_reason) stopReason = eleccion.finish_reason;
      const delta = eleccion.delta || {};
      if (typeof delta.content === 'string' && delta.content) {
        texto += delta.content;
        onEvent?.({ type: 'text', delta: delta.content });
      }
      for (const fragmento of delta.tool_calls || []) {
        const indice = fragmento.index ?? herramientasPorIndice.size;
        let actual = herramientasPorIndice.get(indice);
        if (!actual) {
          actual = { id: fragmento.id || `call_${indice}_${Date.now()}`, nombre: '', argumentosTexto: '' };
          herramientasPorIndice.set(indice, actual);
        }
        if (fragmento.id) actual.id = fragmento.id;
        if (fragmento.function?.name) actual.nombre += fragmento.function.name;
        if (fragmento.function?.arguments) actual.argumentosTexto += fragmento.function.arguments;
      }
    }

    const toolCalls = [...herramientasPorIndice.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, item]) => ({
        id: item.id,
        nombre: item.nombre,
        argumentos: parsearArgumentos(item.argumentosTexto),
      }));
    return { texto, toolCalls, usage, stopReason: stopReason || (toolCalls.length ? 'tool_calls' : 'stop') };
  }

  return { id: perfil.id, family: 'openai-compatible', model: perfil.model, chat };
}

function parsearArgumentos(texto) {
  if (!texto || !String(texto).trim()) return {};
  try {
    const valor = JSON.parse(texto);
    return valor && typeof valor === 'object' ? valor : {};
  } catch {
    throw new Error('El proveedor devolvió argumentos JSON inválidos en una herramienta.');
  }
}

export { mapearMensajes as mapearMensajesOpenAI };
