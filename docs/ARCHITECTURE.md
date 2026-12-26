# System Architecture

Twiggy Genie is a modular food-ordering system composed of one FastAPI backend (hosting REST endpoints, Server-Sent Events streams, the Genie conversational agent, and an authenticated remote Streamable HTTP MCP server at `/mcp`), one PostgreSQL 16 database, and one React/Vite single-page frontend. External AI assistants connect independently over HTTPS to `/mcp` with the user's bearer token.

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

There are no microservices, Redis, vector databases, RAG pipelines, or background worker processes. REST and MCP are thin transport adapters over the same shared service layer (`backend/app/services/`), which owns authorization, safety validation, pricing, locking, and transactions. Genie cannot bypass MCP to mutate cart or order state.

## Backend Modules

| Path | Responsibility |
|---|---|
| `backend/app/main.py` | FastAPI app factory, lifespan (settings, DB pool, MCP session manager), CORS middleware, exact `/mcp` route, JSON error handlers, `/health`, `/ready` |
| `backend/app/config.py` | Pydantic settings validation and 32-byte minimum `JWT_SECRET` enforcement |
| `backend/app/auth.py` | Argon2id hashing (bounded to 4 concurrent operations per process), HS256 JWT issuance/verification (24h expiry), identity dependency |
| `backend/app/guardrails.py` | Diet hierarchy, canonical allergen normalization, fail-closed metadata checks, effective/active constraint merging |
| `backend/app/models.py` | SQLAlchemy 2 async ORM schema for all 13 domain tables |
| `backend/app/mcp.py` | Official Python `mcp` SDK 2.4.0 Streamable HTTP server wrapped with per-request JWT gate (`BearerMCP`) |
| `backend/app/streaming.py` | SSE frame formatting and non-buffering response headers |
| `backend/app/api/` | REST routers for auth/profile/preferences, catalogue, cart, and orders/SSE |
| `backend/app/services/` | Shared transactional services: `catalogue.py`, `cart.py`, `orders.py`, `order_lifecycle.py`, `preferences.py`, `profile.py` |
| `backend/app/agent/` | Genie turn API (`api.py`), LangGraph executor (`executor.py`), model factory (`llm.py`), entity context (`context.py`), sensitive-action proposals (`approval.py`), checkout presentation (`checkout.py`), weather lookup (`weather.py`) |
| `backend/alembic/` | Schema migration `0001` (`restaurants`, `dishes`, `users`, `user_profiles`, `user_preferences`, `carts`, `cart_items`, `order_previews`, `orders`, `order_items`, `order_status_events`, `conversations`, `messages`) |
| `backend/scripts/seed.py` | Strict, validated, transactional upsert of `restaurants.json` and `dishes.json` (JSON dir or ZIP) |

## Authentication and User Isolation

- **Account auth:** `POST /api/auth/signup` and `POST /api/auth/login` hash and verify passwords with Argon2id via `anyio.to_thread.run_sync` with `CapacityLimiter(4)`. Emails are stored and matched case-insensitively with a DB uniqueness constraint.
- **Evaluator identity:** `POST /api/eval/token` accepts `{diet, allergens, city, budget?}`, creates a fresh passwordless user, profile, preference record, and empty cart in one transaction, and returns `{"token": "<jwt>"}`.
- **Bearer JWT:** HS256 tokens carry `sub` (user UUID), `iss`, `aud`, `iat`, and `exp` (24 hours). Protected REST routes use FastAPI’s `HTTPBearer` dependency. The MCP gate explicitly rejects duplicate Authorization headers and requires exactly one bearer credential for each protocol request, including initialization and tool listing. Both paths verify the JWT and load the subject from PostgreSQL. Caller identity is never read from request bodies or tool arguments.
- **Relaxation guard:** Manually relaxing saved diet, removing excluded allergens, or raising/clearing a saved default budget via `PATCH /api/profile` requires `current_password` verification (`403 PROFILE_RELAXATION_REQUIRES_PASSWORD`). The MCP `update_profile` tool omits password fields and cannot relax saved safety constraints.
- **Database isolation:** Composite ownership foreign keys (`fk_preview_owned_cart`, `fk_order_owned_preview`) and `user_id` scoping on carts, orders, previews, preferences, and conversations prevent cross-user access even at the schema level.
- **Frontend token handling:** The React app keeps the JWT in `sessionStorage` (`twiggy_session_token`) and sends it in the `Authorization` header on REST and SSE calls.

