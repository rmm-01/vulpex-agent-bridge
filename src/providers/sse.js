/**
 * Lee un cuerpo de respuesta SSE y entrega bloques { event, data } ya decodificados.
 */
export async function* iterarSse(respuesta) {
  if (!respuesta.body) throw new Error('El proveedor devolvió una respuesta sin cuerpo.');
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder();
  let restante = '';
  try {
    while (true) {
      const { value, done } = await lector.read();
      if (done) break;
      restante += decodificador.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let indice;
      while ((indice = restante.indexOf('\n\n')) >= 0) {
        const bloque = restante.slice(0, indice);
        restante = restante.slice(indice + 2);
        const evento = parsearBloque(bloque);
        if (evento) yield evento;
      }
    }
    if (restante.trim()) {
      const evento = parsearBloque(restante);
      if (evento) yield evento;
    }
  } finally {
    lector.releaseLock();
  }
}

function parsearBloque(bloque) {
  let event = 'message';
  const datos = [];
  for (const linea of bloque.split('\n')) {
    if (!linea || linea.startsWith(':')) continue;
    if (linea.startsWith('event:')) event = linea.slice(6).trim();
    else if (linea.startsWith('data:')) datos.push(linea.slice(5).trimStart());
  }
  if (datos.length === 0) return null;
  return { event, data: datos.join('\n') };
}

export async function errorHttpProveedor(respuesta, nombre) {
  let detalle = '';
  try {
    const texto = await respuesta.text();
    detalle = texto.replace(/\s+/g, ' ').slice(0, 300);
  } catch {
    detalle = '';
  }
  const error = new Error(`${nombre} respondió HTTP ${respuesta.status}${detalle ? `: ${detalle}` : ''}`);
  error.status = respuesta.status;
  return error;
}

export async function esperarConSenal(ms, signal) {
  if (!ms) return;
  if (signal?.aborted) throw new Error('cancelado');
  await new Promise((resolve, reject) => {
    const temporizador = setTimeout(() => {
      signal?.removeEventListener('abort', alAbortar);
      resolve();
    }, ms);
    const alAbortar = () => {
      clearTimeout(temporizador);
      reject(new Error('cancelado'));
    };
    signal?.addEventListener('abort', alAbortar, { once: true });
  });
}
