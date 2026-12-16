import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { cargarConfig, estadoProveedores } from './config.js';
import {
  crearTokenUsuario,
} from './auth/jwt.js';
import { middlewareAdmin, middlewareAgente, middlewareUsuario } from './auth/middleware.js';
import { crearStore } from './data/store.js';
import { crearHerramientas } from './mcp/tools.js';
import { crearMcp } from './mcp/server.js';
import { permisosPorRol } from './mcp/permissions.js';
import { crearProveedor } from './providers/index.js';
import { crearCola } from './queue/queue.js';
import { crearOrquestador } from './bridge/orchestrator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function crearAplicacion(opciones = {}) {
  const config = opciones.config ?? cargarConfig();
  const store = opciones.store ?? crearStore({ archivo: config.dataFile });
  const mcp = opciones.mcp ?? crearMcp({ herramientas: crearHerramientas(store), store });
  const provider = opciones.provider ?? crearProveedor(config, { demoDelayMs: opciones.demoDelayMs ?? 12 });
  const queue = opciones.queue ?? crearCola({ limite: config.maxConcurrent });
  const orquestador = opciones.orquestador ?? crearOrquestador({ config, provider, mcp, store });

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'",
    );
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      servicio: 'Vulpex Agent Bridge',
      version: '1.0.0',
      modo: config.provider.id === 'demo' ? 'demo' : 'api',
      proveedor: config.provider.id,
      modelo: config.provider.model,
      esquema: '001',
    });
  });

  app.get('/api/info', (req, res) => {
    res.json({
      nombre: 'Vulpex Agent Bridge',
      version: '1.0.0',
      modo: config.provider.id === 'demo' ? 'demo' : 'api',
      proveedor: config.provider.id,
      modelo: config.provider.model,
      usuariosDemo: store.listarUsuariosDemo().map((u) => ({ usuario: u.usuario, nombre: u.nombre, rol: u.rol })),
      proveedores: estadoProveedores(config.env).map((p) => ({ id: p.id, configurado: p.configurado })),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const usuario = store.autenticar(req.body?.usuario, req.body?.password);
    if (!usuario) {
      return res.status(401).json({ error: 'credenciales-invalidas', mensaje: 'Usuario o contraseña incorrectos.' });
    }
    const { token, expiraEnSegundos } = crearTokenUsuario(usuario, config);
    res.json({ token, expiraEnSegundos, usuario });
  });

  app.get('/api/auth/perfil', middlewareUsuario(config), (req, res) => {
    res.json({
      usuario: req.usuario,
      proveedor: { id: provider.id, modelo: provider.model },
      herramientas: mcp.definicionesParaRol(req.usuario.rol).map((h) => h.name),
      preferencias: store.obtenerPreferencias(req.usuario.id),
    });
  });

  app.get('/api/conversaciones', middlewareUsuario(config), (req, res) => {
    res.json({ conversaciones: store.listarConversaciones(req.usuario.id) });
  });

  app.get('/api/conversaciones/:id', middlewareUsuario(config), (req, res) => {
    const conversacion = store.obtenerConversacion(req.params.id, req.usuario.id);
    if (!conversacion) return res.status(404).json({ error: 'no-encontrada', mensaje: 'Conversación no encontrada.' });
    res.json({
      id: conversacion.id,
      titulo: conversacion.titulo,
      creadoEn: conversacion.creadoEn,
      actualizadoEn: conversacion.actualizadoEn,
      mensajes: conversacion.transcripcion
        .filter((m) => m.role === 'user' || (m.role === 'assistant' && String(m.content || '').trim()))
        .map((m) => ({ rol: m.role, texto: m.content || '' })),
    });
  });

  app.get('/api/memoria', middlewareUsuario(config), (req, res) => {
    res.json({ preferencias: store.obtenerPreferencias(req.usuario.id) });
  });

  app.post('/api/chat', middlewareUsuario(config), async (req, res) => {
    const mensaje = typeof req.body?.mensaje === 'string' ? req.body.mensaje.trim() : '';
    if (!mensaje || mensaje.length > 2000) {
      return res.status(400).json({ error: 'mensaje-requerido', mensaje: 'El mensaje debe tener entre 1 y 2000 caracteres.' });
    }
    const conversacionId = typeof req.body?.conversacionId === 'string' && req.body.conversacionId
      ? req.body.conversacionId
      : null;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let cerrado = false;
    const emitir = (tipo, datos) => {
      if (cerrado || res.writableEnded) return;
      res.write(`event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`);
    };
    const jobId = `job_${randomUUID()}`;
    res.on('close', () => {
      if (!res.writableEnded) {
        cerrado = true;
        queue.cancelar(jobId);
      }
    });

    try {
      await queue.enqueue(jobId, {
        meta: { usuario: req.usuario.usuario, rol: req.usuario.rol },
        alEsperar: (posicion) => emitir('cola', { posicion }),
        ejecutar: (signal) => orquestador.ejecutar({
          usuario: req.usuario,
          mensaje,
          conversacionId,
          emitir,
          signal,
        }),
      });
    } catch (error) {
      const cancelado = error?.cancelado || error?.message === 'cancelado';
      emitir('error', {
        codigo: cancelado ? 'cancelado' : error?.code || 'error',
        mensaje: cancelado ? 'Ejecución cancelada.' : String(error?.message || 'Error interno').slice(0, 300),
      });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  app.post('/mcp', middlewareAgente(config), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mensaje = req.body;
    if (Array.isArray(mensaje)) {
      return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Lote no soportado.' } });
    }
    const respuesta = await mcp.manejarRpc(mensaje, {
      usuarioId: req.agente.id,
      usuario: req.agente.usuario,
      nombre: req.agente.nombre,
      rol: req.agente.rol,
      jti: req.agente.jti,
      conversacionId: req.agente.conversacionId,
    });
    if (respuesta === null) return res.status(202).end();
    res.json(respuesta);
  });

  const admin = [middlewareUsuario(config), middlewareAdmin];
  app.get('/api/admin/estado', admin, (req, res) => {
    res.json({
      proveedor: { id: provider.id, modelo: provider.model },
      cola: queue.estado(),
      metricas: store.resumen(),
      usuarios: store.listarUsuariosDemo(),
      permisos: permisosPorRol(),
      proveedores: estadoProveedores(config.env),
    });
  });
  app.get('/api/admin/auditoria', admin, (req, res) => {
    res.json({ auditoria: store.listarAuditoria(req.query.limite || 50) });
  });
  app.get('/api/admin/proveedores', admin, (req, res) => {
    res.json({
      activo: { id: provider.id, modelo: provider.model },
      disponibles: estadoProveedores(config.env),
    });
  });
  app.post('/api/admin/trabajos/:id/cancelar', admin, (req, res) => {
    const cancelado = queue.cancelar(req.params.id);
    if (!cancelado) return res.status(404).json({ error: 'no-encontrado', mensaje: 'Trabajo no encontrado.' });
    res.json({ ok: true, id: req.params.id });
  });

  app.use(express.static(path.join(__dirname, 'admin-ui'), { index: 'index.html' }));

  app.use((req, res) => {
    if (req.path.startsWith('/api/') || req.path === '/mcp') {
      return res.status(404).json({ error: 'no-encontrado', mensaje: 'Ruta no encontrada.' });
    }
    res.status(404).type('text/plain').send('No encontrado');
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'json-invalido', mensaje: 'El cuerpo no es JSON válido.' });
    }
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'cuerpo-demasiado-grande', mensaje: 'Cuerpo demasiado grande.' });
    }
    res.status(500).json({ error: 'error-interno', mensaje: 'Error interno del servidor.' });
  });

  return { app, config, store, queue, provider, mcp, orquestador };
}
