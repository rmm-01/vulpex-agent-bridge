/**
 * Usuarios ficticios de demostración. Las contraseñas están almacenadas como scrypt + sal.
 * Credenciales documentadas en README: admin/admin1234 y rol/demo1234.
 */
export const USUARIOS_DEMO = [
  {
    id: 1,
    usuario: 'admin',
    nombre: 'Administrador Vulpex',
    rol: 'ADMINISTRADOR',
    salt: 'vulpex-demo-admin',
    passwordHash: 'f276d4a5b980a6b70fa5e38714d4f5e4d07f6ceb35b89675ff230ca6c1d06b41',
  },
  {
    id: 2,
    usuario: 'gerencia',
    nombre: 'Lucía Paredes',
    rol: 'GERENCIA',
    salt: 'vulpex-demo-gerencia',
    passwordHash: '9086dc007da6c19023a5b10f59803ae1e7c0326518af1fbae1f61d9607ab7d25',
  },
  {
    id: 3,
    usuario: 'ventas',
    nombre: 'Sofía Herrera',
    rol: 'VENTAS',
    salt: 'vulpex-demo-ventas',
    passwordHash: 'e643cf2169a87b99bc6d880824a7b1a1698b555f2f03634f550a15828f134aa3',
  },
  {
    id: 4,
    usuario: 'almacen',
    nombre: 'Carlos Medina',
    rol: 'ALMACEN',
    salt: 'vulpex-demo-almacen',
    passwordHash: '167b10e687e77d958706e1a8ec50ceafb68f6a15db21a553e5f9d7b676432b51',
  },
];

export function usuarioPublico(usuario) {
  return { id: usuario.id, usuario: usuario.usuario, nombre: usuario.nombre, rol: usuario.rol };
}