## Database and Money Representation

PostgreSQL 16 stores 13 domain tables managed by Alembic revision `0001`.

- **Catalogue:** `restaurants` (120 rows, IDs `R001`–`R120`) and `dishes` (3,000 rows, IDs `D0001`–`D3000`, 25 per restaurant) preserve original dataset IDs. Restaurant `description` is stored verbatim for internal keyword matching only and is excluded from all REST/MCP/LLM responses.
- **Monetary units:** All internal database columns (`price_paise`, `default_budget_paise`, `total_paise`, `unit_price_paise`) and arithmetic use integer paise (₹1 = 100 paise) stored in `BIGINT`. Request inputs for prices/budgets accept INR (`Decimal`, up to 2 decimal places) and convert exactly via integer ratio math; responses include authoritative `*_paise` fields (plus convenience INR floats where defined by the schema).
- **Optimistic concurrency:** `user_profiles`, `carts`, and `conversations` carry monotonic integer `version` columns. Cart and profile mutations acquire row locks in a consistent order (`user_profiles` → `carts` → `dishes`/`restaurants` → `order_previews`) to avoid deadlocks and lost updates.
- **Immutability:** `orders` and `order_items` persist item names, unit prices, dietary flags, allergens, spice levels, and delivery snapshots at checkout time so later catalogue or profile edits cannot alter historical records.

## Catalogue Search, Ranking, and ETA

`backend/app/services/catalogue.py` loads open restaurants in the requested city (defaulting to the profile city), filters dishes deterministically against effective safety constraints before ranking, and returns bounded restaurant previews (up to 3 dishes per restaurant, paginated) or paginated full menus.

- **Eligibility first:** Dishes from closed restaurants (`is_open = false`) or violating effective diet, allergen exclusions, price cap, `spice_min`, or `max_eta` are excluded before scoring.
- **Ranking formula:** Exact dish-name matches rank first (`exact = True`), then ties are broken by descending score and ascending dish ID:
  - `0.40 × relevance` (`1.0` exact dish, `0.90` dish substring, `0.75` all query terms in dish name, `0.85` exact restaurant/cuisine, `0.60` restaurant/cuisine substring, `0.35` all whole query keywords present in internal restaurant description)
  - `0.20 × (restaurant.rating + dish.rating) / 10`
  - `0.15 / (1 + eta_minutes / 30)`
  - `0.15 / (1 + dish.price_paise / 30000)`
  - `0.10 × preference_score` (saved cuisine/spice preferences and enabled learned preferences)
- **ETA model:**
  $$\text{ETA (min)} = \left\lceil \text{prep\_minutes} + \frac{1.3 \times d_{\text{km}}}{20} \times 60 + 2 \right\rceil$$
  where `d_km` is Haversine great-circle distance from the restaurant to the user's saved coordinates (`eta_basis = "profile_coordinates"`) when present in the same city, or to the mean coordinates of all seeded restaurants in that city (`eta_basis = "city_centroid"`). Multi-item carts use `max(prep_minutes)` across cart lines (parallel kitchen preparation). Cross-city browsing uses the browsed city's centroid without changing the saved delivery profile.

## Shared Cart and Guardrails

Manual REST routes, Genie chat, and external MCP clients all read and mutate the single per-user database cart (`backend/app/services/cart.py`).

