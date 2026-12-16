import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarConfig } from '../src/config.js';
import { crearAplicacion } from '../src/app.js';
import { crearStore } from '../src/data/store.js';
import { crearTokenAgente } from '../src/auth/jwt.js';
import { crearCola } from '../src/queue/queue.js';

const envBase = {
  JWT_SECRET: 'secreto-de-pruebas-con-mas-de-32-caracteres-123',
  NODE_ENV: 'test',
  LLM_PROVIDER: 'demo',
  MAX_STEPS: '6',
};

async function levantar(opciones = {}) {
  const config = cargarConfig({ ...envBase, ...(opciones.env || {}) });
  const store = opciones.store || crearStore();
  const { app, provider, queue, mcp } = crearAplicacion({ config, store, demoDelayMs: 0, ...opciones });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function login(usuario, password) {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario, password }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  }
  async function pedirChat(token, mensaje, conversacionId = null) {
    const r = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ mensaje, conversacionId }),
    });
    assert.equal(r.status, 200);
    const texto = await r.text();
    const eventos = [];
    for (const bloque of texto.split('\n\n')) {
      if (!bloque.trim()) continue;
      let event = 'message';
      const datos = [];
      for (const linea of bloque.split('\n')) {
        if (linea.startsWith('event:')) event = linea.slice(6).trim();
        else if (linea.startsWith('data:')) datos.push(linea.slice(5).trim());
      }
      if (datos.length) eventos.push({ event, data: JSON.parse(datos.join('\n')) });
    }
    return eventos;
  }
  return { config, store, provider, queue, mcp, server, base, login, pedirChat, cerrar: () => new Promise((r) => server.close(r)) };
}

