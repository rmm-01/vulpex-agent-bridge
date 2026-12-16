import { errorHttpProveedor, esperarConSenal, iterarSse } from './sse.js';

function unirUrl(base, ruta) {
  const limpia = String(base || '').replace(/\/+$/, '');
  return `${limpia}${ruta}`;
}

function mapearMensajes(mensajes) {
  const salida = [];
  for (const mensaje of mensajes) {
    if (mensaje.role === 'user') {
      salida.push({ role: 'user', content: [{ type: 'text', text: String(mensaje.content || '') }] });
    } else if (mensaje.role === 'assistant') {
      const bloques = [];
      if (mensaje.content) bloques.push({ type: 'text', text: String(mensaje.content) });
      for (const llamada of mensaje.toolCalls || []) {
        bloques.push({ type: 'tool_use', id: llamada.id, name: llamada.nombre, input: llamada.argumentos || {} });
      }
      if (bloques.length) salida.push({ role: 'assistant', content: bloques });
    } else if (mensaje.role === 'tool') {
      const bloque = {
        type: 'tool_result',
        tool_use_id: mensaje.toolCallId,
        content: typeof mensaje.content === 'string' ? mensaje.content : JSON.stringify(mensaje.content),
      };
      if (mensaje.isError) bloque.is_error = true;
      const ultimo = salida.at(-1);
      if (ultimo && ultimo.role === 'user' && Array.isArray(ultimo.content)) ultimo.content.push(bloque);
      else salida.push({ role: 'user', content: [bloque] });
    }
  }
  return salida;
}

export function crearProveedorAnthropic(perfil, { fetchImpl = fetch } = {}) {
  const url = perfil.baseUrl.endsWith('/v1')
    ? unirUrl(perfil.baseUrl, '/messages')
    : unirUrl(perfil.baseUrl, '/v1/messages');

  async function chat({ system, messages, tools = [], signal, onEvent }) {
    const cuerpo = {
      model: perfil.model,
      max_tokens: 1200,
      system,
      messages: mapearMensajes(messages),
      stream: true,
    };
    if (tools.length) {
      cuerpo.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
    }
    const respuesta = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': perfil.apiKey,
        'anthropic-version': '2023-06-01',
        ...(perfil.headers || {}),
      },
      body: JSON.stringify(cuerpo),
      signal,
    });
    if (!respuesta.ok) throw await errorHttpProveedor(respuesta, 'Anthropic');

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
      if (evento.event === 'error' || payload.type === 'error') {
        throw new Error(`Anthropic: ${payload.error?.message || 'error de streaming'}`);
      }
      if (payload.type === 'message_start') {
        usage.inputTokens = payload.message?.usage?.input_tokens || 0;
      } else if (payload.type === 'content_block_start') {
        const bloque = payload.content_block;
        if (bloque?.type === 'tool_use') {
          herramientasPorIndice.set(payload.index, {
            id: bloque.id, nombre: bloque.name, argumentosTexto: '',
          });
        }
      } else if (payload.type === 'content_block_delta') {
        const delta = payload.delta || {};
        if (delta.type === 'text_delta' && delta.text) {
          texto += delta.text;
          onEvent?.({ type: 'text', delta: delta.text });
        } else if (delta.type === 'input_json_delta') {
          const actual = herramientasPorIndice.get(payload.index);
          if (actual) actual.argumentosTexto += delta.partial_json || '';
        }
      } else if (payload.type === 'message_delta') {
        if (payload.delta?.stop_reason) stopReason = payload.delta.stop_reason;
        if (payload.usage?.output_tokens != null) usage.outputTokens = payload.usage.output_tokens;
      }
    }

    const toolCalls = [...herramientasPorIndice.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, item]) => {
        let argumentos = {};
        if (item.argumentosTexto.trim()) {
          try {
            argumentos = JSON.parse(item.argumentosTexto);
          } catch {
            throw new Error(`Anthropic devolvió argumentos inválidos para "${item.nombre}".`);
          }
        }
        return { id: item.id, nombre: item.nombre, argumentos };
      });
    return { texto, toolCalls, usage, stopReason: stopReason || (toolCalls.length ? 'tool_use' : 'end_turn') };
  }

  return { id: perfil.id, family: 'anthropic', model: perfil.model, chat };
}

export { mapearMensajes as mapearMensajesAnthropic };
