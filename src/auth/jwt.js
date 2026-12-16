import { createHmac, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

const b64url = (valor) => Buffer.from(valor).toString('base64url');

function firmarHmac(entrada, secreto) {
  return createHmac('sha256', secreto).update(entrada).digest('base64url');
}

export function hashPassword(password, salt) {
  return scryptSync(String(password), String(salt), 32).toString('hex');
}

export function verificarPassword(password, salt, hashEsperado) {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const esperado = Buffer.from(String(hashEsperado), 'hex');
  return actual.length === esperado.length && timingSafeEqual(actual, esperado);
}

export function firmarToken(payload, secreto, ttlSeconds) {
  const ahora = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({ ...payload, iat: ahora, exp: ahora + ttlSeconds }));
  const firma = firmarHmac(`${header}.${cuerpo}`, secreto);
  return `${header}.${cuerpo}.${firma}`;
}

export function verificarToken(token, secreto) {
  if (typeof token !== 'string' || token.split('.').length !== 3) {
    throw new Error('token-invalido');
  }
  const [header, cuerpo, firma] = token.split('.');
  const esperada = Buffer.from(firmarHmac(`${header}.${cuerpo}`, secreto));
  const actual = Buffer.from(firma);
  if (esperada.length !== actual.length || !timingSafeEqual(esperada, actual)) {
    throw new Error('token-invalido');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
  } catch {
    throw new Error('token-invalido');
  }
  if (!payload || typeof payload !== 'object' || typeof payload.exp !== 'number') {
    throw new Error('token-invalido');
  }
  if (payload.exp <= Math.floor(Date.now() / 1000)) throw new Error('token-expirado');
  return payload;
}

export function crearTokenUsuario({ usuario, nombre, rol, id }, config) {
  return {
    token: firmarToken({ typ: 'user', sub: id, usuario, nombre, rol }, config.jwtSecret, config.userTokenTtlSeconds),
    expiraEnSegundos: config.userTokenTtlSeconds,
  };
}

export function crearTokenAgente({ usuario, nombre, rol, id, conversacionId, herramientas }, config) {
  const jti = randomUUID();
  const token = firmarToken(
    {
      typ: 'agent',
      aud: 'mcp',
      jti,
      sub: id,
      usuario,
      nombre,
      rol,
      conversacionId,
      herramientas,
    },
    config.jwtSecret,
    config.agentTokenTtlSeconds,
  );
  return { token, jti, expiraEnSegundos: config.agentTokenTtlSeconds };
}