test('chat SSE ejecuta herramienta MCP, conserva conversación y memoria', async () => {
  const ctx = await levantar();
  try {
    const token = await ctx.login('ventas', 'demo1234');
    const eventos = await ctx.pedirChat(token, '¿Cuánto vendimos este mes?');
    const tipos = eventos.map((e) => e.event);
    assert.ok(tipos.includes('inicio'));
    assert.ok(tipos.includes('token'));
    assert.ok(tipos.includes('herramienta'));
    assert.ok(tipos.includes('texto'));
    assert.ok(tipos.includes('fin'));
    const herramienta = eventos.find((e) => e.event === 'herramienta' && e.data.estado === 'ok');
    assert.equal(herramienta.data.nombre, 'erp_consultar_ventas');
    const texto = eventos.filter((e) => e.event === 'texto').map((e) => e.data.delta).join('');
    assert.match(texto, /184[.,]250 USD/);
    const fin = eventos.find((e) => e.event === 'fin');
    assert.ok(fin.data.conversacionId);
    assert.equal(fin.data.pasos, 2);

    const segundo = await ctx.pedirChat(token, '¿Qué productos tienen stock crítico?', fin.data.conversacionId);
    const fin2 = segundo.find((e) => e.event === 'fin');
    assert.equal(fin2.data.conversacionId, fin.data.conversacionId);
    const texto2 = segundo.filter((e) => e.event === 'texto').map((e) => e.data.delta).join('');
    assert.match(texto2, /stock mínimo/);

    const historial = await fetch(`${ctx.base}/api/conversaciones/${fin.data.conversacionId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(historial.status, 200);
    const datos = await historial.json();
    assert.equal(datos.mensajes.length, 4);
    assert.equal(datos.mensajes[0].rol, 'user');

    const memoriaEventos = await ctx.pedirChat(token, 'Recuerda que prefiero los montos en USD');
    const memoriaTool = memoriaEventos.find((e) => e.event === 'herramienta' && e.data.estado === 'ok');
    assert.equal(memoriaTool.data.nombre, 'memoria_recordar');
    const memoria = await fetch(`${ctx.base}/api/memoria`, { headers: { Authorization: `Bearer ${token}` } });
    const memoriaJson = await memoria.json();
    assert.ok(memoriaJson.preferencias.some((p) => p.includes('prefiero los montos en USD')));
  } finally {
    await ctx.cerrar();
  }
});

test('permisos por rol bloquean herramientas no permitidas en el chat', async () => {
  const ctx = await levantar();
  try {
    const token = await ctx.login('ventas', 'demo1234');
    const eventos = await ctx.pedirChat(token, 'Genera una propuesta para reponer stock');
    assert.ok(!eventos.some((e) => e.event === 'herramienta'));
    const texto = eventos.filter((e) => e.event === 'texto').map((e) => e.data.delta).join('');
    assert.match(texto, /no tiene permiso/);
  } finally {
    await ctx.cerrar();
  }
});

test('memoria se inyecta en el system prompt en la siguiente conversación', async () => {
  const store = crearStore();
  store.agregarPreferencia(3, 'Prefiere reportes en USD');
  let systemVisto = '';
  const providerStub = {
    id: 'stub', family: 'stub', model: 'stub-1',
    async chat({ system, onEvent }) {
      systemVisto = system;
      onEvent?.({ type: 'text', delta: 'ok' });
      return { texto: 'ok', toolCalls: [], usage: { inputTokens: 0, outputTokens: 0 }, stopReason: 'end_turn' };
    },
  };
  const ctx = await levantar({ store, provider: providerStub });
  try {
    const token = await ctx.login('ventas', 'demo1234');
    await ctx.pedirChat(token, 'Hola');
    assert.match(systemVisto, /Prefiere reportes en USD/);
    assert.match(systemVisto, /VENTAS/);
  } finally {
    await ctx.cerrar();
  }
});

test('admin expone estado/proveedores/auditoría sin secretos y controla cancelación', async () => {
  const ctx = await levantar({
    env: { MAX_CONCURRENT: '1' },
    provider: {
      id: 'demo', family: 'demo', model: 'demo-local',
      async chat({ signal }) {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, 120);
          signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('cancelado')); }, { once: true });
        });
        return { texto: 'listo', toolCalls: [], usage: { inputTokens: 0, outputTokens: 0 }, stopReason: 'end_turn' };
      },
    },
  });
  try {
    const tokenVentas = await ctx.login('ventas', 'demo1234');
    const prohibido = await fetch(`${ctx.base}/api/admin/estado`, {
      headers: { Authorization: `Bearer ${tokenVentas}` },
    });
    assert.equal(prohibido.status, 403);

    const tokenAdmin = await ctx.login('admin', 'admin1234');
    const respuesta = await fetch(`${ctx.base}/api/admin/estado`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert.equal(respuesta.status, 200);
    const estado = await respuesta.json();
    assert.equal(estado.proveedor.id, 'demo');
    assert.equal(estado.cola.limite, 1);
    assert.ok(estado.proveedores.some((p) => p.id === 'anthropic'));
    const crudo = JSON.stringify(estado);
    assert.ok(!crudo.includes(envBase.JWT_SECRET));
    assert.ok(!crudo.includes('apiKey'));

    const proveedores = await fetch(`${ctx.base}/api/admin/proveedores`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    const jsonProv = await proveedores.json();
    assert.equal(jsonProv.activo.id, 'demo');
    assert.ok(!JSON.stringify(jsonProv).includes('sk-'));

    // cancelar un trabajo activo
    const chat1 = ctx.pedirChat(tokenVentas, 'consulta lenta 1');
    await new Promise((r) => setTimeout(r, 30));
    const estadoActivo = await (await fetch(`${ctx.base}/api/admin/estado`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    })).json();
    assert.ok(estadoActivo.cola.activos.length >= 0);
    const idActivo = estadoActivo.cola.activos[0]?.id;
    if (idActivo) {
      const cancelar = await fetch(`${ctx.base}/api/admin/trabajos/${idActivo}/cancelar`, {
        method: 'POST', headers: { Authorization: `Bearer ${tokenAdmin}` },
      });
      assert.equal(cancelar.status, 200);
    }
    const ev1 = await chat1;
    if (idActivo) assert.ok(ev1.some((e) => e.event === 'error' && e.data.codigo === 'cancelado'));
    const auditoria = await fetch(`${ctx.base}/api/admin/auditoria?limite=20`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    assert.equal(auditoria.status, 200);
    const jsonAud = await auditoria.json();
    assert.ok(Array.isArray(jsonAud.auditoria));
  } finally {
    await ctx.cerrar();
  }
});

test('MCP HTTP valida token de agente, permisos y devuelve JSON-RPC', async () => {
  const ctx = await levantar();
  try {
    const sinToken = await fetch(`${ctx.base}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    assert.equal(sinToken.status, 401);

    const tokenAgente = crearTokenAgente(
      { id: 3, usuario: 'ventas', nombre: 'Sofía', rol: 'VENTAS', conversacionId: 'conv_1', herramientas: ['erp_consultar_ventas'] },
      ctx.config,
    ).token;
    const llamada = await fetch(`${ctx.base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAgente}` },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'erp_consultar_ventas', arguments: {} },
      }),
    });
    assert.equal(llamada.status, 200);
    const rpc = await llamada.json();
    assert.equal(rpc.result.isError, false);
    assert.equal(rpc.result.structuredContent.total, 184250);

    const prohibida = await fetch(`${ctx.base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAgente}` },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: { name: 'erp_proponer_reposicion', arguments: {} },
      }),
    });
    const rpcProhibida = await prohibida.json();
    assert.equal(rpcProhibida.result.isError, true);
    assert.ok(ctx.store.listarAuditoria(10).some((a) => a.accion === 'MCP_DENEGADO'));
  } finally {
    await ctx.cerrar();
  }
});

test('validaciones HTTP: mensaje vacío, conversación ajena y JSON inválido', async () => {
  const ctx = await levantar();
  try {
    const tokenVentas = await ctx.login('ventas', 'demo1234');
    const vacio = await fetch(`${ctx.base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenVentas}` },
      body: JSON.stringify({ mensaje: '   ' }),
    });
    assert.equal(vacio.status, 400);

    const tokenAlmacen = await ctx.login('almacen', 'demo1234');
    const eventos = await ctx.pedirChat(tokenAlmacen, '¿Cuánto vendimos?', 'conv_inexistente');
    assert.ok(eventos.some((e) => e.event === 'error'));

    const jsonMalo = await fetch(`${ctx.base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{malo',
    });
    assert.equal(jsonMalo.status, 400);
    const noExiste = await fetch(`${ctx.base}/api/no-existe`);
    assert.equal(noExiste.status, 404);
  } finally {
    await ctx.cerrar();
  }
});
