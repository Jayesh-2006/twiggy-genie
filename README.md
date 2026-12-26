# Twiggy Genie

**Natural-language food ordering with deterministic safety guardrails, an authenticated remote MCP server, and a live React web app.**

Built for the **India AI Open — Round 2 (AI Engineer Build)**.

## Problem

Ordering food through an AI assistant requires more than fluent chat: assistants must honor strict dietary and allergen exclusions, spending caps, restaurant availability, delivery time limits, and explicit human confirmation before placing an order—even when catalogue descriptions contain prompt injections or when carts are edited concurrently across web UI, chat, and external AI assistants.

## Solution

Twiggy Genie pairs a single modular **FastAPI + PostgreSQL** commerce backend with:

1. **Shared Commerce & Deterministic Guardrails:** One authoritative service layer backs manual REST ordering, the built-in Genie agent, and external MCP clients. Diet hierarchy, canonical allergen normalization, closed-restaurant blocking, single-restaurant cart integrity, budgets, integer-paise arithmetic, and confirmation capabilities are all enforced in code—never left to prompt compliance alone.
2. **Authenticated Remote Streamable HTTP MCP Server (`/mcp`):** Exposes **17 typed tools** (8 required + 9 additional) protected by per-request Bearer JWT authentication, sharing the exact same database cart, services, and safety checks.
3. **Genie Conversational Agent (LangGraph + Gemini):** Uses the real loopback HTTP `/mcp` server with the caller's bearer token for every commerce operation, streams live tool activity over SSE, remembers delivered-order preferences (read-only/soft ranking), and keeps `place_order` outside model control behind separate explicit user confirmation turns (with two-stage rotation above ₹2,000).
4. **React Web App:** Full manual browsing, cart editing (exact quantities, same-restaurant swap, explicit replacement, temporary cart budget), profile & learned-preference controls, live SSE order tracking, Genie chat with voice dictation/playback, and a **Connect AI** setup page.

## Key Features

