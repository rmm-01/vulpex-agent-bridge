import { verificarToken } from './jwt.js';

function leerBearer(req) {
  const cabecera = req.headers.authorization || '';
  if (!cabecera.toLowerCase().startsWith('bearer ')) return null;
  return cabecera.slice(7).trim() || null;
}

export function middlewareUsuario(config) {
  return (req, res, next) => {
    const token = leerBearer(req);
    if (!token) return res.status(401).json({ error: 'no-autenticado', mensaje: 'Token de usuario requerido.' });
    try {
      const claims = verificarToken(token, config.jwtSecret);
      if (claims.typ !== 'user') throw new Error('token-invalido');
      req.usuario = { id: claims.sub, usuario: claims.usuario, nombre: claims.nombre, rol: claims.rol };
      next();
    } catch (error) {
      const expirado = error.message === 'token-expirado';
      res.status(401).json({ error: expirado ? 'token-expirado' : 'token-invalido', mensaje: 'Sesión inválida o vencida.' });
    }
  };
}

export function middlewareAdmin(req, res, next) {
  if (req.usuario?.rol !== 'ADMINISTRADOR') {
    return res.status(403).json({ error: 'sin-permiso', mensaje: 'Se requiere rol ADMINISTRADOR.' });
  }
  next();
}

export function middlewareAgente(config) {
  return (req, res, next) => {
    const token = leerBearer(req);
    if (!token) return res.status(401).json({ error: 'no-autenticado', mensaje: 'Token de agente requerido.' });
    try {
      const claims = verificarToken(token, config.jwtSecret);
      if (claims.typ !== 'agent' || claims.aud !== 'mcp' || !claims.jti) throw new Error('token-invalido');
      req.agente = {
        id: claims.sub,
        usuario: claims.usuario,
        nombre: claims.nombre,
        rol: claims.rol,
        conversacionId: claims.conversacionId,
        jti: claims.jti,
      };
      next();
    } catch (error) {
      const expirado = error.message === 'token-expirado';
      res.status(401).json({ error: expirado ? 'token-expirado' : 'token-invalido', mensaje: 'Token de agente inválido o vencido.' });
    }
  };
}
