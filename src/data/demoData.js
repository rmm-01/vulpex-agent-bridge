export const VENTAS_DEMO = {
  periodo: 'Noviembre 2026',
  moneda: 'USD',
  lineas: [
    { linea: 'Línea A', zona: 'Norte', ingresos: 74200 },
    { linea: 'Línea B', zona: 'Centro', ingresos: 58650 },
    { linea: 'Línea C', zona: 'Sur', ingresos: 51400 },
  ],
};

export const STOCK_CRITICO_DEMO = [
  { producto: 'Filtro hidráulico HF-7', almacen: 'Taller', stock: 3, minimo: 12 },
  { producto: 'Aceite ISO 46 (baldes)', almacen: 'Almacén Central', stock: 4, minimo: 10 },
  { producto: 'Rodamiento 6205', almacen: 'Almacén Sur', stock: 5, minimo: 20 },
  { producto: 'Cable de acero 1/2"', almacen: 'Almacén Central', stock: 8, minimo: 25 },
];

export const EQUIPOS_TALLER_DEMO = [
  { equipo: 'Excavadora 03', estado: 'En taller', diasEnTaller: 7, responsable: 'R. Salas' },
  { equipo: 'Camión 01', estado: 'En taller', diasEnTaller: 3, responsable: 'M. Torres' },
  { equipo: 'Camioneta 04', estado: 'Operativo', diasEnTaller: 0, responsable: 'P. Gómez' },
  { equipo: 'Cargador 02', estado: 'Operativo', diasEnTaller: 0, responsable: 'L. Díaz' },
];

export const DOCUMENTOS_DEMO = [
  {
    id: 'MAN-COMPRAS',
    titulo: 'Manual de compras y requerimientos',
    resumen: 'Flujo de requerimientos por área, aprobación de Gerencia y segregación de funciones.',
  },
  {
    id: 'POL-INVENTARIO',
    titulo: 'Política de inventario y stock mínimo',
    resumen: 'Reglas de stock crítico, transferencias entre almacenes y valorización por costo promedio.',
  },
  {
    id: 'GUIA-REPOSICION',
    titulo: 'Guía de reposición de stock',
    resumen: 'Cómo preparar una propuesta de reposición a partir de alertas de stock crítico.',
  },
  {
    id: 'MAN-SEGURIDAD',
    titulo: 'Lineamientos de seguridad y datos',
    resumen: 'Las herramientas de demostración usan datos ficticios y solo lectura.',
  },
];