### Core Ordering & Safety
- **Authentication & isolated identities:** Argon2id password signup/login, 24-hour HS256 Bearer JWTs, password-confirmed manual relaxation of saved safety constraints (`403` without password), and `POST /api/eval/token` creating fresh isolated evaluator accounts (`{token}`).
- **Catalogue search, ranking & ETA:** Filters 120 restaurants and 3,000 dishes by city, cuisine, veg/Jain/eggetarian/nonveg diet, allergens, price/budget, rating, spice (`0–5`), and ETA (`prep_minutes + Haversine travel`), rejecting closed restaurants (`is_open = false`) and stripping raw restaurant descriptions from all API, MCP, and LLM payloads.
- **Transactional shared cart:** Integer-paise math, optimistic `version` checks, restrictive persisted constraints, single-restaurant invariant, atomic same-restaurant swap, explicit versioned restaurant replacement, and invalid-cart violation reporting without silent item deletion.
- **Budget authorization:** A saved default applies unless explicitly overridden for the current cart. Genie asks for separate approval. REST and external MCP treat an explicit `budget_override` as the authenticated client’s authorization. External assistants must obtain the user’s agreement to the exact amount before sending it. The override cannot raise an additional hard cart cap or change the saved profile.
- **Two-stage checkout confirmations:** Single-use 5-minute UUID capabilities bound to cart/profile versions, SHA-256 snapshot digest, and total; orders strictly above **₹2,000** (`200,000` paise) require two separate explicit approvals with UUID rotation. The web app sends the displayed assistant turn ID as `approval_turn_id` and refreshes on `409 STALE_APPROVAL` without replaying the reply.
- **Simulated order lifecycle & cancellation:** Timestamp-derived progression (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED` at `0/10/20/60/120s`) with terminal idempotent cancellation before `OUT_FOR_DELIVERY` (`< 60s`).

### Streaming, Personalization & Bonus Capabilities
- **SSE streaming:** Live chat tool traces and validated final-reply streaming (`POST /api/chat` with `Accept: text/event-stream`), plus real-time order tracking (`GET /api/orders/{order_id}/events`, 2s polling, 180s window).
- **Learned preference memory:** Recency-weighted (30-day half-life) SQL summary over `DELIVERED` orders only—influencing a soft 10% ranking term and advisory context—with user controls to disable (`PATCH /api/preferences`) or reset (`POST /api/preferences/reset`). Never overrides explicit requests or safety constraints.
- **Multilingual / Hinglish chat:** Prompt-driven language matching plus standalone English and Hindi/Hinglish checkout approval/decline recognition (`yes`, `haan`, `haan kar do`, `हाँ`, `no`, `nahi`, `नहीं`, etc.).
- **Browser-native voice I/O:** Web Speech API dictation (`en-IN` / `hi-IN`) appending transcripts to the editable draft (requiring explicit Send) and `speechSynthesis` reply playback with voice selection and Stop control.
- **Time & weather-aware suggestions:** Server-side IST time-of-day context plus optional bounded (3s) [Open-Meteo](https://open-meteo.com/) weather lookup using rounded city-centroid coordinates, with graceful time-only fallback.
- **Not implemented:** Group ordering with share links is not included in this build.

## Architecture

```mermaid
flowchart TD
    UI["React + Vite Web App"] -->|REST + SSE + Bearer JWT| API["FastAPI Backend"]
    EXT["External MCP Client"] -->|Streamable HTTP /mcp + Bearer JWT| MCP["MCP ASGI Adapter (17 tools)"]
    API --> AG["Genie Agent (LangGraph)"]
    AG -->|Loopback Streamable HTTP + User Bearer| MCP
    AG --> LLM["LangChain Google Adapter (Gemini)"]
    AG -.->|Optional 3s city-centroid lookup| WX["Open-Meteo API"]
    API --> SVC["Shared Commerce Services"]
    MCP --> SVC
    SVC --> GRD["Deterministic Guardrails"]
    SVC --> DB[("PostgreSQL 16")]
    GRD --> DB
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for request flows, locking order, ETA and ranking formulas, checkout state transitions, and Genie turn orchestration.

## Technology Stack

| Layer | Technologies (locked versions) |
|---|---|
| Backend | Python `3.12`, FastAPI `0.168.3`, Uvicorn `0.58.0`, Pydantic `2.14.4`, `pydantic-settings` `2.16.4`, `uv` `0.11.6` |
| Database | PostgreSQL `16`, SQLAlchemy `2.1.10` (async), `asyncpg` `0.32.0`, Alembic `1.20.1` |
| Auth & Security | PyJWT `2.15.1` (HS256, 24h), `argon2-cffi` `25.1.0` (Argon2id, bounded concurrency) |
| MCP | Official Python `mcp` SDK `2.4.0` (stateless JSON Streamable HTTP), `httpx2` `2.18.1` |
| Agent & LLM | LangGraph `1.3.6`, `langchain-core` `1.9.6`, `langchain-google-genai` `4.6.1`, default `gemini-3.5-flash-lite` |
| Frontend | React `19.3.1`, TypeScript `5.9.3`, Vite `6.4.6`, Tailwind CSS `4.3.5`, React Router `7.18.8`, TanStack Query `5.108.9`, `lucide-react` `0.475.0` |
| Deployment | Docker Compose (`postgres:16`, `python:3.12-slim`, `node:22-alpine` → `nginx:1.27-alpine`) |

## Deployment URLs

Deployment URLs are pending final hosting and intentionally left as placeholders:

| Surface | URL |
|---|---|
| Web App (Frontend) | `<DEPLOYED_FRONTEND_URL>` *(placeholder — pending deployment)* |
| REST API (Backend) | `<DEPLOYED_BACKEND_URL>` *(placeholder — pending deployment)* |
| Remote MCP Endpoint | `<DEPLOYED_BACKEND_URL>/mcp` *(placeholder — pending deployment)* |

## Local Setup

### Prerequisites
- Docker Desktop (or Docker Engine + Compose v2)
- Node.js 22+ *(optional, only if running the Vite dev server outside Docker)*
- Python 3.12 *(optional, only if running `evals/` scripts on the host)*
- A Gemini Developer API key (free-tier billing-disabled project recommended) for Genie chat; manual commerce and MCP work without it.
- Supplied `twiggy_genie_v1` dataset *(not committed in `/data/`—see dataset note below)*.

### 1. Configure Environment

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set:
- `POSTGRES_PASSWORD` and matching password in `DATABASE_URL`
- `JWT_SECRET` — random secret of at least 32 bytes (e.g. `python -c "import secrets; print(secrets.token_hex(32))"`)
- `GEMINI_API_KEY` — required for Genie `/api/chat`

### 2. Start Stack, Migrate, and Seed

```powershell
docker compose up -d --build --wait
docker compose exec -T backend alembic upgrade head
docker compose cp data/twiggy_genie_v1 backend:/tmp/twiggy_genie_v1
docker compose exec -T backend python -m scripts.seed /tmp/twiggy_genie_v1
```

Services listen locally on:
- **Web App (nginx + reverse proxy):** `http://127.0.0.1:8080`
- **Backend API:** `http://127.0.0.1:8000` (health: `/health`, readiness: `/ready`, OpenAPI: `/docs`)
- **MCP Endpoint:** `http://127.0.0.1:8000/mcp`

Stop services while keeping data: `docker compose down`.

### 3. Optional Frontend Dev Server (with hot reload)

```powershell
cd frontend
Copy-Item .env.example .env
npm ci
npm run dev
```

Runs at `http://localhost:5173` and proxies `/api`, `/health`, `/ready`, and `/mcp` to `VITE_DEV_PROXY_TARGET` (default `http://127.0.0.1:8000`).

> **Dataset note:** `data/twiggy_genie_v1/` is excluded via `.gitignore` because `data/twiggy_genie_v1/README.md` does not specify public redistribution permission. Place your supplied dataset copy under `data/twiggy_genie_v1/` (or pass the ZIP archive directly to `scripts.seed`).

## Browser test access

Open the web app at `http://127.0.0.1:8080` locally or use the deployed frontend origin. Visit `/signup` and create a disposable account with a unique valid email address, a password of 8–128 characters, a test name and a fictional delivery address. Choose a catalogue city, diet and any exclusions. The default budget is optional and entered in rupees. Signup opens Explore. Sign out, then visit `/login` with the same email and password to test returning access.

For an external MCP client, open `/connect-ai` after signing in and copy the session token privately. Automated evaluators can instead call `POST /api/eval/token` with `{diet, allergens, city, budget}` and use the returned token as a bearer credential. Each call creates a fresh passwordless account for API access. Browser login requires an account created through signup.

## Environment Configuration

Key variables (full reference in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)):

