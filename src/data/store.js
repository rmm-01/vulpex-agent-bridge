import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { USUARIOS_DEMO, usuarioPublico } from './demoUsers.js';
import { verificarPassword } from '../auth/jwt.js';

function estadoInicial() {
  return {
    conversaciones: {},
    preferencias: {},
    propuestas: [],
    auditoria: [],
    metricas: { chats: 0, llamadasHerramienta: 0, iteracionesModelo: 0 },
    secuenciaPropuesta: 0,
  };
}

export function crearStore({ archivo = null } = {}) {
  let estado = estadoInicial();
  if (archivo && fs.existsSync(archivo)) {
    try {
      const cargado = JSON.parse(fs.readFileSync(archivo, 'utf8'));
      estado = { ...estado, ...cargado, metricas: { ...estado.metricas, ...(cargado.metricas || {}) } };
    } catch {
      estado = estadoInicial();
    }
  }

  function guardar() {
    if (!archivo) return;
    try {
      fs.mkdirSync(path.dirname(path.resolve(archivo)), { recursive: true });
      const temporal = `${archivo}.tmp`;
      fs.writeFileSync(temporal, JSON.stringify(estado, null, 2));
      fs.renameSync(temporal, archivo);
    } catch {
      // La persistencia local es best-effort en la demo.
    }
  }

  function autenticar(usuario, password) {
    const encontrado = USUARIOS_DEMO.find((u) => u.usuario === String(usuario || '').trim().toLowerCase());
    if (!encontrado) return null;
    if (!verificarPassword(password, encontrado.salt, encontrado.passwordHash)) return null;
    return usuarioPublico(encontrado);
  }

  function buscarUsuario(id) {
    const encontrado = USUARIOS_DEMO.find((u) => u.id === Number(id));
    return encontrado ? usuarioPublico(encontrado) : null;
  }

  function listarUsuariosDemo() {
    return USUARIOS_DEMO.map(usuarioPublico);
  }

  function crearConversacion({ usuarioId, rol, titulo = 'Nueva conversación' }) {
    const id = `conv_${randomUUID()}`;
    const ahora = new Date().toISOString();
    estado.conversaciones[id] = {
      id,
      usuarioId,
      rol,
      titulo: String(titulo || 'Nueva conversación').slice(0, 80),
      creadoEn: ahora,
      actualizadoEn: ahora,
      transcripcion: [],
    };
    guardar();
    return estado.conversaciones[id];
  }

  function obtenerConversacion(id, usuarioId) {
    const conversacion = estado.conversaciones[id];
    if (!conversacion || conversacion.usuarioId !== usuarioId) return null;
    return conversacion;
  }

  function guardarTranscripcion(id, transcripcion) {
    const conversacion = estado.conversaciones[id];
    if (!conversacion) return null;
    conversacion.transcripcion = (transcripcion || []).slice(-40);
    const primerTexto = conversacion.transcripcion.find((m) => m.role === 'user')?.content;
    if (primerTexto && conversacion.titulo === 'Nueva conversación') {
      conversacion.titulo = String(primerTexto).slice(0, 70);
    }
    conversacion.actualizadoEn = new Date().toISOString();
    guardar();
    return conversacion;
  }

  function listarConversaciones(usuarioId) {
    return Object.values(estado.conversaciones)
      .filter((c) => c.usuarioId === usuarioId)
      .sort((a, b) => b.actualizadoEn.localeCompare(a.actualizadoEn))
      .map((c) => ({
        id: c.id,
        titulo: c.titulo,
        creadoEn: c.creadoEn,
        actualizadoEn: c.actualizadoEn,
        mensajes: c.transcripcion.filter((m) => m.role === 'user' || m.role === 'assistant').length,
      }));
  }

  function agregarPreferencia(usuarioId, texto) {
    const limpio = String(texto || '').trim().slice(0, 240);
    if (!limpio) return [];
    const lista = estado.preferencias[usuarioId] || [];
    if (!lista.includes(limpio)) lista.push(limpio);
    estado.preferencias[usuarioId] = lista.slice(-10);
    guardar();
    return estado.preferencias[usuarioId];
  }

  function obtenerPreferencias(usuarioId) {
    return [...(estado.preferencias[usuarioId] || [])];
  }

  function crearPropuesta({ titulo, detalle, items, usuarioId }) {
    estado.secuenciaPropuesta += 1;
    const propuesta = {
      id: `PROP-${String(estado.secuenciaPropuesta).padStart(4, '0')}`,
      titulo,
      detalle,
      items,
      estado: 'pendiente',
      usuarioId,
      creadaEn: new Date().toISOString(),
    };
    estado.propuestas.push(propuesta);
    if (estado.propuestas.length > 50) estado.propuestas.shift();
    guardar();
    return propuesta;
  }

  function registrarAuditoria(evento) {
    estado.auditoria.push({ id: (estado.auditoria.at(-1)?.id || 0) + 1, fecha: new Date().toISOString(), ...evento });
    if (estado.auditoria.length > 500) estado.auditoria.shift();
    guardar();
  }

  function listarAuditoria(limite = 50) {
    return estado.auditoria.slice(-Math.max(1, Math.min(200, Number(limite) || 50))).reverse();
  }

  function incrementarMetrica(nombre, delta = 1) {
    estado.metricas[nombre] = (estado.metricas[nombre] || 0) + delta;
    guardar();
  }

  function resumen() {
    return {
      conversaciones: Object.keys(estado.conversaciones).length,
      propuestas: estado.propuestas.length,
      preferencias: Object.values(estado.preferencias).reduce((total, lista) => total + lista.length, 0),
      auditoria: estado.auditoria.length,
      metricas: { ...estado.metricas },
    };
  }

  return {
    autenticar,
    buscarUsuario,
    listarUsuariosDemo,
    crearConversacion,
    obtenerConversacion,
    guardarTranscripcion,
    listarConversaciones,
    agregarPreferencia,
    obtenerPreferencias,
    crearPropuesta,
    registrarAuditoria,
    listarAuditoria,
    incrementarMetrica,
    resumen,
  };
}
