const DEMO_SECRET = 'vulpex-agent-bridge-demo-secret-2026';

export const PROVEEDORES_SOPORTADOS = ['demo', 'anthropic', 'openrouter', 'opencode', 'openai-compatible'];

function entero(valor, porDefecto) {
  const n = Number.parseInt(String(valor ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
}

function jsonSeguro(texto) {
  if (!texto) return {};
  try {
    const obj = JSON.parse(texto);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    return {};
  }
}

function perfilProveedor(env, nombre) {
  const key = (k) => (env[k] || '').trim();
  if (nombre === 'anthropic') {
    return {
      id: 'anthropic',
      family: 'anthropic',
      baseUrl: (key('ANTHROPIC_BASE_URL') || 'https://api.anthropic.com').replace(/\/+$/, ''),
      apiKey: key('ANTHROPIC_API_KEY') || key('LLM_API_KEY'),
      model: key('ANTHROPIC_MODEL') || key('LLM_MODEL') || 'claude-sonnet-4-5',
      headers: jsonSeguro(key('ANTHROPIC_HEADERS_JSON')),
    };
  }
  if (nombre === 'openrouter') {
    const headers = { ...jsonSeguro(key('OPENROUTER_HEADERS_JSON')) };
    if (key('OPENROUTER_HTTP_REFERER')) headers['HTTP-Referer'] = key('OPENROUTER_HTTP_REFERER');
    if (key('OPENROUTER_X_TITLE')) headers['X-Title'] = key('OPENROUTER_X_TITLE');
    return {
      id: 'openrouter',
      family: 'openai-compatible',
      baseUrl: (key('OPENROUTER_BASE_URL') || 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
      apiKey: key('OPENROUTER_API_KEY') || key('LLM_API_KEY'),
      model: key('OPENROUTER_MODEL') || key('LLM_MODEL'),
      headers,
    };
  }
  if (nombre === 'opencode') {
    return {
      id: 'opencode',
      family: 'openai-compatible',
      baseUrl: (key('OPENCODE_BASE_URL') || key('LLM_BASE_URL')).replace(/\/+$/, ''),
      apiKey: key('OPENCODE_API_KEY') || key('LLM_API_KEY'),
      model: key('OPENCODE_MODEL') || key('LLM_MODEL'),
      headers: { ...jsonSeguro(key('LLM_HEADERS_JSON')), ...jsonSeguro(key('OPENCODE_HEADERS_JSON')) },
    };
  }
  return {
    id: 'openai-compatible',
    family: 'openai-compatible',
    baseUrl: key('LLM_BASE_URL').replace(/\/+$/, ''),
    apiKey: key('LLM_API_KEY'),
    model: key('LLM_MODEL'),
    headers: jsonSeguro(key('LLM_HEADERS_JSON')),
  };
}

export function estadoProveedores(env) {
  return PROVEEDORES_SOPORTADOS.map((id) => {
    if (id === 'demo') return { id, configurado: true, modelo: 'demo-local' };
    const perfil = perfilProveedor(env, id);
    return {
      id,
      configurado: Boolean(perfil.apiKey && perfil.model && perfil.baseUrl),
      modelo: perfil.model || null,
      baseUrl: perfil.baseUrl || null,
    };
  });
}

export function cargarConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const jwtSecret = (env.JWT_SECRET || '').trim() || (nodeEnv === 'production' ? '' : DEMO_SECRET);
  if (nodeEnv === 'production' && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET es obligatorio en producción y debe tener al menos 32 caracteres.');
  }
  const proveedorId = (env.LLM_PROVIDER || 'demo').trim().toLowerCase();
  if (!PROVEEDORES_SOPORTADOS.includes(proveedorId)) {
    throw new Error(`LLM_PROVIDER inválido: "${proveedorId}". Usa: ${PROVEEDORES_SOPORTADOS.join(', ')}.`);
  }
  const proveedor = proveedorId === 'demo'
    ? { id: 'demo', family: 'demo', baseUrl: '', apiKey: '', model: (env.DEMO_MODEL || 'demo-local'), headers: {} }
    : perfilProveedor(env, proveedorId);
  if (proveedorId !== 'demo' && (!proveedor.apiKey || !proveedor.model || !proveedor.baseUrl)) {
    throw new Error(`Proveedor "${proveedorId}" incompleto: revisa LLM_*_API_KEY, LLM_*_MODEL y LLM_*_BASE_URL.`);
  }

  return {
    nodeEnv,
    esProduccion: nodeEnv === 'production',
    puerto: entero(env.PORT, 5095),
    jwtSecret,
    jwtEsDemo: jwtSecret === DEMO_SECRET,
    dataFile: env.DATA_FILE || './data/store.json',
    maxConcurrent: entero(env.MAX_CONCURRENT, 5),
    maxSteps: entero(env.MAX_STEPS, 6),
    agentTokenTtlSeconds: entero(env.AGENT_TOKEN_TTL_SECONDS, 600),
    userTokenTtlSeconds: entero(env.USER_TOKEN_TTL_SECONDS, 8 * 3600),
    provider: proveedor,
    env,
  };
}