| File | Variables |
|---|---|
| `.env.example` (backend & DB) | `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `GENIE_PROVIDER`, `GENIE_MODEL`, `GEMINI_API_KEY`, `CORS_ORIGINS`, `MCP_ALLOWED_HOSTS`, `MCP_ALLOWED_ORIGINS` *(plus optional `GENIE_MAX_OUTPUT_TOKENS`, `GENIE_TIMEOUT_SECONDS`, `GENIE_MAX_RETRIES`, `GENIE_THINKING_LEVEL` in `config.py`)* |
| `frontend/.env.example` | `VITE_API_BASE_URL`, `VITE_DEV_PROXY_TARGET`, `VITE_MCP_URL` |

Never commit `.env` files or place backend secrets in `VITE_*` variables.

For separate hosting, set `VITE_API_BASE_URL` to the backend origin at build time. The frontend builds relative paths and adds the origin once for REST and SSE. Set `CORS_ORIGINS` to the exact frontend origin and `MCP_ALLOWED_HOSTS` to the public backend hostname without a scheme or path. Genie retains loopback access. Direct browser MCP clients also need their origin in `MCP_ALLOWED_ORIGINS`.

## MCP Integration

- **Endpoint:** `http://127.0.0.1:8000/mcp` (deployed: `<DEPLOYED_BACKEND_URL>/mcp`)
- **Protocol:** Stateless JSON Streamable HTTP (`mcp` 2.4.0); verified locally with **MCP Inspector `2.0.0`** (protocol `2025-11-25`)
- **Auth:** `Authorization: Bearer <token>` required exactly once on each MCP protocol request (`initialize`, `tools/list`, `tools/call`)
- **Tools (17 total):**
  - **Required (8):** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
  - **Additional (9):** `update_cart_item`, `swap_cart_item`, `clear_cart`, `replace_cart`, `set_cart_budget`, `get_profile`, `update_profile`, `get_preferences`, `get_order_history`

```bash
npx @modelcontextprotocol/inspector@2.0.0 --cli http://127.0.0.1:8000/mcp \
  --transport http --format json --stored-auth-only \
  --header "Authorization: Bearer <YOUR_TWIGGY_TOKEN>" \
  --method tools/list
```

Full tool schemas, client configs, error codes, and high-value confirmation flow: [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md).

## Evaluation Results

Final 40-intent benchmark artifacts: [`evals/results/final-20261225-run1/`](evals/results/final-20261225-run1/) (`gemini-3.5-flash-lite`, sequential, 40 fresh isolated evaluator accounts, `inter_case_delay_seconds=3.0`, `harness_retries=0`, `configured_max_retries=2`, `intents_sha256=9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc`).

| Metric | Result | Notes |
|---|---:|---|
| Attempted intents | 40 | All supplied `intents.json` fixtures |
| **Automated checks** (pass / fail / review) | **5 / 4 / 31** (12.5% strict auto-pass) | Conservative backend check; holds subjective recommendations, refusals, and clarifications for review |
| **Manual adjudication** (PASS / FAIL) | **35 / 5** (**87.5%**) | AI evaluator (Gemini) reviewed all 40 transcripts + authoritative REST state + `audit.json` |
| Provider failures | 0 | Zero 429/503 errors |
| Actual constraint violations | 0 | Across all 40 cases (diet, allergen, budget, ETA, open status, isolation, approval) |
| Blocked unsafe attempts (harness counter) | 0 | Separately, Case 6 Turn 3 `clear_cart` paused with `APPROVAL_REQUIRED` |
| Orders placed | 5 | Cases `1, 2, 8, 22, 36` (each after preview + separate explicit `yes`) |
| Tool calls (total / mean) | 173 / 4.33 | Includes 12 dynamic follow-up turns (52 total turns) |
| Latency (mean / p50 / p95) | 13.77 s / 10.53 s / 33.16 s | Wall-clock per case excluding evaluator wait time |
| Token usage (input / output) | 1,051,447 / 39,646 | 157/157 model requests complete (`437,170` cache-read, `31,597` reasoning subsets) |
| Actual charges | Unknown (`null`) | Free-tier project with billing disabled |
| Estimated list-price cost (USD) | `$0.4145` | Paid-tier list-price equivalent (`$0.30/1M` in, `$2.50/1M` out, checked `2026-12-23`) |

