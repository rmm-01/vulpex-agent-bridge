import test from 'node:test';
import assert from 'node:assert/strict';
import { crearProveedorDemo } from '../src/providers/demoProvider.js';
import { crearProveedorAnthropic } from '../src/providers/anthropicProvider.js';
import { crearProveedorOpenAICompatible } from '../src/providers/openaiCompatibleProvider.js';

const herramientasDemo = [
  { name: 'erp_consultar_ventas', description: 'Ventas', inputSchema: { type: 'object', properties: {} } },
  { name: 'erp_stock_critico', description: 'Stock', inputSchema: { type: 'object', properties: {} } },
  { name: 'docs_buscar', description: 'Docs', inputSchema: { type: 'object', properties: { consulta: { type: 'string' } }, required: ['consulta'] } },
  { name: 'memoria_recordar', description: 'Memoria', inputSchema: { type: 'object', properties: { texto: { type: 'string' } }, required: ['texto'] } },
];

function respuestaSse(texto) {
  return new Response(texto, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

test('proveedor demo emite tool_call y luego redacta el resultado', async () => {
  const demo = crearProveedorDemo({ delayMs: 0 });
  const eventos = [];
  const decision = await demo.chat({
    system: 'test', messages: [{ role: 'user', content: '¿Cuánto vendimos este mes?' }],
    tools: herramientasDemo, onEvent: (e) => eventos.push(e),
  });
  assert.equal(decision.toolCalls.length, 1);
  assert.equal(decision.toolCalls[0].nombre, 'erp_consultar_ventas');

  const final = await demo.chat({
    system: 'test',
    messages: [
      { role: 'user', content: '¿Cuánto vendimos este mes?' },
      { role: 'assistant', content: '', toolCalls: decision.toolCalls },
      { role: 'tool', toolCallId: decision.toolCalls[0].id, nombre: 'erp_consultar_ventas', content: { periodo: 'Noviembre 2026', moneda: 'USD', total: 184250, lineas: [{ linea: 'A' }, { linea: 'B' }, { linea: 'C' }] } },
    ],
    tools: herramientasDemo, onEvent: (e) => eventos.push(e),
  });
  assert.equal(final.toolCalls.length, 0);
  assert.match(final.texto, /184[.,]250 USD/);
  assert.ok(eventos.some((e) => e.type === 'text'));

  const sinPermiso = await demo.chat({
    system: 'test', messages: [{ role: 'user', content: 'Genera una propuesta para reponer stock' }],
    tools: herramientasDemo, onEvent: () => {},
  });
  assert.equal(sinPermiso.toolCalls.length, 0);
  assert.match(sinPermiso.texto, /no tiene permiso/);
});

test('proveedor Anthropic arma la petición nativa y parsea texto + tool_use en streaming', async () => {
  let capturado = null;
  const fetchFalso = async (url, opciones) => {
    capturado = { url, headers: opciones.headers, body: JSON.parse(opciones.body) };
    return respuestaSse([
      'event: message_start',
      'data: {"type":"message_start","message":{"usage":{"input_tokens":12}}}',
      '',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Reviso "}}',
      '',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"erp_stock_critico","input":{}}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"x\\":1}"}}',
      '',
      'event: message_delta',
      'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":7}}',
      '',
      '',
    ].join('\n'));
  };
  const proveedor = crearProveedorAnthropic(
    { id: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'sk-ant-demo', model: 'claude-demo', headers: { 'X-Extra': '1' } },
    { fetchImpl: fetchFalso },
  );
  const deltas = [];
  const r = await proveedor.chat({
    system: 'Eres demo',
    messages: [
      { role: 'user', content: '¿Qué stock está crítico?' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'a1', nombre: 'erp_consultar_ventas', argumentos: {} }] },
      { role: 'tool', toolCallId: 'a1', nombre: 'erp_consultar_ventas', content: { total: 10 } },
    ],
    tools: herramientasDemo,
    onEvent: (e) => deltas.push(e.delta),
  });
  assert.equal(capturado.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(capturado.headers['x-api-key'], 'sk-ant-demo');
  assert.equal(capturado.headers['anthropic-version'], '2023-06-01');
  assert.equal(capturado.headers['X-Extra'], '1');
  assert.equal(capturado.body.stream, true);
  assert.equal(capturado.body.tools[0].input_schema.type, 'object');
  assert.equal(capturado.body.messages[1].content[0].type, 'tool_use');
  assert.equal(capturado.body.messages[2].content[0].type, 'tool_result');
  assert.equal(r.texto, 'Reviso ');
  assert.deepEqual(deltas, ['Reviso ']);
  assert.deepEqual(r.toolCalls, [{ id: 'toolu_1', nombre: 'erp_stock_critico', argumentos: { x: 1 } }]);
  assert.equal(r.usage.inputTokens, 12);
  assert.equal(r.usage.outputTokens, 7);
});