- **Diet hierarchy:** `jain` (rank 0: `veg` + `jain_friendly = true`) ⊂ `veg` (rank 1: `veg` only) ⊂ `eggetarian` (rank 2: `veg` or `egg`) ⊂ `nonveg` (rank 3: all). Combining profile and request diets always picks the stricter rank.
- **Allergens:** Canonical labels are `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, and `tree_nut`. Known synonyms (e.g., `milk`, `groundnuts`, `prawns`, `soya`, `almonds`, `cashews`) normalize to canonical labels. Unknown labels fail closed (`ALLERGEN_VIOLATION` on dish data; `422` on user input).
- **Budgets and caps:**
  - `default_budget_paise` (profile) applies automatically unless temporarily replaced by an explicit numeric `budget_override`.
  - Genie presents the exact override as a proposal and waits for separate approval. REST and external MCP accept the authenticated client’s explicit numeric override as authorization. The external assistant must first obtain the user’s agreement to that amount. A cart override leaves the saved default intact and cannot relax a separate hard cap.
  - `budget_override` is bound to `budget_override_profile_version`. If the user later edits their profile, a stale override can still tighten spend but can never raise the new profile default.
  - Hard request `budget` (aggregate cap), `max_price` (per-unit cap), `max_eta`, and `spice_min` persist restrictively in `carts.active_constraints` (JSONB) across ordinary edits until the cart is cleared, emptied, or checked out. The dedicated budget operation can revise or remove the aggregate cap.
  - `PATCH /api/cart/budget` (and MCP `set_cart_budget`) can set, revise, or clear (`null`) the temporary aggregate cap—including on an empty cart—while preserving items and non-budget safety rules. Lowering a cap below the current total marks `is_valid = false` with `BUDGET_EXCEEDED` violations and blocks expansion or checkout until resolved.
- **Single-restaurant invariant:** Ordinary `add_to_cart` and `swap_cart_item` reject dishes from a different restaurant (`409 CART_RESTAURANT_CONFLICT`). Switching restaurants requires an explicit version-checked `POST /api/cart/replace` (`replace_cart`).
- **Invalidation without silent data loss:** When a profile edit or lowered budget invalidates existing items, items stay in the cart and `violations` are reported; corrective decreases/removals, valid swaps/replacements, and clears remain permitted. Any real cart or profile mutation increments `carts.version` and invalidates outstanding `order_previews`. No-op or failed edits preserve existing previews.
- **Prompt-injection boundary:** Raw restaurant descriptions are never returned in REST responses, MCP tool outputs, or model prompts. Catalogue data can never trigger profile/address changes or checkout.

## Checkout Confirmation Flow

Order placement uses server-owned single-use UUID capabilities stored in `order_previews` (`backend/app/services/orders.py`):

```mermaid
sequenceDiagram
    participant U as User / Client
    participant S as Orders Service
    participant DB as PostgreSQL
    U->>S: preview_order (expected_version)
    S->>DB: Lock profile/cart/catalogue, validate, supersede old previews
    DB-->>S: Stage-1 confirmation_id (5-min TTL, SHA-256 digest)
    alt Total ≤ ₹2,000 (200,000 paise)
        U->>S: Explicit confirm → place_order(stage1_id)
        S->>DB: Recheck locks/digest/expiry/stage, insert Order + Items + PLACED, consume preview, reset cart
        DB-->>U: OrderResponse (PLACED)
    else Total > ₹2,000 (high-value)
        U->>S: First confirm → REST /preview/approve or MCP place_order(stage1_id)
        S->>DB: Invalidate stage-1 ID, rotate fresh stage-2 ID (same snapshot & expiry)
        DB-->>U: Stage-2 PreviewResponse (requires_additional_approval=true)
        U->>S: Separate final confirm → place_order(stage2_id)
        S->>DB: Recheck stage 2 + invariants, commit Order + clear cart
        DB-->>U: OrderResponse (PLACED)
    end
