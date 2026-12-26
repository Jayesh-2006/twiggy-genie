# Twiggy Genie

**Order food in conversation, edit the same cart in the browser, and confirm the exact meal before checkout.**

Twiggy Genie is an MCP-native food ordering app built for **India AI Open · Round 2 · AI Engineer (Build)**. Genie and external AI assistants use the same authenticated [Model Context Protocol (MCP) tools](docs/MCP_TOOLS.md). Start in chat, adjust quantities manually and finish checkout from either interface.

> “Order something spicy under ₹300 that arrives in 30 minutes. No peanuts. I’m vegetarian.”

**[Try the live app](https://twiggy-genie-rho-flame.vercel.app)** · [Backend API](https://twiggy-genie-api-qwcv.onrender.com/docs) · [MCP endpoint](https://twiggy-genie-api-qwcv.onrender.com/mcp) · [Architecture](docs/ARCHITECTURE.md) · [Evaluation report](evals/results/optimized-20261226T161624Z/REPORT.md) · [Local setup](#run-locally)

| Catalogue | Genie benchmark | Deployed MCP |
|---|---|---|
| 3,000 dishes · 120 restaurants · 6 cities | **35/40 intents passed** with AI-assisted adjudication | **24/24 live MCP smoke checks passed.** |

Orders and delivery are simulated. Free-tier cold starts can delay the first request.

## Browser test access

1. [Create an account](https://twiggy-genie-rho-flame.vercel.app/signup) with a test email, password and fictional delivery address. Choose Bengaluru, vegetarian food and a peanut exclusion to try the example above.
2. Open [Genie](https://twiggy-genie-rho-flame.vercel.app/genie). Ask for a meal, select a dish and try “Make it two” or ask for a swap from the same restaurant. The cart also supports manual edits.
3. Ask to preview the order. Check the items, total and delivery details, then confirm in a separate reply. Follow the order in **Orders** or cancel before it goes out for delivery.

| Capability | What you can do |
|---|---|
| Search and conversation | Filter by cuisine, diet, price, rating, spice and ETA. Genie can ask for clarification and carry dish selections across turns. |
| Personalization | Set cuisine and spice preferences. Let delivered orders influence ranking, reset learned preferences or turn learning off. |
| Streaming | Follow tool calls as they run and see their outcomes. Server-sent events also push order status updates to the browser. |
| Hinglish and voice | Chat in Hinglish, including approvals such as “haan kar do”. Supported browsers offer English and Hindi dictation into an editable draft and spoken replies. |
| Time and weather | Genie uses the time of day in India and optional [Open-Meteo](https://open-meteo.com/) conditions for the delivery city. It falls back to time alone when weather is unavailable. |

## Evaluation

The [26 December 2026 benchmark](evals/results/optimized-20261226T161624Z/) ran all 40 supplied intents against the local stack with Gemini 3.5 Flash-Lite, a fresh account per case and 10 interactive follow-ups. OpenAI Codex reviewed all 40 transcripts, REST state, catalogue reads and the audit against the original intent criteria.

| Measure | Benchmark result |
|---|---:|
| Automated checks · pass / fail / review | 5 / 4 / 31 |
| AI-assisted adjudication · pass / fail | **35 / 5 (87.5% success)** |
| Recorded authoritative constraint violations | **0** |
| Provider failures | 0 |
| Tool calls · total / mean per intent | 174 / 4.35 |
| Latency per intent · mean / p50 / p95 | 13.26 s / 9.87 s / 31.29 s |
| Model requests with token usage | 160 / 160 |
| Input / output tokens | 1,085,174 / 36,580 |
| Estimated model cost for the full run | US$0.4170 |

Latency excludes evaluator wait time. Cost uses recorded token usage and list prices. Actual charges are unknown. Zero recorded violations describes this run only. The benchmark did not reach a high-value checkout.

Four requests were infeasible in the catalogue. Spice House 7 was absent, Pune had no matching paneer biryani, and neither Delhi nor Pune had an available chicken biryani. Genie also missed a clarifying question for “something nice.”

All **56 deterministic checks passed**, along with local concurrency and integration verification. [Verification details](docs/EVALUATION.md#local-verification)

**24/24 live MCP smoke checks passed.** The official Python SDK initialized two external sessions, discovered all 17 tools and exercised all eight mandatory tools. The test placed, tracked and cancelled an order. A second account saw an empty cart and history and could neither use the first account’s confirmation nor track its order. The backend rejected an invalid confirmation and anonymous access. Health, readiness and Vercel CORS preflight checks passed. [Smoke test details](docs/DEPLOYMENT.md#deployed-mcp-smoke-test)

[Methodology and reproduction](docs/EVALUATION.md) · [Case transcripts](evals/results/optimized-20261226T161624Z/REPORT.md) · [Metrics](evals/results/optimized-20261226T161624Z/summary.json) · [Raw results](evals/results/optimized-20261226T161624Z/detailed_results.json) · [Adjudication](evals/results/optimized-20261226T161624Z/adjudication.json) · [Audit](evals/results/optimized-20261226T161624Z/audit.json)

## Architecture

```mermaid
flowchart LR
    Web["Web app · Vercel"] -->|Chat and SSE| Genie["Genie · LangGraph"]
    Web -->|Manual REST and tracking| Commerce["Commerce · FastAPI"]
    Genie <-->|Tool selection and replies| Gemini["Gemini"]
    Genie -->|Loopback HTTP with user bearer| MCP["Authenticated MCP · 17 tools"]
    Client["External MCP client"] -->|Streamable HTTP with user bearer| MCP
    MCP --> Commerce
    Commerce --> DB[("Neon PostgreSQL")]
    Genie -->|Conversation state| DB
```

Render hosts one FastAPI application containing Genie, the MCP server and the shared commerce services. Genie opens an authenticated MCP session and discovers tools through the public API on each turn. The application shares one Gemini client and reuses its binding while the model-facing schemas match. A lock protects initialization and rebinding. Shutdown awaits outstanding streaming turns before closing the client. Manual REST requests use the same services directly, so each account has one cart across all three interfaces.

| Layer | Stack |
|---|---|
| Web | React, TypeScript, Vite, Tailwind CSS, TanStack Query |
| Backend | Python 3.12, FastAPI, SQLAlchemy, asyncpg, Alembic |
| Agent and tools | LangGraph, Gemini 3.5 Flash-Lite by default, Python MCP SDK 2.4.0, httpx2 |
| Infrastructure | Vercel, Render, Neon PostgreSQL · Docker Compose for local development |

## Connect an MCP client

Use the exact endpoint `https://twiggy-genie-api-qwcv.onrender.com/mcp` with **Streamable HTTP**. The server is stateless and returns JSON. Send one `Authorization: Bearer <token>` header on every request, including initialization and discovery.

For your own cart, sign in and open [Connect AI](https://twiggy-genie-rho-flame.vercel.app/connect-ai). For an isolated evaluator account, use this Bash example with `curl` and `jq`. Each request creates a fresh account with an empty cart. The optional budget is in rupees.

```bash
TOKEN=$(curl -fsS -X POST https://twiggy-genie-api-qwcv.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":400}' |
  jq -er '.token')
```

The response has the form `{"token":"<JWT>"}`. Replace `<TOKEN>` in the example with the value held in `TOKEN`. Adapt the transport key to your client’s configuration format. Tokens expire after 24 hours. Keep credentials out of URLs, logs and source control.

```json
{
  "mcpServers": {
    "twiggy": {
      "transport": "streamable-http",
      "url": "https://twiggy-genie-api-qwcv.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN>"
      }
    }
  }
}
```

Initialize the client and call `tools/list`. Use the returned restaurant and dish IDs and the latest cart version for dependent edits.

| Mandatory tool | Typical arguments and purpose |
|---|---|
| `search_restaurants` | Filter by `city`, `cuisine`, `query`, `max_eta` or other constraints. |
| `get_menu` | Read eligible dishes for a `restaurant_id`. |
| `add_to_cart` | Add a `dish_id` with `quantity` and the current `expected_version`. |
| `view_cart` | Read items, limits, total and version with `{}`. |
| `preview_order` | Review the current cart with `expected_version` and obtain a confirmation ID. |
| `place_order` | Submit `confirmation_id` only after explicit approval. |
| `track_order` | Read status and timeline by `order_id`. |
| `cancel_order` | Cancel by `order_id` before dispatch, within 60 seconds of placement. |

Nine additional tools cover quantity changes, swaps, clearing and replacing carts, meal budgets, profiles, preferences and order history. See the [complete tool reference](docs/MCP_TOOLS.md) for schemas, errors and client examples.

## Safety and checkout

- **Identity and eligibility.** The server derives identity from the verified JWT and scopes reads and writes to that account. Commerce code enforces diet, allergen exclusions, budgets, restaurant availability and a single restaurant per cart. Prices and totals use integer paise. Dataset allergen labels cannot establish real-world cross-contamination risk.
- **Budget changes.** A saved default applies unless explicitly overridden. Genie asks for separate approval of the exact override. An external client must obtain that agreement before sending `budget_override`. A separate hard cart cap still applies.
- **Catalogue data.** Restaurant descriptions stay inside the backend for keyword matching. Raw descriptions are excluded from tool responses and model prompts, keeping embedded instructions out of the conversation.
- **Confirmation.** A preview issues a single-use ID valid for five minutes, bound to the user, cart and profile versions, total and snapshot. Changes invalidate the preview. Genie reserves placement for server-side approval handling outside the model’s tool set.
- **High-value orders.** Above ₹2,000, the first MCP confirmation returns a second preview with a new ID. Show the warning and obtain a separate final approval before using it. The server can verify the ID and stage. External clients are responsible for obtaining human consent.
- **Atomic checkout.** The backend revalidates the preview, records the order and items, consumes the confirmation and resets the cart in one transaction. After an uncertain response, check order history before taking further action.

## India AI Open feature coverage

| Requirement | Status | Coverage |
|---|---|---|
| Mandatory · accounts and commerce | Implemented | Signup, login, profiles, isolated carts, search, menus and simulated orders |
| Mandatory · authenticated MCP | Implemented | Eight required tools, fresh evaluator tokens and external SDK verification |
| Mandatory · Genie and guardrails | Implemented | Multi-turn edits, clarification, explicit approval and backend constraints. [Known conversational failures](docs/EVALUATION.md#failed-cases-5) |
| Mandatory · intent evaluation | Completed | All 40 supplied intents exercised against a minimum of 25 |
| Good-to-have | Implemented | Streaming tool traces, learned preferences and pushed order tracking |
| Bonus | Implemented | Hinglish, browser voice input and output, time and weather context |
| Bonus · group ordering with a share link | **Unimplemented** | Individual carts only |

## Run locally

Use Docker Compose v2 and Python 3.12 for the commands below. Run them from the repository root.

**1. Download the official dataset.** Download the [official twiggy_genie_v1 ZIP](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) from India AI Open Round 2. Extract it so `data/twiggy_genie_v1/` contains `restaurants.json`, `dishes.json` and `intents.json` directly. The dataset is excluded from Git. Compare the files with the [recorded SHA-256 hashes](docs/EVALUATION.md#dataset-summary).

**2. Configure the environment.** Copy [the template](.env.example) to `.env` using `cp .env.example .env` or PowerShell’s `Copy-Item .env.example .env`. Set `POSTGRES_PASSWORD` and the matching password in `DATABASE_URL`. Generate a fresh `JWT_SECRET` with the command below. Set `GEMINI_API_KEY` for Genie chat. Manual ordering and MCP work without a model key.

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

**3. Start, migrate and seed.** Compose builds the frontend and backend and starts PostgreSQL. Apply migrations and seed the catalogue before signing up.

```bash
docker compose up -d --build --wait
docker compose exec -T backend alembic upgrade head
docker compose cp data/twiggy_genie_v1 backend:/tmp/twiggy_genie_v1
docker compose exec -T backend python -m scripts.seed /tmp/twiggy_genie_v1
```

Open [the local app](http://127.0.0.1:8080) or [API docs](http://127.0.0.1:8000/docs). For local MCP, use `http://127.0.0.1:8000/mcp` and request an evaluator token from the same backend origin. Stop with `docker compose down` to keep the database volume.

**4. Verify and evaluate.** The first command validates fixtures offline. The second checks evaluator isolation against the local backend. Both run without Gemini quota.

```bash
python -m evals.run_evals --intents data/twiggy_genie_v1/intents.json
python -m evals.run_evals --smoke --case-id 1 --case-id 1 --case-id 5
```

A new live benchmark consumes Gemini quota. Keep stdin open for interactive follow-ups and inspect each preview before approving. The runner creates a fresh timestamped results directory.

```bash
python -m evals.run_evals --run --delay-seconds 3
```

The [evaluation guide](docs/EVALUATION.md#reproduction-commands) covers offline verification of the saved run, pricing, auditing and separate adjudication of new results.

## Documentation and AI usage

[System design](docs/ARCHITECTURE.md) · [MCP tools](docs/MCP_TOOLS.md) · [Deployment and environment](docs/DEPLOYMENT.md) · [REST and streaming contract](docs/FRONTEND_CONTRACT.md) · [OpenAPI snapshot](docs/FRONTEND_API_SCHEMA.json)

This solo project used AI assistance for design, implementation, verification, documentation and evaluation. The [AI usage disclosure](AI_USAGE.md) records the tools, human decisions and corrections.
