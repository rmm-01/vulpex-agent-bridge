import test from 'node:test';
import assert from 'node:assert/strict';
import { crearStore } from '../src/data/store.js';
import { crearHerramientas } from '../src/mcp/tools.js';
import { crearMcp } from '../src/mcp/server.js';

function crearMcpDemo() {
  const store = crearStore();
  const mcp = crearMcp({ herramientas: crearHerramientas(store), store });
  return { store, mcp };
}

const ctxVentas = { usuarioId: 3, usuario: 'ventas', nombre: 'Sofía', rol: 'VENTAS', conversacionId: 'conv_1' };
const ctxAlmacen = { usuarioId: 4, usuario: 'almacen', nombre: 'Carlos', rol: 'ALMACEN', conversacionId: 'conv_2' };

test('MCP initialize, ping y tools/list filtrado por rol', async () => {
  const { mcp } = crearMcpDemo();
  const init = await mcp.manejarRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }, ctxVentas);
  assert.equal(init.result.protocolVersion, '2024-11-05');
  assert.equal(init.result.serverInfo.name, 'vulpex-agent-bridge');
  assert.deepEqual((await mcp.manejarRpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, ctxVentas)).result, {});
  assert.equal(await mcp.manejarRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctxVentas), null);

  const ventas = await mcp.manejarRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, ctxVentas);
  const nombresVentas = ventas.result.tools.map((t) => t.name);
  assert.ok(nombresVentas.includes('erp_consultar_ventas'));
  assert.ok(!nombresVentas.includes('erp_proponer_reposicion'));

  const almacen = await mcp.manejarRpc({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, ctxAlmacen);
  assert.ok(almacen.result.tools.some((t) => t.name === 'erp_proponer_reposicion'));
  assert.ok(!almacen.result.tools.some((t) => t.name === 'erp_consultar_ventas'));
});

test('MCP tools/call devuelve resultado, valida argumentos y audita permisos', async () => {
  const { mcp, store } = crearMcpDemo();
  const ventas = await mcp.manejarRpc({
    jsonrpc: '2.0', id: 10, method: 'tools/call',
    params: { name: 'erp_consultar_ventas', arguments: {} },
  }, ctxVentas);
  assert.equal(ventas.result.isError, false);
  assert.equal(ventas.result.structuredContent.total, 184250);
  assert.equal(ventas.result.structuredContent.lineas.length, 3);

  const denegado = await mcp.manejarRpc({
    jsonrpc: '2.0', id: 11, method: 'tools/call',
    params: { name: 'erp_proponer_reposicion', arguments: { prioridad: 'alta' } },
  }, ctxVentas);
  assert.equal(denegado.result.isError, true);
  assert.match(denegado.result.content[0].text, /no permitida/);

  const invalido = await mcp.manejarRpc({
    jsonrpc: '2.0', id: 12, method: 'tools/call',
    params: { name: 'docs_buscar', arguments: {} },
  }, ctxVentas);
  assert.equal(invalido.result.isError, true);
  assert.match(invalido.result.content[0].text, /obligatorio/);

  const propuesta = await mcp.manejarRpc({
    jsonrpc: '2.0', id: 13, method: 'tools/call',
    params: { name: 'erp_proponer_reposicion', arguments: { prioridad: 'urgente' } },
  }, ctxAlmacen);
  assert.equal(propuesta.result.isError, true);

  const guardar = await mcp.manejarRpc({
    jsonrpc: '2.0', id: 14, method: 'tools/call',
    params: { name: 'memoria_recordar', arguments: { texto: 'Prefiero montos en USD' } },
  }, ctxVentas);
  assert.equal(guardar.result.isError, false);
  assert.deepEqual(store.obtenerPreferencias(3), ['Prefiero montos en USD']);

  const docs = await mcp.manejarRpc({
    jsonrpc: '2.0', id: 15, method: 'tools/call',
    params: { name: 'docs_buscar', arguments: { consulta: 'inventario' } },
  }, ctxVentas);
  assert.equal(docs.result.structuredContent.resultados.length, 1);
  assert.equal(docs.result.structuredContent.resultados[0].id, 'POL-INVENTARIO');

  const auditoria = store.listarAuditoria(20);
  assert.ok(auditoria.some((a) => a.accion === 'MCP_DENEGADO' && a.herramienta === 'erp_proponer_reposicion'));
  assert.ok(auditoria.some((a) => a.accion === 'MCP_TOOL' && a.herramienta === 'memoria_recordar'));
});

test('MCP responde errores JSON-RPC para método o solicitud inválidos', async () => {
  const { mcp } = crearMcpDemo();
  const desconocido = await mcp.manejarRpc({ jsonrpc: '2.0', id: 1, method: 'no/existe' }, ctxVentas);
  assert.equal(desconocido.error.code, -32601);
  const invalido = await mcp.manejarRpc({ id: 2, method: 'ping' }, ctxVentas);
  assert.equal(invalido.error.code, -32600);
});