```

- Every preview binds `confirmation_id` to `user_id`, `cart_id`, `cart_version`, `profile_version`, `total_paise`, `expires_at` (5 minutes), `approval_stage`, and a SHA-256 canonical JSON `digest`.
- `orders.confirmation_id` is `UNIQUE`, guaranteeing at most one order per capability even under concurrent retries.
- High-value threshold is strictly `> 200_000` paise (`> ₹2,000`). On REST, calling `POST /api/orders` with a stage-1 high-value ID returns `409 ADDITIONAL_APPROVAL_REQUIRED`; callers advance via `POST /api/orders/preview/approve`. On MCP, `place_order` accepts stage 1 and rotates it to a stage-2 `PreviewResponse` without creating an order, requiring a second call with the new ID.
- In Genie chat, confirmation UUIDs never enter the LLM prompt or client `CheckoutPreview` payload. The server holds `pending_checkout` inside `conversations.state`, consumes it durably before executing the next claimed user turn, and only invokes `place_order` on a standalone explicit approval reply. Web approvals and declines include the issuing assistant’s `turn_id` as `approval_turn_id`. Under the conversation lock, a missing proposal or mismatched reference returns `409 STALE_APPROVAL` before consumption. Stage two has its own issuing turn. The UI reloads state and waits for a new decision. Legacy plain-text callers can omit the reference and act on the current proposal.
- An intervening message can reissue a valid checkout or sensitive cart proposal with a new assistant turn ID and unchanged expiry. A reference to the earlier reply is stale. The web client derives typed-reply references from mirrored phrase sets and proposal signals, including a literal reminder prefix for cart actions. [Approval and recovery contract](FRONTEND_CONTRACT.md#approval-reference-for-genie)

## MCP Integration

`backend/app/mcp.py` mounts an authenticated stateless JSON Streamable HTTP server (`mcp` 2.4.0) at the exact path `/mcp` (no trailing-slash redirect). The FastAPI lifespan enters `mcp_server.session_manager.run()`. Every HTTP request passes through `BearerMCP`, which enforces a single valid JWT header and attaches only the verified `user_id` UUID to `request.state.twiggy_mcp_subject`.

- **17 typed tools:** 8 required (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) and 9 additional (`update_cart_item`, `swap_cart_item`, `clear_cart`, `replace_cart`, `set_cart_budget`, `get_profile`, `update_profile`, `get_preferences`, `get_order_history`).
- All tools define JSON `inputSchema`, `outputSchema`, and MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), and return both `TextContent` and `structuredContent`.
- Genie connects to `http://127.0.0.1:8000/mcp` using the official MCP `streamable_http_client` and `httpx2` with a fresh session per turn, `follow_redirects=False`, `trust_env=False`, a 10-second timeout, and the caller's bearer header. See [MCP_TOOLS.md](MCP_TOOLS.md) for full tool contracts.

