import { crearProveedorDemo } from './demoProvider.js';
import { crearProveedorAnthropic } from './anthropicProvider.js';
import { crearProveedorOpenAICompatible } from './openaiCompatibleProvider.js';

export function crearProveedor(config, opciones = {}) {
  const perfil = config.provider;
  if (perfil.id === 'demo') {
    return crearProveedorDemo({ delayMs: opciones.demoDelayMs ?? 12 });
  }
  if (perfil.family === 'anthropic') {
    return crearProveedorAnthropic(perfil, opciones);
  }
  if (perfil.family === 'openai-compatible') {
    return crearProveedorOpenAICompatible(perfil, opciones);
  }
  throw new Error(`Familia de proveedor no soportada: ${perfil.id}`);
}
