export const ROLES = ['ADMINISTRADOR', 'GERENCIA', 'VENTAS', 'ALMACEN'];

const PERMISOS = {
  ADMINISTRADOR: null,
  GERENCIA: null,
  VENTAS: ['erp_consultar_ventas', 'erp_stock_critico', 'docs_buscar', 'memoria_recordar'],
  ALMACEN: [
    'erp_stock_critico', 'erp_equipos_taller', 'erp_proponer_reposicion',
    'docs_buscar', 'memoria_recordar',
  ],
};

export function normalizarRol(rol) {
  const clave = String(rol || '').trim().toUpperCase();
  return ROLES.includes(clave) ? clave : 'VENTAS';
}

export function permiteHerramienta(rol, nombre) {
  const normalizado = normalizarRol(rol);
  if (normalizado === 'ADMINISTRADOR' || normalizado === 'GERENCIA') return true;
  return (PERMISOS[normalizado] || []).includes(nombre);
}

export function permisosPorRol() {
  return Object.fromEntries(ROLES.map((rol) => [rol, PERMISOS[rol] ? [...PERMISOS[rol]] : 'todas']));
}