MCP transport validation allows the local loopback and proxy hosts plus configured `MCP_ALLOWED_HOSTS`. Direct browser clients must also use a trusted origin. See the [deployment guide](DEPLOYMENT.md#mcp-hostname-and-origin-validation).

## Genie Agent Orchestration

Each executed turn initializes its own authenticated MCP session and calls the public `session.list_tools()` once. The SDK uses that listing to validate tool outputs in the same session. Genie requires the 13 model tools and `place_order` before proceeding. The listing and user credentials stay within the turn.

`GenieResources` belongs to the FastAPI application lifespan. The first turn that needs inference creates the Gemini client. Genie converts the current tool definitions and compares them with the schemas used for the last successful binding. A lock protects client creation and rebinding. Matching schemas reuse the binding. A change produces a new binding while in-flight turns retain their own references. A failed rebind leaves the previous binding intact and fails the requesting turn.

Approval-only paths can finish without using Gemini. The final synthesis at the tool limit uses the unbound model. Shutdown waits for outstanding streaming turns and closes the Gemini client. Local verification passed 56 deterministic checks, including concurrent initialization and schema rebinding, along with HTTP MCP and PostgreSQL integration checks. [Verification results](EVALUATION.md#local-verification)

Genie runs inside FastAPI (`backend/app/agent/`) as a single-agent `LangGraph` `MessagesState` loop (`model ↔ tools`) powered by `ChatGoogleGenerativeAI` (default `gemini-3.5-flash-lite`, configurable via `GENIE_PROVIDER` and `GENIE_MODEL`).

- **Tool surface split:**
  - **13 model-selectable tools:** `search_restaurants`, `get_menu`, `view_cart`, `get_profile`, `get_preferences`, `get_order_history`, `track_order`, `add_to_cart`, `update_cart_item`, `swap_cart_item`, `clear_cart`, `replace_cart`, `preview_order`.
  - **1 server-owned tool:** `place_order` is never bound to the model; only server-side approval handling calls it after a separate user confirmation turn.
  - **3 manual / external-MCP-only tools:** `set_cart_budget`, `update_profile`, and `cancel_order` are excluded from Genie chat.
- **Durable turn lifecycle:** `POST /api/chat` requires a client-generated UUID `turn_id` and rejects duplicates (`409 TURN_ALREADY_SUBMITTED`) or concurrent turns on the same conversation (`409 TURN_IN_PROGRESS`; stale claims expire after 90 seconds without replay). The turn claim and user message commit to PostgreSQL *before* any external call. No DB lock is held during MCP or LLM calls.
- **Context and memory:** Each turn loads up to 24 recent `user`/`assistant` messages in role order plus a bounded factual snapshot (`context`: up to 30 dish details, 20 restaurants, 15 order IDs/summaries, and last cart summary), current IST time period, authenticated profile, live cart, and optional Open-Meteo current weather. Assistant messages persist tool names, outcomes, error codes and durations. Metrics include catalogue arguments, effective constraints, returned restaurant and dish details, and model usage. Structured previews and orders are saved with the reply. The transcript omits intermediate model reasoning and raw restaurant descriptions.
- **Bounds and deduplication:** Each turn has a 60-second wall-clock deadline, up to 8 model-selected tool rounds, a 20-second per-model-request timeout (`GENIE_TIMEOUT_SECONDS`), `GENIE_MAX_RETRIES` (default `2`, SDK-level model retries), and a 10-second per-MCP-call timeout. Argument fingerprints prevent duplicate calls within a turn (identical successful reads are cached), and a second `add_to_cart` for the same dish in one turn is blocked. Tool mutations are validated against observed catalogue entries, server-injected `expected_version`, and `validate_override` before dispatch.
- **Sensitive-action confirmations:** `clear_cart`, `replace_cart`, and any `constraints.budget_override` request create a single-use, 5-minute server-owned `pending_cart_action` proposal bound to `cart_id`, `cart_version`, and `profile_version`, requiring an explicit `yes` (or Hindi/Hinglish equivalent) in a separate turn.
- **Receipts and approvals:** Successful cart mutations generate deterministic server-rendered receipts from before/after quantities and authoritative totals. Approval/decline recognition (`checkout.py`) accepts standalone English and Hindi/Hinglish confirmations/declines (e.g., `yes`, `confirm`, `proceed`, `haan`, `haan kar do`, `हाँ`, `no`, `cancel`, `nahi`, `नहीं`). A `preview_order` or failed requested edit ends the turn cleanly.
- **Multilingual, voice, and weather:** The system prompt instructs Genie to reply in the language/script of the latest user message (enabling Hinglish). The frontend adds browser-native Web Speech dictation (`en-IN` / `hi-IN`) appending to the editable composer (requiring manual Send) and `speechSynthesis` reply playback. `weather.py` queries [Open-Meteo](https://open-meteo.com/) using rounded city-centroid coordinates (3-second timeout, staleness rejection > 1 hour, graceful fallback to time-only context).

## Streaming and Order Lifecycle

- **Simulated lifecycle:** `backend/app/services/order_lifecycle.py` derives order status purely from elapsed time since `placed_at` with no background worker: `0s PLACED`, `10s ACCEPTED`, `20s PREPARING`, `60s OUT_FOR_DELIVERY`, `120s DELIVERED`. Reads lock the order and persist due events idempotently at their scheduled timestamps. `POST /api/orders/{order_id}/cancel` is allowed while status is before `OUT_FOR_DELIVERY` (`< 60s`), is idempotent on `CANCELLED`, and rejects later cancellations with `409 CANCELLATION_NOT_ALLOWED`.
- **Chat SSE (`POST /api/chat` with `Accept: text/event-stream`):** Pre-stream errors return standard HTTP JSON (`401`/`404`/`409`/`422`). Once claimed, a background task finishes the turn even if the client disconnects (no mutation replay). Streamed events: `turn_started`, `tool_start`, `tool_result`, `cart_updated`, `preview`, `order_updated`, `text_delta` (80-character chunks of validated, persisted final text), `done`, and `error`, plus `: keep-alive` comments every 10 seconds.
- **Order tracking SSE (`GET /api/orders/{order_id}/events`):** Verifies ownership first, emits an immediate `order_updated` snapshot, polls every 2 seconds using short-lived DB sessions, emits `done` and closes on `DELIVERED` or `CANCELLED`, and times out after 180 seconds with a retryable `TRACKING_TIMEOUT` error event.
- **Frontend sync:** The React app polls `GET /api/cart` every 4 seconds (plus window-focus refresh) with monotonic version comparison (`newerCart`) so manual actions, Genie SSE `cart_updated` events, and external MCP edits stay synchronized.

## Preference Learning

`backend/app/services/preferences.py` maintains an advisory per-user JSONB summary in `user_preferences`, derived solely from the authenticated caller's `DELIVERED` orders placed after `reset_at`:

- **Refresh trigger:** `GET /api/preferences` (and catalogue reads via `search_restaurants`/`get_menu`, plus MCP `get_preferences`) locks the preference row, advances due non-terminal orders via the shared lifecycle service, and recomputes the summary only when the eligible delivered-order count changes.
- **Weighting:** Each order carries recency weight $0.5^{\Delta t / 30\text{ days}}$ anchored to the newest eligible order. Top-5 lists for `favorite_cuisines`, `favorite_restaurants`, `favorite_dishes`, and `usual_order_periods` (`late_night`, `morning`, `lunch`, `evening`, `dinner` in `Asia/Kolkata`) are normalized to `0–1` against the top entry. `preferred_spice` is quantity-weighted; `average_order_total_paise` is recency-weighted integer paise per order.
- **Controls and safety:** `PATCH /api/preferences` (`{"learning_enabled": bool}`) toggles learning; disabling clears stored memory and re-enabling starts fresh from that cutoff so disabled-period orders are never learned retroactively. `POST /api/preferences/reset` clears learned memory and advances `reset_at` while preserving the toggle and order history. Learned preferences only influence the soft 10% ranking term and advisory context—they never relax diet, allergen, or budget rules.

## Frontend Application

The `frontend/` package is a React 19 + TypeScript + Vite 6 + Tailwind CSS 4 SPA using React Router 7 and TanStack Query 5. Routes cover `/signup`, `/login`, `/explore`, `/restaurants/:restaurantId`, `/genie`, `/cart`, `/checkout`, `/orders`, `/orders/:orderId`, `/profile`, and `/connect-ai`. `GenieContext` keeps active chat state in memory across route changes. It stores the active conversation ID and unsent draft per user in `sessionStorage`, saves conversation list metadata in `localStorage` and reloads messages from the backend. The API client constructs relative paths and prefixes the configured backend origin once, including for catalogue queries, cart deletion and order history. The server owns pricing, safety validation and checkout transitions.
