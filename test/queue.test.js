import test from 'node:test';
import assert from 'node:assert/strict';
import { crearCola } from '../src/queue/queue.js';

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

test('cola FIFO respeta el límite de concurrencia y notifica posiciones', async () => {
  const cola = crearCola({ limite: 2 });
  const iniciados = [];
  const esperas = [];
  let activos = 0;
  let maxActivos = 0;
  const tareas = [];
  for (let i = 1; i <= 4; i += 1) {
    const id = `job-${i}`;
    tareas.push(cola.enqueue(id, {
      meta: { usuario: `u${i}` },
      alEsperar: (posicion) => esperas.push([id, posicion]),
      ejecutar: async () => {
        iniciados.push(id);
        activos += 1;
        maxActivos = Math.max(maxActivos, activos);
        await dormir(25);
        activos -= 1;
        return id;
      },
    }));
  }
  const estadoInicial = cola.estado();
  assert.equal(estadoInicial.totalActivas, 2);
  assert.equal(estadoInicial.totalPendientes, 2);
  assert.equal(estadoInicial.pendientes[0].posicion, 1);
  const resultados = await Promise.all(tareas);
  assert.deepEqual(resultados, ['job-1', 'job-2', 'job-3', 'job-4']);
  assert.deepEqual(iniciados, ['job-1', 'job-2', 'job-3', 'job-4']);
  assert.equal(maxActivos, 2);
  assert.ok(esperas.some(([id, pos]) => id === 'job-4' && pos === 2));
  assert.equal(cola.estado().totalActivas, 0);
});

test('cola cancela pendientes y aborta activos', async () => {
  const cola = crearCola({ limite: 1 });
  let abortado = false;
  const activo = cola.enqueue('activo', {
    ejecutar: (signal) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        abortado = true;
        reject(new Error('cancelado'));
      }, { once: true });
    }),
  });
  let iniciadoPendiente = false;
  const pendiente = cola.enqueue('pendiente', {
    ejecutar: async () => { iniciadoPendiente = true; return 'ok'; },
  });
  assert.equal(cola.estado().totalPendientes, 1);
  assert.equal(cola.cancelar('pendiente'), true);
  await assert.rejects(pendiente, /cancelado/);
  assert.equal(cola.cancelar('activo'), true);
  await assert.rejects(activo, /cancelado/);
  assert.equal(abortado, true);
  await dormir(5);
  assert.equal(iniciadoPendiente, false);
  assert.equal(cola.cancelar('no-existe'), false);
});
