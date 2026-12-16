import {
  VENTAS_DEMO, STOCK_CRITICO_DEMO, EQUIPOS_TALLER_DEMO, DOCUMENTOS_DEMO,
} from '../data/demoData.js';

function validarEsquema(argumentos, esquema) {
  if (!esquema || esquema.type !== 'object') return null;
  if (argumentos === null || typeof argumentos !== 'object' || Array.isArray(argumentos)) {
    return 'Los argumentos deben ser un objeto JSON.';
  }
  for (const requerido of esquema.required || []) {
    if (!(requerido in argumentos)) return `Falta el argumento obligatorio "${requerido}".`;
  }
  const propiedades = esquema.properties || {};
  for (const [clave, valor] of Object.entries(argumentos)) {
    if (esquema.additionalProperties === false && !(clave in propiedades)) {
      return `Argumento no permitido: "${clave}".`;
    }
    const definicion = propiedades[clave];
    if (!definicion) continue;
    if (definicion.type === 'string' && typeof valor !== 'string') return `"${clave}" debe ser texto.`;
    if (definicion.type === 'number' && typeof valor !== 'number') return `"${clave}" debe ser número.`;
    if (definicion.type === 'boolean' && typeof valor !== 'boolean') return `"${clave}" debe ser booleano.`;
    if (definicion.type === 'array' && !Array.isArray(valor)) return `"${clave}" debe ser una lista.`;
    if (definicion.enum && !definicion.enum.includes(valor)) {
      return `"${clave}" debe ser uno de: ${definicion.enum.join(', ')}.`;
    }
    if (definicion.type === 'string' && definicion.maxLength && valor.length > definicion.maxLength) {
      return `"${clave}" supera el largo máximo (${definicion.maxLength}).`;
    }
  }
  return null;
}

export function crearHerramientas(store) {
  return [
    {
      name: 'erp_consultar_ventas',
      description: 'Consulta las ventas ficticias del periodo actual por línea y zona.',
      inputSchema: {
        type: 'object',
        properties: { periodo: { type: 'string', maxLength: 40 } },
        additionalProperties: false,
      },
      async execute() {
        const total = VENTAS_DEMO.lineas.reduce((suma, l) => suma + l.ingresos, 0);
        return { periodo: VENTAS_DEMO.periodo, moneda: VENTAS_DEMO.moneda, total, lineas: VENTAS_DEMO.lineas };
      },
    },
    {
      name: 'erp_stock_critico',
      description: 'Lista productos ficticios por debajo del stock mínimo.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        return { productos: STOCK_CRITICO_DEMO, cantidad: STOCK_CRITICO_DEMO.length };
      },
    },
    {
      name: 'erp_equipos_taller',
      description: 'Consulta equipos de la flota ficticia que están en taller y sus días acumulados.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      async execute() {
        const taller = EQUIPOS_TALLER_DEMO.filter((e) => e.estado === 'En taller');
        return { equipos: EQUIPOS_TALLER_DEMO, enTaller: taller.length, cantidad: EQUIPOS_TALLER_DEMO.length };
      },
    },
    {
      name: 'erp_proponer_reposicion',
      description: 'Prepara un borrador de propuesta de reposición para productos con stock crítico. No ejecuta compras reales.',
      inputSchema: {
        type: 'object',
        properties: {
          prioridad: { type: 'string', enum: ['normal', 'alta'] },
          observacion: { type: 'string', maxLength: 160 },
        },
        additionalProperties: false,
      },
      async execute(args, ctx) {
        const items = STOCK_CRITICO_DEMO.slice(0, 2).map((p) => ({
          descripcion: p.producto,
          cantidad: Math.max(p.minimo - p.stock, p.minimo),
          motivo: `Stock ${p.stock} / mínimo ${p.minimo}`,
        }));
        const propuesta = store.crearPropuesta({
          titulo: 'Reposición de stock crítico',
          detalle: `Borrador ${args.prioridad || 'normal'} con datos ficticios; requiere aprobación humana.`,
          items,
          usuarioId: ctx.usuarioId,
        });
        return { propuesta };
      },
    },
    {
      name: 'docs_buscar',
      description: 'Busca en documentos internos ficticios del ERP (compras, inventario, seguridad).',
      inputSchema: {
        type: 'object',
        properties: { consulta: { type: 'string', minLength: 1, maxLength: 120 } },
        required: ['consulta'],
        additionalProperties: false,
      },
      async execute(args) {
        const q = String(args.consulta).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const terminos = q.split(/\s+/).filter((t) => t.length > 2);
        const resultados = DOCUMENTOS_DEMO.filter((doc) => {
          const texto = `${doc.titulo} ${doc.resumen}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          return terminos.length === 0 || terminos.some((t) => texto.includes(t));
        });
        return { consulta: args.consulta, resultados };
      },
    },
    {
      name: 'memoria_recordar',
      description: 'Guarda una preferencia breve del usuario para futuras conversaciones.',
      inputSchema: {
        type: 'object',
        properties: { texto: { type: 'string', minLength: 3, maxLength: 240 } },
        required: ['texto'],
        additionalProperties: false,
      },
      async execute(args, ctx) {
        const preferencias = store.agregarPreferencia(ctx.usuarioId, args.texto);
        return { guardado: true, texto: args.texto, totalPreferencias: preferencias.length };
      },
    },
  ];
}

export { validarEsquema };
