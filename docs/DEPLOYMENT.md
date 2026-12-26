# Deployment Guide

Twiggy Genie runs as three lightweight components: a PostgreSQL 16 database, a containerized FastAPI backend (serving REST, SSE, Genie, and `/mcp`), and a static React/Vite frontend (served by nginx in Docker or any static hosting platform with SPA rewrites).

## Live deployment

| Service | Public address |
|---|---|
| Vercel web app | [twiggy-genie-rho-flame.vercel.app](https://twiggy-genie-rho-flame.vercel.app) |
| Render backend | [twiggy-genie-api-qwcv.onrender.com](https://twiggy-genie-api-qwcv.onrender.com) |
| Authenticated MCP | [Streamable HTTP endpoint](https://twiggy-genie-api-qwcv.onrender.com/mcp) |

The backend uses Neon PostgreSQL. Free-tier cold starts can delay initial requests. For this deployment, use the Vercel origin for `CORS_ORIGINS`, the Render origin for `VITE_API_BASE_URL` and the full MCP endpoint for `VITE_MCP_URL`.

## Deployed MCP smoke test

On 26 December 2026, the Python MCP SDK 2.4.0 passed **24/24 smoke checks** against Render using two fresh evaluator accounts and protocol `2025-11-25`. This was a separate test from the [local intent benchmark](EVALUATION.md). The first 24 checks ran through account B’s history lookup. Two final reads verified account A’s state, bringing the total to **26/26 passing observations**. The table lists client-side timings in milliseconds, in call order.

| Checks | Observed result | ms |
|---|---|---|
| Health, readiness | HTTP 200 for both | 1516, 265 |
| Vercel preflight on evaluator token and MCP routes | HTTP 200, exact origin, POST, Authorization and Content-Type allowed | 110, 156 |
| Anonymous initialization | HTTP 401, `INVALID_BEARER` | 125 |
| Issue token and initialize for A, then B | Two authenticated sessions | 140, 250, 141, 203 |
| List tools | All 17 expected names and object input schemas | 360 |
| A views cart, searches, reads menu | Empty cart, restaurant R109, dish D2721 | 531, 344, 265 |
| A adds and views item, B views cart | A has one ₹92 item, B has a distinct empty cart | 250, 391, 687 |
| A previews, A submits a random ID, B submits A’s ID | Matching preview, both invalid attempts rejected with `CONFIRMATION_NOT_FOUND` | 250, 203, 188 |
| A places, tracks and cancels | `PLACED`, `PLACED`, `CANCELLED` | 375, 141, 437 |
| B tracks A’s order and checks history | `ORDER_NOT_FOUND`, empty history | 141, 156 |
| A views cart and tracks again | Empty cart, cancellation persisted | 141, 156 |

## Container Images and Compose Topology

The repository includes production-style Dockerfiles and `compose.yaml`:

- **`db` (`postgres:16`):** Persists data in the named volume `postgres_data` with a `pg_isready` healthcheck.
- **`backend` (`backend/Dockerfile`):** `python:3.12-slim` with `uv` `0.11.6`, locked install (`uv sync --locked --no-dev --no-install-project`), serving `uvicorn app.main:app --host 0.0.0.0 --port 8000`. Healthcheck probes `http://localhost:8000/ready`. Published to `127.0.0.1:8000` in Compose.
- **`frontend` (`frontend/Dockerfile`):** Two-stage build—`node:22-alpine` runs `npm ci && npm run build` with build-time `VITE_API_BASE_URL` and `VITE_MCP_URL`, then `nginx:1.27-alpine` serves `/usr/share/nginx/html`. Published to `127.0.0.1:8080` in Compose.
- **`frontend/nginx.conf`:** Serves fingerprinted assets with immutable 1-year caching, falls back to `/index.html` for SPA routes, and proxies `/api/` and exact `/mcp` to `http://backend:8000` with `proxy_buffering off` and `proxy_read_timeout 120s` (required for SSE).
- **`frontend/vercel.json`:** Provides SPA rewrite (`/(.*) → /index.html`) for static hosts that read Vercel routing config.

## Environment Variables

### Backend (runtime)

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | — | Async SQLAlchemy URL (`postgresql+asyncpg://user:pass@host:5432/dbname`) |
| `JWT_SECRET` | Yes | — | Random secret, **at least 32 UTF-8 bytes**. Startup fails if shorter or starts with `replace_with_`. |
| `JWT_ISSUER` | No | `twiggy-genie` | Expected JWT `iss` claim |
| `JWT_AUDIENCE` | No | `twiggy-genie-api` | Expected JWT `aud` claim |
| `GENIE_PROVIDER` | No | `google` | LLM provider selector (only `google` is implemented) |
| `GENIE_MODEL` | No | `gemini-3.5-flash-lite` | Model name passed to `ChatGoogleGenerativeAI` |
| `GEMINI_API_KEY` | For Genie | — | Gemini Developer API key (use a free-tier billing-disabled project if avoiding spend). Without it, manual commerce and MCP still work; `/api/chat` returns `503 PROVIDER_UNAVAILABLE`. |
| `GENIE_MAX_OUTPUT_TOKENS` | No | `4000` | Max output tokens per model call |
| `GENIE_TIMEOUT_SECONDS` | No | `20` | Per-model-request timeout in seconds |
| `GENIE_MAX_RETRIES` | No | `2` | SDK-level retry count passed to `ChatGoogleGenerativeAI` |
| `GENIE_THINKING_LEVEL` | No | `medium` | One of `minimal`, `low`, `medium`, `high` |
| `CORS_ORIGINS` | Separate-origin frontend | empty | Comma-separated exact allowed frontend origins (e.g., `https://twiggy-genie-rho-flame.vercel.app`). Allows `GET, POST, PATCH, PUT, DELETE, OPTIONS` and `Authorization, Content-Type, Accept`; exposes `Mcp-Session-Id`. |
| `MCP_ALLOWED_HOSTS` | Public MCP | empty | Comma-separated public backend hostnames as received in the HTTP Host header. Include a port only when forwarded. |
| `MCP_ALLOWED_ORIGINS` | Browser MCP clients | empty | Comma-separated trusted HTTP(S) origins including scheme and any non-default port. |

### MCP hostname and origin validation

Set `MCP_ALLOWED_HOSTS` on Render to `twiggy-genie-api-qwcv.onrender.com`. Add any custom domain used by clients. Omit the scheme, path, trailing slash and wildcards. Restart the backend after changing these settings.

The server always accepts Genie’s loopback host on port 8000 and the local nginx proxy’s portless loopback host. Local browser origins on ports 8000 and 8080 are included. An external client sending a bearer header without an Origin needs only the public hostname. For a browser client calling MCP directly, add its exact origin to both `MCP_ALLOWED_ORIGINS` and `CORS_ORIGINS`. The web app uses REST and SSE for its own requests.

With valid credentials, an unknown host returns HTTP 421 and an untrusted Origin returns HTTP 403. Missing or invalid bearer credentials return HTTP 401 before transport validation.

### PostgreSQL (Docker Compose only)

| Variable | Required | Description |
|---|---|---|
| `POSTGRES_DB` | Yes | Database name |
| `POSTGRES_USER` | Yes | Database user |
| `POSTGRES_PASSWORD` | Yes | Database password (must match `DATABASE_URL`) |

### Frontend (build-time for static hosting, dev-time for Vite)

| Variable | Required | Default | Description |
|---|---|---|---|
| `VITE_API_BASE_URL` | Separate-origin builds | empty (same-origin) | Deployed backend origin with no trailing slash (e.g., `https://twiggy-genie-api-qwcv.onrender.com`). Leave empty when proxied via nginx or Vite dev server. |
| `VITE_MCP_URL` | No | `${VITE_API_BASE_URL}/mcp` when configured, otherwise `http://127.0.0.1:8000/mcp` in dev or the current origin's `/mcp` in production | Public remote `/mcp` URL displayed on the **Connect AI** page |
| `VITE_DEV_PROXY_TARGET` | No (dev only) | `http://127.0.0.1:8000` | Proxy target used only by `npm run dev` |

Never place `GEMINI_API_KEY`, `JWT_SECRET`, or database credentials in frontend build variables (`VITE_*` values are embedded in public JS bundles).

## Local Docker Deployment

```powershell
Copy-Item .env.example .env
# Edit .env: set POSTGRES_PASSWORD, matching DATABASE_URL, a >=32-byte random JWT_SECRET, and GEMINI_API_KEY.
docker compose up -d --build --wait
docker compose exec -T backend alembic upgrade head
docker compose cp data/twiggy_genie_v1 backend:/tmp/twiggy_genie_v1
docker compose exec -T backend python -m scripts.seed /tmp/twiggy_genie_v1
```

Stop containers while keeping the database volume:

```powershell
docker compose down
```

## Database Migrations and Seeding

- Schema management is explicit—the app does **not** run `create_all` or auto-migrate at startup.
- Apply migrations before serving traffic:
  ```bash
  alembic upgrade head
  ```
- Seed the supplied dataset idempotently (accepts either the extracted JSON directory containing `restaurants.json` and `dishes.json`, or the original ZIP archive):
  ```bash
  python -m scripts.seed /path/to/twiggy_genie_v1
  ```
- Verify parity: `120` restaurants (`R001`–`R120`), `3,000` dishes (`D0001`–`D3000`, 25 per restaurant), zero orphaned dishes. Repeated seed runs update only changed rows inside a single transaction and never touch user data.

## Production Requirements

1. **HTTPS and origins:** Serve backend, `/mcp`, and frontend over HTTPS. Browser Web Speech dictation requires a secure context (`HTTPS` or `localhost`). When frontend and backend are on separate origins, set `CORS_ORIGINS` to the exact frontend origin (no wildcard with credentials) and bake `VITE_API_BASE_URL` (and optionally `VITE_MCP_URL`) into the frontend build.
2. **SSE proxy buffering:** Reverse proxies in front of the backend must disable response buffering (`X-Accel-Buffering: no` is already sent by the backend) and allow long-lived HTTP connections:
   - Order tracking SSE stays open up to **180 seconds**.
   - Genie chat SSE holds open for the **60-second** turn deadline with `: keep-alive` comments every 10 seconds.
   - Note that `frontend/nginx.conf` currently sets `proxy_read_timeout 120s`; this is an idle timeout between reads. The order stream sends updates or keep-alives every two seconds. A separate Vercel frontend connects directly to the backend.
3. **Internal Genie loopback URL:** `backend/app/agent/executor.py` currently hardcodes `MCP_URL = "http://127.0.0.1:8000/mcp"`. In production, the backend process must listen on port `8000` (matching `backend/Dockerfile`) and permit loopback HTTP to itself. Changing the backend port requires making `MCP_URL` configurable or updating the constant.
4. **PostgreSQL TLS and pooling:** `make_engine` configures `pool_pre_ping=True` with a 5-second connect timeout and SQLAlchemy default pool sizing. Verify `sslmode` / driver options (`asyncpg` uses `ssl=require` rather than `sslmode=require`) and connection limits if using a serverless or pooled PostgreSQL host.
5. **Secrets and startup checks:** Generate a cryptographically random `JWT_SECRET` (for example, `python -c "import secrets; print(secrets.token_hex(32))"`). Inject all secrets through the host's secret store—never bake `.env` into Docker images or commit it to Git.
6. **Health and readiness probes:**
   - Liveness: `GET /health` → `200 {"status": "ok"}` (no DB dependency).
   - Readiness: `GET /ready` → `200 {"status": "ready"}` when `SELECT 1` succeeds, `503 {"status": "unavailable"}` otherwise.
7. **External network access:** Outbound HTTPS is required for the Gemini Developer API (Genie inference) and optionally `https://api.open-meteo.com/v1/forecast` (3-second timeout; gracefully falls back to time-only context when blocked or unavailable).
8. **Production hardening considerations (not built into the app):**
   - Add edge rate limiting on `/api/auth/*`, `/api/eval/token`, `/api/chat`, and `/mcp` before exposing broadly.
   - Verify whether `/api/eval/token` should remain publicly accessible during judging and restrict or monitor synthetic account creation afterward.
   - Confirm free-tier host sleep/cold-start timeouts against automated grading timeouts and judging availability windows.
   - Free-tier Gemini requests may be subject to provider data-usage terms and tight RPM/TPM/RPD quotas; use synthetic evaluator data during testing.

## Post-Deployment Smoke Checklist

- `GET /health` returns `200 ok`; `GET /ready` returns `200 ready`.
- `POST /api/eval/token` returns `200 {"token": "..."}` only, and distinct calls produce isolated accounts.
- `GET /api/restaurants` returns `401` without a bearer token and seeded data with a valid token.
- `/mcp` rejects unauthenticated calls with `401`, and `tools/list` returns all 17 tools with a valid bearer token.
- Verify signup and returning login using [browser test access](../README.md#browser-test-access). Test catalogue search, menus, item removal, cart clearing and order history against the separate backend origin.
- Test a stale stage-one chat approval after advancing to stage two in a second tab. Expect `409 STALE_APPROVAL`, a refreshed preview and no automatic replay.
- Browser frontend loads over HTTPS, SPA deep links (e.g., `/explore`, `/genie`, `/orders`) resolve without 404s, CORS succeeds, and SSE streams progress live without buffering.
- Run one manual test covering add → edit → preview → explicit confirmation (including `> ₹2,000` two-stage confirmation if desired), live order tracking, cancellation (`< 60s`), and profile safety-relaxation password prompt.
