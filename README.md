# Vulpex Agent Bridge · SSE + MCP

Puente de agentes en **Node.js 22** para un ERP de demostración: valida JWT, encola ejecuciones con límite de concurrencia, orquesta proveedores LLM **por API**, expone herramientas **MCP** con tokens de agente de 10 minutos, conserva memoria entre conversaciones e incluye consola de administración.

[![CI](https://github.com/rmm-01/vulpex-agent-bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/rmm-01/vulpex-agent-bridge/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-22C55E?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
![SSE](https://img.shields.io/badge/streaming-SSE-374151?style=flat-square)
![MCP](https://img.shields.io/badge/protocol-MCP-38bdf8?style=flat-square)

Proyecto de portafolio: escrito desde cero con marca genérica, datos ficticios y sin código, endpoints ni credenciales de empresas reales.

## Vista rápida

![Recorrido por Vulpex Agent Bridge: login, chat con herramientas MCP, propuesta, memoria y consola de administración](docs/demo.gif)

| Login | Chat con herramientas | Propuesta |
|---|---|---|
| ![Login](docs/screenshots/01-login.png) | ![Chat](docs/screenshots/02-chat-ventas.png) | ![Propuesta](docs/screenshots/03-chat-propuesta.png) |

| Admin · proveedor, cola y permisos | Admin · auditoría |
|---|---|
| ![Admin](docs/screenshots/04-admin.png) | ![Auditoría](docs/screenshots/07b-admin-auditoria.png) |

## Probar ahora

Requisitos: Node.js 22+ (probado con Node 24) o Docker.

```bash
npm install
npm start
# abre http://127.0.0.1:5095
```

Sin variables extra arranca en **modo demo local**: no necesita API keys ni proveedores externos y ejercita el bucle real de herramientas MCP con streaming SSE.

| Usuario | Contraseña | Rol | Herramientas |
|---|---|---|---|
| `admin` | `admin1234` | ADMINISTRADOR | Todas + consola Admin |
| `gerencia` | `demo1234` | GERENCIA | Todas |
| `ventas` | `demo1234` | VENTAS | Ventas, stock crítico, documentos, memoria |
| `almacen` | `demo1234` | ALMACEN | Stock, equipos, propuesta de reposición, documentos, memoria |

También se puede levantar con Docker:

```bash
docker compose up --build
# http://127.0.0.1:5095
```

## Qué incluye

- **Streaming SSE** en `POST /api/chat`: eventos `inicio`, `cola`, `token`, `herramienta`, `texto`, `fin` y `error`.
- **Cola de concurrencia FIFO** configurable (5 por defecto), posición en cola, cancelación de pendientes/activas y timeouts.
- **Proveedores LLM intercambiables por API** con contrato normalizado: `demo`, `anthropic`, `openrouter`, `opencode` y `openai-compatible`.
- **Bucle de tool-calling** en el puente: el modelo pide una herramienta, el puente la valida y ejecuta por MCP, devuelve el resultado al modelo y continúa hasta la respuesta final.
- **Servidor MCP** JSON-RPC 2.0 (`POST /mcp`) con `initialize`, `ping`, `tools/list` y `tools/call`, autenticado con **token de agente** de 10 minutos (`typ=agent`, `aud=mcp`).
- **Herramientas ficticias de ERP**: ventas del mes, stock crítico, equipos en taller, propuesta de reposición, búsqueda documental y memoria.
- **Permisos por rol**: el catálogo de herramientas se filtra y el servidor vuelve a validar aunque el cliente pida otra.
- **Memoria**: historial de conversación por usuario, preferencias breves entre conversaciones inyectadas en el prompt de sistema y persistencia local opcional en JSON.
- **Consola de administración**: proveedor/modelo activo, cola y trabajos activos con cancelación, métricas, proveedores configurados (sin exponer claves), permisos y auditoría.
- **Seguridad**: JWT HMAC firmado a mano con `node:crypto`, PBKDF2/scrypt para usuarios demo, límite de body, validación de esquemas de herramientas, auditoría sin secretos y aviso de modo demo.

## Flujo

```mermaid
flowchart LR
    UI[Web chat] -->|JWT usuario| CHAT[POST /api/chat SSE]
    CHAT --> Q[Cola FIFO · máx. 5]
    Q --> O[Orquestador]
    O -->|token agente 10 min| MCP[/MCP JSON-RPC/]
    O -->|system + historia + tools| P[Proveedor LLM API]
    P -->|texto / tool_call| O
    O -->|tools/call| MCP
    MCP -->|datos ficticios| O
    O -->|eventos SSE| UI
    O --> MEM[(Conversaciones · memoria · auditoría)]
```

## Proveedores LLM

El proveedor se elige con `LLM_PROVIDER`. Las claves se leen solo del entorno del servidor y nunca se devuelven en la API ni en la consola. Ejemplos:

```bash
# Anthropic Messages API nativa (streaming + tool_use)
LLM_PROVIDER=anthropic ANTHROPIC_API_KEY=... ANTHROPIC_MODEL=claude-sonnet-4-5 npm start

# OpenRouter (Chat Completions compatible)
LLM_PROVIDER=openrouter OPENROUTER_API_KEY=... OPENROUTER_MODEL=anthropic/claude-sonnet-4 npm start

# OpenCode / gateway OpenAI-compatible
LLM_PROVIDER=opencode OPENCODE_API_KEY=... OPENCODE_BASE_URL=https://tu-gateway/v1 OPENCODE_MODEL=... npm start

# Cualquier API OpenAI-compatible (OpenAI, DeepSeek, Groq, Ollama, LM Studio, etc.)
LLM_PROVIDER=openai-compatible LLM_API_KEY=... LLM_BASE_URL=http://127.0.0.1:11434/v1 LLM_MODEL=llama3.2 npm start
```

| Proveedor | Familia | Variable de API key | Modelo |
|---|---|---|---|
| `demo` | local determinista | - | `demo-local` |
| `anthropic` | Anthropic Messages | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` (default `claude-sonnet-4-5`) |
| `openrouter` | OpenAI-compatible | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL` |
| `opencode` | OpenAI-compatible | `OPENCODE_API_KEY` | `OPENCODE_MODEL` |
| `openai-compatible` | OpenAI-compatible | `LLM_API_KEY` | `LLM_MODEL` |

`OPENROUTER_HTTP_REFERER`, `OPENROUTER_X_TITLE` y `*_HEADERS_JSON` permiten cabeceras extra. Si el proveedor configurado está incompleto, el servidor falla al arrancar con un mensaje claro. En producción (`NODE_ENV=production`) se exige `JWT_SECRET` de 32+ caracteres y se rechaza el secreto demo.

## API principal

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/health` | Estado, proveedor, modelo y esquema. |
| `GET` | `/api/info` | Información pública, usuarios demo (sin contraseña) y proveedores configurados. |
| `POST` | `/api/auth/login` | `{ usuario, password }` → JWT de usuario (8 h por defecto). |
| `GET` | `/api/auth/perfil` | Usuario autenticado, proveedor y herramientas permitidas. |
| `POST` | `/api/chat` | `{ mensaje, conversacionId? }` → `text/event-stream`. |
| `GET` | `/api/conversaciones` | Conversaciones del usuario autenticado. |
| `GET` | `/api/conversaciones/:id` | Historial visible de una conversación propia. |
| `GET` | `/api/memoria` | Preferencias recordadas del usuario. |
| `POST` | `/mcp` | JSON-RPC 2.0 MCP; requiere token de agente (`Bearer`). |
| `GET` | `/api/admin/estado` | Proveedor, cola, métricas, usuarios, permisos y proveedores (solo ADMINISTRADOR). |
| `GET` | `/api/admin/proveedores` | Proveedor activo y proveedores configurados sin claves. |
| `GET` | `/api/admin/auditoria` | Auditoría reciente de chat, herramientas y denegaciones. |
| `POST` | `/api/admin/trabajos/:id/cancelar` | Cancela un trabajo en cola o activo. |

### Eventos SSE de `/api/chat`

- `inicio`: `{ conversacionId, proveedor, modelo }`.
- `cola`: `{ posicion }` mientras espera un cupo.
- `token`: `{ emitido, audiencia, expiraEnSegundos, herramientasPermitidas }` (sin exponer el token).
- `herramienta`: `{ nombre, estado: ejecutando|ok|error, duracionMs?, mensaje? }`.
- `texto`: `{ delta }`.
- `fin`: `{ conversacionId, texto, pasos, proveedor, modelo }`.
- `error`: `{ codigo, mensaje }`.

### Ejemplo MCP

```json
{ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }
```

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": { "name": "erp_consultar_ventas", "arguments": {} }
}
```

El token de agente incluye `rol`, `conversacionId` y `herramientas`, expira a los 10 minutos (`AGENT_TOKEN_TTL_SECONDS`) y no sirve como JWT de usuario en `/api/chat`.

## Variables de entorno

| Variable | Default | Descripción |
|---|---|---|
| `PORT` | `5095` | Puerto HTTP. |
| `JWT_SECRET` | secreto demo en desarrollo | Secreto HMAC para usuarios y agentes; obligatorio y 32+ caracteres en producción. |
| `DATA_FILE` | `./data/store.json` | Persistencia local de conversaciones, memoria, auditoría y propuestas. |
| `MAX_CONCURRENT` | `5` | Ejecuciones simultáneas permitidas en la cola. |
| `MAX_STEPS` | `6` | Máximo de iteraciones modelo/herramienta por consulta. |
| `AGENT_TOKEN_TTL_SECONDS` | `600` | Vigencia del token MCP de agente. |
| `USER_TOKEN_TTL_SECONDS` | `28800` | Vigencia del JWT de usuario. |
| `LLM_PROVIDER` | `demo` | `demo`, `anthropic`, `openrouter`, `opencode` u `openai-compatible`. |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_BASE_URL` | - | Configuración Anthropic. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_BASE_URL` | - | Configuración OpenRouter. |
| `OPENROUTER_HTTP_REFERER`, `OPENROUTER_X_TITLE` | - | Cabeceras opcionales OpenRouter. |
| `OPENCODE_API_KEY`, `OPENCODE_MODEL`, `OPENCODE_BASE_URL` | - | Configuración OpenCode/gateway compatible. |
| `LLM_API_KEY`, `LLM_MODEL`, `LLM_BASE_URL`, `LLM_HEADERS_JSON` | - | Configuración compatible genérica. |

`npm start` lee automáticamente `.env` si existe (`node --env-file-if-exists=.env`).

## Estructura

```
src/
  server.js                 arranque HTTP
  app.js                    Express: auth, chat SSE, MCP, admin y estáticos
  config.js                 entorno, validación y perfiles de proveedor
  auth/
    jwt.js                  firma/verificación JWT y hash scrypt
    middleware.js          usuario, admin y agente MCP
  queue/queue.js            cola FIFO con límite, cancelación y estado
  bridge/orchestrator.js    bucle LLM ↔ MCP, memoria y auditoría
  providers/
    index.js                fábrica de proveedores
    demoProvider.js         agente local determinista
    anthropicProvider.js    Messages API + tool_use streaming
    openaiCompatibleProvider.js  Chat Completions streaming (OpenRouter/OpenCode/etc.)
    sse.js                  parser SSE y utilidades
  mcp/
    server.js               JSON-RPC 2.0 MCP
    tools.js                herramientas y validación de argumentos
    permissions.js          permisos por rol
  data/
    demoUsers.js            usuarios demo con scrypt
    demoData.js             datos ficticios del ERP
    store.js                conversaciones, memoria, auditoría y persistencia
  admin-ui/                 consola web estática
test/                       18 pruebas con node:test
```

## Pruebas

```bash
npm test
```

Cubren autenticación y expiración de tokens, configuración de proveedores, streaming y tool calls de Anthropic y OpenAI-compatible con `fetch` simulado, cola de concurrencia y cancelación, MCP por rol, permisos, memoria, chat SSE end-to-end, administración sin fuga de secretos y validaciones HTTP. No se hacen llamadas reales a proveedores externos.

## Alcance y límites

- **Demo local**: los usuarios, contraseñas y datos del ERP son ficticios. Las herramientas son de solo lectura o crean borradores; no ejecutan compras ni escrituras reales.
- **Proveedores por API**: el modo `demo` no requiere red. Los adaptadores `anthropic` y `openai-compatible` están probados con respuestas HTTP simuladas; las pruebas reales dependen de las claves del entorno.
- **Persistencia**: JSON local con escritura best-effort; para producción convendría SQLite/PostgreSQL, migraciones y sesiones revocables.
- **Seguridad**: pensado para demo local/Docker; en producción agregar TLS, rate limiting distribuido, rotación de secretos y autorización real del ERP. Las API keys nunca se guardan en el repo ni se devuelven por API.
- **Sin integración ERP real**: las herramientas usan el conjunto ficticio de `demoData.js`; conectar un ERP real requiere adaptadores propios y revisión de permisos.

## Licencia

MIT. Ver [LICENSE](LICENSE).
