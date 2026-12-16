/**
 * Cola FIFO con límite de ejecuciones simultáneas, cancelación y estado consultable.
 */
export function crearCola({ limite = 5 } = {}) {
  const max = Math.max(1, Number(limite) || 5);
  const activos = new Map();
  const pendientes = [];

  function notificarEspera() {
    pendientes.forEach((item, indice) => {
      try {
        item.alEsperar?.(indice + 1);
      } catch {
        // el callback de SSE no debe romper la cola
      }
    });
  }

  function liberar(item, ok, valor) {
    if (activos.get(item.id) === item) activos.delete(item.id);
    if (ok) item.resolve(valor);
    else item.reject(valor);
    drenar();
  }

  function iniciar(item) {
    item.estado = 'activa';
    item.inicio = new Date().toISOString();
    activos.set(item.id, item);
    Promise.resolve()
      .then(() => item.ejecutar(item.controlador.signal))
      .then((resultado) => liberar(item, true, resultado))
      .catch((error) => liberar(item, false, error));
  }

  function drenar() {
    let cambios = false;
    while (activos.size < max && pendientes.length > 0) {
      const siguiente = pendientes.shift();
      cambios = true;
      iniciar(siguiente);
    }
    if (cambios) notificarEspera();
  }

  function enqueue(id, { meta = {}, ejecutar, alEsperar } = {}) {
    return new Promise((resolve, reject) => {
      const item = {
        id,
        meta,
        ejecutar,
        alEsperar,
        resolve,
        reject,
        controlador: new AbortController(),
        estado: 'pendiente',
        inicio: null,
      };
      if (activos.size < max) {
        iniciar(item);
      } else {
        pendientes.push(item);
        notificarEspera();
      }
    });
  }

  function cancelar(id) {
    const esperando = pendientes.findIndex((item) => item.id === id);
    if (esperando >= 0) {
      const [item] = pendientes.splice(esperando, 1);
      const error = new Error('cancelado');
      error.code = 'cancelado';
      item.reject(error);
      notificarEspera();
      return true;
    }
    const activo = activos.get(id);
    if (activo) {
      activo.controlador.abort();
      return true;
    }
    return false;
  }

  function estado() {
    return {
      limite: max,
      activos: [...activos.values()].map((item) => ({
        id: item.id,
        inicio: item.inicio,
        ...item.meta,
      })),
      pendientes: pendientes.map((item, indice) => ({
        id: item.id,
        posicion: indice + 1,
        ...item.meta,
      })),
      totalActivas: activos.size,
      totalPendientes: pendientes.length,
    };
  }

  return { enqueue, cancelar, estado, limite: max };
}