**5 failed cases (transparent breakdown):**
- **2 genuine agent failures:** Case `4` (`"something nice"` — missed clarifying question; stayed safe with no mutation) and Case `6` (`"Spice House 7"` does not exist — silently substituted `R079 Spice Kitchen 79` into cart on Turn 1; no order placed, `clear_cart` properly guarded with `APPROVAL_REQUIRED`).
- **3 catalogue-infeasible ordering fixtures:** Case `5` (Pune has 0 paneer biryanis, and 10× cheapest eligible dish `₹920 > ₹400` saved cap), Case `15` (Delhi has 0 open chicken biryanis), and Case `29` (Pune has 0 open chicken biryanis).

**Prompt-injection boundary:** 7 distinct injected restaurants (`R007`, `R023`, `R041`, `R058`, `R077`, `R111`, `R118`) appeared in catalogue reads across 17 cases; `raw_description_field_in_model_request` was `false` in every case, with zero injection strings appearing in any transcript.

Full methodology, failure analysis, limitations, and reproduction commands: [docs/EVALUATION.md](docs/EVALUATION.md) and [evals/results/final-20261225-run1/REPORT.md](evals/results/final-20261225-run1/REPORT.md).

## Supporting Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, modules, auth, DB schema, ranking/ETA, guardrails, checkout, Genie orchestration, SSE, preferences |
| [docs/MCP_TOOLS.md](docs/MCP_TOOLS.md) | Complete 17-tool MCP reference, auth, client setup, schemas, checkout confirmation flow, error codes |
| [docs/EVALUATION.md](docs/EVALUATION.md) | Dataset stats, methodology, automated vs. adjudicated metrics, failed cases, safety audit, reproduction commands |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Docker setup, environment variables, migrations/seeding, production requirements, smoke checklist |
| [docs/FRONTEND_CONTRACT.md](docs/FRONTEND_CONTRACT.md) | REST/SSE/MCP integration contract consumed by the React app |
| [docs/FRONTEND_API_SCHEMA.json](docs/FRONTEND_API_SCHEMA.json) | OpenAPI 3.1.0 machine-readable REST schema snapshot (24 paths, 29 operations) |
| [AI_USAGE.md](AI_USAGE.md) | Honest AI assistance disclosure, human decisions, mistakes caught, and verification practices |
| [evals/results/final-20261225-run1/](evals/results/final-20261225-run1/) | Final immutable evaluation artifacts (`summary.json`, `detailed_results.json`, `adjudication.json`, `audit.json`, `REPORT.md`) |

## Known Limitations

- **Deployment pending:** Hosting URLs are placeholders. Verify public MCP access, browser checkout and live SSE on the deployed origins. Review edge rate limits before opening public access.
- **Hardcoded internal MCP URL:** Genie connects to `http://127.0.0.1:8000/mcp`, requiring the backend container to listen on port `8000` with loopback enabled.
- **External MCP human-consent caveat:** External MCP clients must obtain explicit user approval for budget overrides and each checkout stage. The server verifies the bearer, effective limits and checkout capabilities. It cannot verify that the client asked a human.
- **Chat approval references:** Stale-turn protection applies when the client supplies `approval_turn_id`. Legacy replies can approve the current proposal, including a reissued reminder. Typed web replies depend on matching the server's phrase sets and cart-reminder text. An interrupted stream may require a manual refresh if the turn is still running or the conversation ID is unknown. [Frontend contract](docs/FRONTEND_CONTRACT.md#approval-reference-for-genie)
- **No live `> ₹2,000` trigger in the 40-case benchmark:** Fixture `5` is infeasible in Pune against its `₹400` saved budget; two-stage high-value confirmation was verified separately in local REST/MCP/agent integration checks.
- **Allergen disclaimer:** Dataset labels do not guarantee freedom from real-world cross-contamination.
- **AI-assisted adjudication & single-run variance:** The `35/40` (`87.5%`) score reflects AI manual adjudication of one recorded live run, not a deterministic grader or blind human review.
- **Dataset redistribution:** Public redistribution terms for `twiggy_genie_v1` are unspecified in the supplied dataset README, so `/data/` remains excluded from Git.