test('proveedor OpenAI-compatible (OpenRouter/OpenCode) parsea tool_calls fragmentados', async () => {
  let capturado = null;
  const fetchFalso = async (url, opciones) => {
    capturado = { url, headers: opciones.headers, body: JSON.parse(opciones.body) };
    return respuestaSse([
      'data: {"choices":[{"delta":{"content":"Buscando "}}]}',
      '',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"docs_buscar","arguments":"{\\"consulta\\":"}}]}}]}',
      '',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"inventario\\"}"}}]}}]}',
      '',
      'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":20,"completion_tokens":9}}',
      '',
      'data: [DONE]',
      '',
      '',
    ].join('\n'));
  };
  const proveedor = crearProveedorOpenAICompatible(
    {
      id: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-demo',
      model: 'demo/modelo', headers: { 'HTTP-Referer': 'https://demo.local' },
    },
    { fetchImpl: fetchFalso },
  );
  const r = await proveedor.chat({
    system: 'Eres demo',
    messages: [
      { role: 'user', content: 'Busca inventario' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'prev', nombre: 'erp_consultar_ventas', argumentos: {} }] },
      { role: 'tool', toolCallId: 'prev', nombre: 'erp_consultar_ventas', content: { total: 5 } },
    ],
    tools: herramientasDemo,
    onEvent: () => {},
  });
  assert.equal(capturado.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(capturado.headers.Authorization, 'Bearer sk-or-demo');
  assert.equal(capturado.headers['HTTP-Referer'], 'https://demo.local');
  assert.equal(capturado.body.messages[0].role, 'system');
  assert.equal(capturado.body.messages[2].tool_calls[0].function.name, 'erp_consultar_ventas');
  assert.equal(capturado.body.messages[3].role, 'tool');
  assert.equal(capturado.body.tools[0].type, 'function');
  assert.equal(r.texto, 'Buscando ');
  assert.deepEqual(r.toolCalls, [{ id: 'call_1', nombre: 'docs_buscar', argumentos: { consulta: 'inventario' } }]);
  assert.equal(r.usage.outputTokens, 9);
});

test('proveedor OpenAI-compatible soporta respuesta JSON sin streaming', async () => {
  const fetchFalso = async () => new Response(JSON.stringify({
    choices: [{ message: { content: 'Respuesta directa', tool_calls: [] }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 3, completion_tokens: 4 },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const proveedor = crearProveedorOpenAICompatible(
    { id: 'opencode', baseUrl: 'http://127.0.0.1:4096/v1', apiKey: 'demo', model: 'demo', headers: {} },
    { fetchImpl: fetchFalso },
  );
  const r = await proveedor.chat({ system: 'test', messages: [{ role: 'user', content: 'hola' }], tools: [], onEvent: () => {} });
  assert.equal(r.texto, 'Respuesta directa');
  assert.equal(r.usage.outputTokens, 4);
});
