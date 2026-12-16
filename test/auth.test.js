import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarConfig } from '../src/config.js';
import {
  crearTokenAgente, crearTokenUsuario, firmarToken, verificarToken,
} from '../src/auth/jwt.js';
import { crearAplicacion } from '../src/app.js';
import { crearStore } from '../src/data/store.js';

const envBase = {
  JWT_SECRET: 'secreto-de-pruebas-con-mas-de-32-caracteres-123',
  NODE_ENV: 'test',
  LLM_PROVIDER: 'demo',
};

test('JWT de usuario y de agente respetan tipo, audiencia y expiración', () => {
  const config = cargarConfig(envBase);
  const usuario = { id: 1, usuario: 'admin', nombre: 'Admin', rol: 'ADMINISTRADOR' };
  const { token } = crearTokenUsuario(usuario, config);
  const claims = verificarToken(token, config.jwtSecret);
  assert.equal(claims.typ, 'user');
  assert.equal(claims.rol, 'ADMINISTRADOR');

  const agente = crearTokenAgente({ ...usuario, conversacionId: 'conv_1', herramientas: ['erp_consultar_ventas'] }, config);
  const claimsAgente = verificarToken(agente.token, config.jwtSecret);
  assert.equal(claimsAgente.typ, 'agent');
  assert.equal(claimsAgente.aud, 'mcp');
  assert.equal(claimsAgente.conversacionId, 'conv_1');
  assert.ok(claimsAgente.jti);

  const expirado = firmarToken({ typ: 'user', sub: 1 }, config.jwtSecret, -5);
  assert.throws(() => verificarToken(expirado, config.jwtSecret), /token-expirado/);
  assert.throws(() => verificarToken(token, 'otro-secreto'), /token-invalido/);
});

test('configuración rechaza secreto débil en producción y proveedor incompleto', () => {
  assert.throws(() => cargarConfig({ NODE_ENV: 'production', JWT_SECRET: 'corto' }), /JWT_SECRET/);
  assert.throws(
    () => cargarConfig({ ...envBase, LLM_PROVIDER: 'anthropic' }),
    /incompleto/,
  );
  assert.throws(
    () => cargarConfig({ ...envBase, LLM_PROVIDER: 'inexistente' }),
    /LLM_PROVIDER/,
  );
  const completo = cargarConfig({
    ...envBase,
    LLM_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: 'sk-demo',
    OPENROUTER_MODEL: 'demo/model',
  });
  assert.equal(completo.provider.family, 'openai-compatible');
  assert.equal(completo.provider.baseUrl, 'https://openrouter.ai/api/v1');
});

test('login, perfil, roles y token de agente en rutas protegidas', async () => {
  const config = cargarConfig(envBase);
  const { app } = crearAplicacion({ config, store: crearStore(), demoDelayMs: 0 });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const mal = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'admin', password: 'incorrecta' }),
    });
    assert.equal(mal.status, 401);

    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'ventas', password: 'demo1234' }),
    });
    assert.equal(login.status, 200);
    const datos = await login.json();
    assert.equal(datos.usuario.rol, 'VENTAS');
    assert.ok(datos.token);

    const sinToken = await fetch(`${base}/api/auth/perfil`);
    assert.equal(sinToken.status, 401);

    const perfil = await fetch(`${base}/api/auth/perfil`, {
      headers: { Authorization: `Bearer ${datos.token}` },
    });
    assert.equal(perfil.status, 200);
    const cuerpo = await perfil.json();
    assert.equal(cuerpo.usuario.usuario, 'ventas');
    assert.ok(cuerpo.herramientas.includes('erp_consultar_ventas'));
    assert.ok(!cuerpo.herramientas.includes('erp_proponer_reposicion'));

    const agente = crearTokenAgente(
      { id: 3, usuario: 'ventas', nombre: 'Sofía', rol: 'VENTAS', conversacionId: 'conv_x', herramientas: ['erp_consultar_ventas'] },
      config,
    );
    const mcp = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${agente.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(mcp.status, 200);
    const rpc = await mcp.json();
    assert.ok(rpc.result.tools.some((t) => t.name === 'erp_consultar_ventas'));

    const mcpConUsuario = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${datos.token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(mcpConUsuario.status, 401);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
