import { cargarConfig, estadoProveedores } from './config.js';
import { crearAplicacion } from './app.js';

try {
  const config = cargarConfig();
  const { app, provider } = crearAplicacion({ config });
  if (config.esProduccion && config.jwtEsDemo) {
    throw new Error('JWT_SECRET demo no permitido en producción.');
  }
  const server = app.listen(config.puerto, '127.0.0.1', () => {
    console.log(`Vulpex Agent Bridge en http://127.0.0.1:${config.puerto}`);
    console.log(`Modo: ${provider.id === 'demo' ? 'demo local' : `API (${provider.id})`} · modelo: ${provider.model}`);
    console.log(`Admin UI: http://127.0.0.1:${config.puerto}/`);
    const configurados = estadoProveedores(config.env).filter((p) => p.configurado).map((p) => p.id);
    console.log(`Proveedores configurados: ${configurados.join(', ')}`);
  });
  const apagar = (senal) => {
    console.log(`Deteniendo por ${senal}...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => apagar('SIGINT'));
  process.on('SIGTERM', () => apagar('SIGTERM'));
} catch (error) {
  console.error(`No se pudo iniciar Vulpex Agent Bridge: ${error.message}`);
  process.exit(1);
}
