(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const estado = {
    token: null,
    usuario: null,
    conversacionId: null,
    enviando: false,
    info: null,
    adminTimer: null,
  };
  const login = $('#login');
  const app = $('#app');
  const mensajes = $('#mensajes');
  const bienvenida = $('#bienvenida');
  const formChat = $('#form-chat');
  const entrada = $('#entrada');
  const btnEnviar = $('#btn-enviar');
  const toast = $('#toast');
  let toastTimer = null;

  function avisar(texto) {
    toast.textContent = texto;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
  }

  async function api(ruta, opciones = {}) {
    const headers = { ...(opciones.headers || {}) };
    if (opciones.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (estado.token) headers.Authorization = `Bearer ${estado.token}`;
    const res = await fetch(ruta, { ...opciones, headers });
    let datos = null;
    try { datos = await res.json(); } catch { datos = null; }
    if (!res.ok) throw new Error(datos?.mensaje || datos?.error || `HTTP ${res.status}`);
    return datos;
  }

  function crearAvatar() {
    const span = document.createElement('span');
    span.className = 'avatar';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = '<svg viewBox="0 0 64 64"><defs><linearGradient id="vx-msg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs><path fill="url(#vx-msg)" d="M7 9 L25 19 L32 14 L39 19 L57 9 L52 35 L44 52 L32 59 L20 52 L12 35 Z"/><path fill="#0f172a" d="M20 27 L28 31 L20 35 Z M44 27 L36 31 L44 35 Z"/><path fill="#e0f2fe" d="M32 38 L38 46 L32 53 L26 46 Z"/></svg>';
    return span;
  }

  function agregarUsuario(texto) {
    const fila = document.createElement('div');
    fila.className = 'mensaje usuario';
    const burbuja = document.createElement('div');
    burbuja.className = 'burbuja-usuario';
    burbuja.textContent = texto;
    fila.appendChild(burbuja);
    mensajes.appendChild(fila);
    desplazar();
  }

  function crearAsistente() {
    const fila = document.createElement('div');
    fila.className = 'mensaje asistente';
    fila.appendChild(crearAvatar());
    const contenido = document.createElement('div');
    contenido.className = 'contenido-asistente';
    const estadoLinea = document.createElement('div');
    estadoLinea.className = 'estado-linea';
    const herramientas = document.createElement('div');
    herramientas.className = 'herramientas';
    herramientas.hidden = true;
    const texto = document.createElement('div');
    texto.className = 'texto-respuesta';
    const pensando = document.createElement('div');
    pensando.className = 'pensando';
    pensando.innerHTML = '<span></span><span></span><span></span>';
    contenido.append(estadoLinea, herramientas, texto, pensando);
    fila.appendChild(contenido);
    mensajes.appendChild(fila);
    desplazar();
    return { fila, estadoLinea, herramientas, texto, pensando };
  }

  function desplazar() {
    mensajes.scrollTop = mensajes.scrollHeight;
  }

  function agregarChipHerramienta(burbuja, datos) {
    burbuja.herramientas.hidden = false;
    let chip = burbuja.herramientas.querySelector(`[data-herramienta="${CSS.escape(datos.nombre)}"]`);
    if (!chip) {
      chip = document.createElement('span');
      chip.className = 'chip-herramienta';
      chip.dataset.herramienta = datos.nombre;
      const dot = document.createElement('i');
      dot.className = 'dot';
      chip.append(dot, document.createTextNode(datos.nombre));
      burbuja.herramientas.appendChild(chip);
    }
    chip.classList.remove('ok', 'error');
    if (datos.estado === 'ok') {
      chip.classList.add('ok');
      chip.lastChild.textContent = `${datos.nombre} · ok${datos.duracionMs != null ? ` (${datos.duracionMs} ms)` : ''}`;
    } else if (datos.estado === 'error') {
      chip.classList.add('error');
      chip.lastChild.textContent = `${datos.nombre} · error`;
      chip.title = datos.mensaje || '';
    } else {
      chip.lastChild.textContent = `${datos.nombre} · ejecutando`;
    }
  }

  function procesarEvento(bloque, burbuja, control) {
    let evento = 'message';
    const datos = [];
    for (const linea of bloque.split(/\r?\n/)) {
      if (linea.startsWith('event:')) evento = linea.slice(6).trim();
      else if (linea.startsWith('data:')) datos.push(linea.slice(5).trim());
    }
    if (!datos.length) return;
    let payload;
    try { payload = JSON.parse(datos.join('\n')); } catch { return; }
    if (evento === 'inicio') {
      control.conversacionId = payload.conversacionId;
      burbuja.estadoLinea.textContent = `Proveedor: ${payload.proveedor} · modelo: ${payload.modelo}`;
      burbuja.pensando.hidden = false;
    } else if (evento === 'cola') {
      burbuja.estadoLinea.textContent = `En cola · posición ${payload.posicion}`;
    } else if (evento === 'token') {
      const prev = burbuja.estadoLinea.textContent;
      burbuja.estadoLinea.textContent = `${prev} · token MCP ${payload.expiraEnSegundos}s`;
    } else if (evento === 'texto') {
      burbuja.texto.textContent += payload.delta || '';
      burbuja.pensando.hidden = true;
      desplazar();
    } else if (evento === 'herramienta') {
      agregarChipHerramienta(burbuja, payload);
    } else if (evento === 'fin') {
      if (payload.conversacionId) control.conversacionId = payload.conversacionId;
      if (!burbuja.texto.textContent && payload.texto) burbuja.texto.textContent = payload.texto;
      burbuja.estadoLinea.textContent = `Listo · ${payload.pasos || 0} paso(s) · ${payload.proveedor}/${payload.modelo}`;
      burbuja.pensando.hidden = true;
    } else if (evento === 'error') {
      burbuja.texto.textContent = payload.mensaje || 'Error en la ejecución.';
      burbuja.estadoLinea.textContent = 'Error';
      burbuja.pensando.hidden = true;
    }
  }

  async function enviar(textoOpcional) {
    const texto = String(textoOpcional ?? entrada.value).trim();
    if (!texto || estado.enviando) return;
    estado.enviando = true;
    btnEnviar.disabled = true;
    if (bienvenida) bienvenida.hidden = true;
    entrada.value = '';
    ajustarAltura();
    agregarUsuario(texto);
    const burbuja = crearAsistente();
    const control = { conversacionId: estado.conversacionId };
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${estado.token}` },
        body: JSON.stringify({ mensaje: texto, conversacionId: estado.conversacionId }),
      });
      if (!res.ok || !res.body) {
        let detalle = `HTTP ${res.status}`;
        try { const e = await res.json(); detalle = e.mensaje || e.error || detalle; } catch {}
        throw new Error(detalle);
      }
      const lector = res.body.getReader();
      const dec = new TextDecoder();
      let restante = '';
      while (true) {
        const { value, done } = await lector.read();
        if (done) break;
        restante += dec.decode(value, { stream: true });
        let idx;
        while ((idx = restante.indexOf('\n\n')) >= 0) {
          const bloque = restante.slice(0, idx);
          restante = restante.slice(idx + 2);
          procesarEvento(bloque, burbuja, control);
        }
      }
      if (restante.trim()) procesarEvento(restante, burbuja, control);
      if (control.conversacionId) estado.conversacionId = control.conversacionId;
    } catch (error) {
      burbuja.texto.textContent = error.message || 'No se pudo conectar con el puente.';
      burbuja.estadoLinea.textContent = 'Error';
    } finally {
      burbuja.pensando.hidden = true;
      estado.enviando = false;
      btnEnviar.disabled = false;
      entrada.focus();
    }
  }

  function ajustarAltura() {
    entrada.style.height = 'auto';
    entrada.style.height = `${Math.min(entrada.scrollHeight, 130)}px`;
  }

  function nuevaConversacion() {
    if (estado.enviando) return;
    estado.conversacionId = null;
    mensajes.querySelectorAll('.mensaje').forEach((n) => n.remove());
    if (bienvenida) bienvenida.hidden = false;
    entrarVista('chat');
    entrada.focus();
  }

  function entrarVista(vista) {
    const esAdmin = vista === 'admin';
    $('#vista-chat').hidden = esAdmin;
    $('#vista-admin').hidden = !esAdmin;
    $('#tab-chat').classList.toggle('activo', !esAdmin);
    $('#tab-admin').classList.toggle('activo', esAdmin);
    $('#vista-titulo').textContent = esAdmin ? 'Consola de administración' : 'Chat con el agente';
    if (esAdmin) {
      cargarAdmin();
      clearInterval(estado.adminTimer);
      estado.adminTimer = setInterval(cargarAdmin, 5000);
    } else {
      clearInterval(estado.adminTimer);
      estado.adminTimer = null;
    }
  }

  function dato(etiqueta, valor) {
    const div = document.createElement('div');
    div.className = 'dato';
    const span = document.createElement('span');
    span.textContent = etiqueta;
    const strong = document.createElement('strong');
    strong.textContent = String(valor);
    div.append(span, strong);
    return div;
  }

  async function cargarAdmin() {
    try {
      const [est, aud] = await Promise.all([
        api('/api/admin/estado'),
        api('/api/admin/auditoria?limite=40'),
      ]);
      $('#admin-actualizado').textContent = `Actualizado ${new Date().toLocaleTimeString()}`;
      const prov = $('#admin-proveedor');
      prov.replaceChildren(
        dato('Proveedor', est.proveedor.id),
        dato('Modelo', est.proveedor.modelo),
        dato('Usuarios demo', est.usuarios.length),
      );
      const cola = $('#admin-cola');
      cola.replaceChildren(
        dato('Límite', est.cola.limite),
        dato('Activas', est.cola.totalActivas),
        dato('Pendientes', est.cola.totalPendientes),
      );
      const trabajos = $('#admin-trabajos');
      trabajos.replaceChildren();
      for (const job of est.cola.activos) {
        const fila = document.createElement('div');
        fila.className = 'trabajo';
        const texto = document.createElement('span');
        texto.textContent = `${job.id.slice(0, 12)}… · ${job.usuario || '-'} (${job.rol || '-'})`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn chico';
        btn.textContent = 'Cancelar';
        btn.addEventListener('click', async () => {
          try {
            await api(`/api/admin/trabajos/${encodeURIComponent(job.id)}/cancelar`, { method: 'POST' });
            avisar('Trabajo cancelado.');
            cargarAdmin();
          } catch (e) { avisar(e.message); }
        });
        fila.append(texto, btn);
        trabajos.appendChild(fila);
      }
      if (!est.cola.activos.length) {
        const vacio = document.createElement('p');
        vacio.className = 'nota';
        vacio.textContent = 'No hay ejecuciones activas.';
        trabajos.appendChild(vacio);
      }
      const met = $('#admin-metricas');
      met.replaceChildren(
        dato('Chats', est.metricas.metricas.chats || 0),
        dato('Herramientas', est.metricas.metricas.llamadasHerramienta || 0),
        dato('Iteraciones LLM', est.metricas.metricas.iteracionesModelo || 0),
        dato('Conversaciones', est.metricas.conversaciones),
      );
      const provs = $('#admin-proveedores');
      provs.replaceChildren();
      for (const p of est.proveedores) {
        const fila = document.createElement('div');
        fila.className = 'proveedor-item';
        const nombre = document.createElement('strong');
        nombre.textContent = p.id;
        const pill = document.createElement('span');
        const activo = p.id === est.proveedor.id;
        pill.className = `estado-prov ${activo ? 'activo' : p.configurado ? 'ok' : ''}`;
        pill.textContent = activo ? 'activo' : p.configurado ? 'configurado' : 'sin configurar';
        fila.append(nombre, pill);
        provs.appendChild(fila);
      }
      const perms = $('#admin-permisos');
      perms.replaceChildren();
      for (const [rol, lista] of Object.entries(est.permisos)) {
        const fila = document.createElement('div');
        fila.className = 'permiso';
        const r = document.createElement('strong');
        r.textContent = rol;
        const h = document.createElement('span');
        h.textContent = Array.isArray(lista) ? lista.join(', ') : 'todas las herramientas';
        fila.append(r, h);
        perms.appendChild(fila);
      }
      const tbody = $('#admin-auditoria');
      tbody.replaceChildren();
      for (const a of aud.auditoria) {
        const tr = document.createElement('tr');
        const celdas = [
          new Date(a.fecha).toLocaleTimeString(),
          a.usuario || '-',
          a.rol || '-',
          a.accion || '-',
          a.herramienta || '-',
          (a.detalle || '').slice(0, 70),
          a.duracionMs ?? '-',
        ];
        celdas.forEach((valor, i) => {
          const td = document.createElement('td');
          td.textContent = String(valor);
          if (i === 6) td.className = 'num';
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      }
    } catch (error) {
      avisar(`No se pudo cargar admin: ${error.message}`);
    }
  }

  async function iniciarSesion(usuario, password) {
    const errorEl = $('#login-error');
    errorEl.hidden = true;
    try {
      const datos = await api('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ usuario, password }),
      });
      estado.token = datos.token;
      estado.usuario = datos.usuario;
      localStorage.setItem('vab_sesion', JSON.stringify({ token: datos.token, usuario: datos.usuario }));
      await entrarApp();
    } catch (error) {
      errorEl.textContent = error.message;
      errorEl.hidden = false;
    }
  }

  async function entrarApp() {
    login.hidden = true;
    app.hidden = false;
    const perfil = await api('/api/auth/perfil');
    estado.usuario = perfil.usuario;
    $('#usuario-nombre').textContent = perfil.usuario.nombre;
    $('#usuario-rol').textContent = perfil.usuario.rol;
    estado.info = perfil;
    $('#cabecera-meta').textContent = `${perfil.proveedor.id} · ${perfil.proveedor.modelo}`;
    $('#pie-info').textContent = `v1.0.0 · ${perfil.proveedor.id} · ${perfil.usuario.rol}`;
    const puedeAdmin = perfil.usuario.rol === 'ADMINISTRADOR';
    $('#tab-admin').hidden = !puedeAdmin;
    if (!puedeAdmin) entrarVista('chat');
    estado.conversacionId = null;
    mensajes.querySelectorAll('.mensaje').forEach((n) => n.remove());
    if (bienvenida) bienvenida.hidden = false;
    entrada.focus();
  }

  function salir() {
    estado.token = null;
    estado.usuario = null;
    estado.conversacionId = null;
    localStorage.removeItem('vab_sesion');
    clearInterval(estado.adminTimer);
    app.hidden = true;
    login.hidden = false;
    $('#login-password').value = '';
  }

  $('#login-form').addEventListener('submit', (evento) => {
    evento.preventDefault();
    iniciarSesion($('#login-usuario').value.trim(), $('#login-password').value);
  });
  document.querySelectorAll('.cuenta').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('#login-usuario').value = btn.dataset.usuario;
      $('#login-password').value = btn.dataset.password;
      iniciarSesion(btn.dataset.usuario, btn.dataset.password);
    });
  });
  formChat.addEventListener('submit', (evento) => {
    evento.preventDefault();
    enviar();
  });
  entrada.addEventListener('input', ajustarAltura);
  entrada.addEventListener('keydown', (evento) => {
    if (evento.key === 'Enter' && !evento.shiftKey && !evento.isComposing) {
      evento.preventDefault();
      enviar();
    }
  });
  document.querySelectorAll('.sugerencia').forEach((btn) => {
    btn.addEventListener('click', () => {
      entrarVista('chat');
      enviar(btn.dataset.texto);
    });
  });
  $('#btn-nuevo').addEventListener('click', nuevaConversacion);
  $('#btn-salir').addEventListener('click', salir);
  $('#tab-chat').addEventListener('click', () => entrarVista('chat'));
  $('#tab-admin').addEventListener('click', () => entrarVista('admin'));
  $('#btn-refrescar').addEventListener('click', cargarAdmin);

  (async () => {
    try {
      const guardada = JSON.parse(localStorage.getItem('vab_sesion') || 'null');
      if (guardada?.token && guardada?.usuario) {
        estado.token = guardada.token;
        estado.usuario = guardada.usuario;
        await entrarApp();
        return;
      }
    } catch {
      localStorage.removeItem('vab_sesion');
    }
    login.hidden = false;
  })();
})();
