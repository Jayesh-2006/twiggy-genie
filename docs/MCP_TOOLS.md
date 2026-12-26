# MCP Server and Tools Reference

Twiggy Genie exposes an authenticated remote **Streamable HTTP** Model Context Protocol (MCP) server built with the official Python `mcp` SDK (`2.4.0`) at the exact endpoint `/mcp`.

All 17 tools call the same shared commerce services used by the REST API and enforce the exact same identity, dietary, allergen, budget, single-restaurant, optimistic-locking, and checkout-confirmation guardrails.

- **Required competition tools:** 8 (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`)
- **Additional implemented tools:** 9 (`update_cart_item`, `swap_cart_item`, `clear_cart`, `replace_cart`, `set_cart_budget`, `get_profile`, `update_profile`, `get_preferences`, `get_order_history`)
- **Total exposed on `/mcp`:** 17 typed tools
- **Transport mode:** Stateless JSON Streamable HTTP (`stateless_http=True`, `json_response=True`) at exact path `/mcp` (no trailing-slash redirect)
- **Methods handled:** `POST`, `GET`, `DELETE`

## Authentication

Every HTTP request to `/mcp`—including `initialize`, `tools/list`, and `tools/call`—passes through the `BearerMCP` ASGI gate (`backend/app/mcp.py`).

- Supply exactly one header: `Authorization: Bearer <JWT>`.
- Obtain a token via:
  - `POST /api/auth/signup` or `POST /api/auth/login` (returns `{token, profile}`, 24h HS256 JWT), or
  - `POST /api/eval/token` with `{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 400}` (returns `{"token": "..."}`, fresh isolated user with empty cart; `budget` is optional INR).
- Identity is always derived from the verified JWT subject (`sub`) loaded against PostgreSQL. No tool accepts a `user_id` parameter.
- Missing, duplicate, malformed, expired, wrong-issuer/audience, or unknown-subject tokens receive HTTP `401` (`INVALID_BEARER`). Database unavailability during auth returns HTTP `503` (`SERVICE_UNAVAILABLE`).
- OAuth discovery is not enabled; clients must support sending a custom `Authorization: Bearer` header.
- Keep tokens private—do not put them in URLs, screenshots, or committed files.

For hosted access, the operator must add the public backend hostname to `MCP_ALLOWED_HOSTS`. Direct browser clients require an allowed origin. A valid bearer with an unrecognized host receives HTTP 421. An untrusted Origin receives HTTP 403. See [deployment configuration](DEPLOYMENT.md#mcp-hostname-and-origin-validation).

## Client Connection Instructions

- **Local endpoint:** `http://127.0.0.1:8000/mcp`
- **Deployed endpoint:** `https://twiggy-genie-api-qwcv.onrender.com/mcp` · [External SDK smoke test](DEPLOYMENT.md#deployed-mcp-smoke-test)

### MCP Inspector 2.0.0 CLI (verified locally)

```bash
npx @modelcontextprotocol/inspector@2.0.0 --cli http://127.0.0.1:8000/mcp \
  --transport http \
  --format json \
  --stored-auth-only \
  --header "Authorization: Bearer <YOUR_TWIGGY_TOKEN>" \
  --method tools/list
```

MCP Inspector `2.0.0` (protocol `2025-11-25`) was verified locally against `/mcp` for session initialization, tool listing, and authenticated tool calls. The Python SDK was verified against the deployed endpoint. Adapt the example to your client's configuration format. It must support stateless JSON Streamable HTTP and a custom `Authorization: Bearer` header.

### Generic Streamable HTTP Client Config

```json
{
  "mcpServers": {
    "twiggy": {
      "transport": "streamable-http",
      "url": "http://127.0.0.1:8000/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TWIGGY_TOKEN>"
      }
    }
  }
}
```

### Internal Genie Agent Connection

The built-in Genie agent connects to the local server at `http://127.0.0.1:8000/mcp` using the official MCP client (`streamable_http_client`) over `httpx2` with the caller's bearer header, a fresh client/session per turn, `follow_redirects=False`, `trust_env=False`, and a 10-second timeout.

## Tool Availability Matrix

| Scope | Tools |
|---|---|
| External MCP (`/mcp`, all 17) | All 8 required + all 9 additional tools |
| Genie LLM-selectable (13) | `search_restaurants`, `get_menu`, `view_cart`, `get_profile`, `get_preferences`, `get_order_history`, `track_order`, `add_to_cart`, `update_cart_item`, `swap_cart_item`, `clear_cart`, `replace_cart`, `preview_order` |
| Genie server-owned (1) | `place_order` (called only by server approval logic after a separate user confirmation turn) |
| Manual REST / External MCP only (3) | `set_cart_budget`, `update_profile`, `cancel_order` |

## Shared Conventions and Units

- **Response envelope:** Each call returns both `content` (JSON string inside `TextContent`) and `structuredContent` (typed JSON object). Errors set `isError: true` with `{code, message, details?}`.
- **Monetary units:**
  - Request filter/constraint inputs (`max_price`, `budget`, `budget_override`) are in **INR** (`Decimal`/number, `>= 0`, at most 2 decimal places).
  - Authoritative response totals and budgets (`price_paise`, `unit_price_paise`, `line_total_paise`, `total_paise`, `default_budget_paise`, `budget_paise`, `max_price_paise`, `average_order_total_paise`) are **integer paise** (`₹1 = 100 paise`). Convenience INR floats (`price`, `total`, `budget`) are derived from paise.
- **Dataset IDs:** Original IDs are preserved (`R001`–`R120`, `D0001`–`D3000`). Raw restaurant `description` text is never returned in tool responses.
- **Diet values:** `jain`, `veg`, `eggetarian`, `nonveg` (lowercase).
- **Canonical allergen labels:** `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`. Known aliases (`milk`, `eggs`, `wheat`, `peanuts`, `groundnut(s)`, `shrimp`, `prawn(s)`, `crab`, `soya`, `soybean(s)`, `almond(s)`, `cashew(s)`, `walnut(s)`, `pistachio(s)`, `hazelnut(s)`, `tree nut(s)`) are normalized automatically; unsupported labels return `VALIDATION_ERROR`.
- **Optimistic locking:** Pass `expected_version` from the latest `CartResponse` or `ProfileResponse` on dependent edits. Stale versions fail with `CART_VERSION_CONFLICT` or `PROFILE_VERSION_CONFLICT`—refresh state before retrying; never blindly retry increments or order placement.
- **Extra fields:** All input schemas forbid unexpected fields (`extra="forbid"`).

### Shared Constraint Object (`CartConstraintRequest`)

Accepted on `add_to_cart`, `update_cart_item`, `swap_cart_item`, and `replace_cart` under `constraints` (all optional):

| Field | Type | Behavior |
|---|---|---|
| `diet` | `jain \| veg \| eggetarian \| nonveg \| null` | Restricts cart diet (can only tighten relative to profile/active diet) |
| `allergens` | `string[]` (default `[]`) | Additional allergens to **exclude** (unioned with profile/active exclusions) |
| `budget` | `number \| string \| null` | Additional hard whole-cart cap in INR (persists restrictively) |
| `budget_override` | `number \| string \| null` | Explicitly replaces the saved profile default budget for this cart (INR), bound to current `profile_version`; hard caps still apply |
| `max_price` | `number \| string \| null` | Per-unit maximum dish price in INR |
| `max_eta` | `int >= 0 \| null` | Maximum delivery ETA in minutes |
| `spice_min` | `int 0..5 \| null` | Minimum dish spice level |

**Budget authorization.** An external assistant must ask the user to approve the exact temporary amount before sending `budget_override`. The server treats that explicit argument from the authenticated client as authorization. It does not request a second approval for the override itself. Genie adds a separate approval turn. A search override only changes browsing results. A cart override applies to the current profile version and leaves the saved profile and additional hard limits intact. Changing the saved budget through profile settings follows the separate password policy. Checkout still requires its own preview and approval sequence.

## Tool Reference

### Required Tools (8)

#### 1. `search_restaurants` *(read-only, idempotent)*
Find eligible dishes grouped by open restaurant in a city. Each restaurant returns up to 3 top-ranked eligible dishes plus `eligible_dish_count`. Saved profile and active cart constraints apply automatically.

- **Input:** `city?`, `cuisine?`, `query?`, `diet?`, `allergens?` (`string[]`), `max_price?` (INR), `budget?` (INR, applied per dish in search), `budget_override?` (INR, browsing-only), `min_rating?` (`0..5`), `max_eta?` (int min), `spice_min?` (`0..5`), `offset` (default `0`), `limit` (default `10`, `1..50`).
- **Output (`SearchResponse`):** `{city, constraints: {diet, allergens, max_price_paise}, restaurants: [{id, name, city, cuisine, rating, is_open, open_hours, price_band, distance_km, eta_basis, dishes: DishSummary[], eligible_dish_count}], total, limit, offset}`.
- **Notes:** `eta_basis` is `profile_coordinates` or `city_centroid`. Browsing another city does not modify the user profile or persist constraints to the cart.

#### 2. `get_menu` *(read-only, idempotent)*
Retrieve paginated eligible dishes for a specific restaurant ID. Closed restaurants return `dishes: []` and `total: 0`.

- **Input:** `restaurant_id` (**required**, 1–4 chars, e.g. `R001`), plus all optional filters from `search_restaurants`; `limit` defaults to `25` (`1..100`).
- **Output (`MenuResponse`):** `{restaurant: RestaurantSummary, constraints: SafetyConstraints, dishes: DishSummary[], total, limit, offset}`.
- **DishSummary fields:** `id`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens`, `price_paise`, `price`, `prep_minutes`, `rating`, `eta_minutes`.
- **Errors:** `RESTAURANT_NOT_FOUND` (unknown ID).

#### 3. `add_to_cart` *(mutation, non-idempotent)*
Increment an eligible dish's quantity in the shared cart. Rejects closed restaurants, delivery-city mismatches, dietary/allergen/budget/ETA/spice violations, and items from a different restaurant than the current cart.

- **Input:** `dish_id` (**required**, 1–5 chars, e.g. `D0001`), `quantity` (int `1..100`, default `1`), `expected_version?` (int `>= 0`), `constraints?` (`CartConstraintRequest`).
- **Output (`CartResponse`):** `{id, version, profile_version, restaurant_id, restaurant, items: [{dish_id, name, quantity, unit_price_paise, line_total_paise}], total_paise, total, eta_minutes, eta_basis, distance_km, constraints, active_constraints, is_valid, violations}`.
- **Errors:** `DISH_NOT_FOUND`, `CART_VERSION_CONFLICT`, `CART_RESTAURANT_CONFLICT`, `RESTAURANT_CLOSED`, `DELIVERY_CITY_MISMATCH`, `DIET_VIOLATION`, `ALLERGEN_VIOLATION`, `BUDGET_EXCEEDED`, `ETA_EXCEEDED`, `SPICE_VIOLATION`, `INVALID_QUANTITY`.

#### 4. `view_cart` *(read-only, idempotent)*
Return the current shared cart, effective and active constraints, versions, ETA, and any validity violations.

- **Input:** `{}` (empty object).
- **Output (`CartResponse`):** Same schema as `add_to_cart`. Empty carts have `restaurant_id: null`, `restaurant: null`, `eta_minutes: null`, `total_paise: 0`.

#### 5. `preview_order` *(mutation)*
Validate the current cart and create a 5-minute single-use checkout confirmation snapshot. Supersedes any previously active preview for the cart. **Never places an order.**

- **Input:** `expected_version?` (int `>= 0`).
- **Output (`PreviewResponse`):** `{confirmation_id (UUID), expires_at, cart_version, profile_version, summary: { ...CartResponse fields, items: PreviewItem[], delivery: {city, address, lat, lng} }, requires_additional_approval, approval_stage (1 | 2)}`.
- **Errors:** `CART_EMPTY`, `CART_VERSION_CONFLICT`, or any cart validity violation (`DIET_VIOLATION`, `ALLERGEN_VIOLATION`, `BUDGET_EXCEEDED`, `RESTAURANT_CLOSED`, etc.).

#### 6. `place_order` *(destructive)*
Consume an active `confirmation_id` after explicit user confirmation. For totals `> ₹2,000` (`> 200,000` paise), a stage-1 call does **not** place the order—it invalidates stage 1 and returns a new stage-2 `PreviewResponse` with a fresh `confirmation_id` (same snapshot and expiry). Call `place_order` again with the stage-2 ID only after a separate explicit final confirmation.

- **Input:** `confirmation_id` (**required**, UUID).
- **Output:** `OrderResponse` (`{order_id, restaurant_id, status, items: PreviewItem[], total_paise, placed_at, eta_minutes, timeline: [{status, occurred_at}]}`) when placed, OR stage-2 `PreviewResponse` when advancing a high-value order.
- **Errors:** `CONFIRMATION_NOT_FOUND`, `CONFIRMATION_STALE`, `CONFIRMATION_EXPIRED`, `ADDITIONAL_APPROVAL_REQUIRED` (if stage invalid), plus cart validity errors if state changed.

#### 7. `track_order` *(read-only, idempotent)*
Return an owned order's immutable summary, current status, and timestamp-derived lifecycle timeline (`0s PLACED`, `10s ACCEPTED`, `20s PREPARING`, `60s OUT_FOR_DELIVERY`, `120s DELIVERED`). Advances and persists due status events idempotently.

- **Input:** `order_id` (**required**, UUID).
- **Output (`OrderResponse`):** Same schema as placed `place_order`.
- **Errors:** `ORDER_NOT_FOUND` (non-existent or belongs to another user).

#### 8. `cancel_order` *(destructive, idempotent)*
Cancel an owned order before it reaches `OUT_FOR_DELIVERY` (`< 60s` after `placed_at`). Cancellation is terminal; repeating on an already cancelled order returns the cancelled `OrderResponse`.

- **Input:** `order_id` (**required**, UUID).
- **Output (`OrderResponse`):** Updated order with `CANCELLED` status and event.
- **Errors:** `ORDER_NOT_FOUND`, `CANCELLATION_NOT_ALLOWED` (already `OUT_FOR_DELIVERY` or `DELIVERED`).

### Additional Tools (9)

#### 9. `update_cart_item` *(destructive)*
Set the exact quantity of an item already in the cart; `quantity: 0` removes it. Corrective decreases/removals remain allowed when a profile change or lowered cap made the cart invalid.

- **Input:** `dish_id` (**required**), `quantity` (**required**, int `0..100`), `expected_version?`, `constraints?`.
- **Output:** `CartResponse`.
- **Errors:** `CART_ITEM_NOT_FOUND`, `CART_VERSION_CONFLICT`, validity errors on increases.

#### 10. `swap_cart_item` *(destructive)*
Atomically replace an existing cart line with an eligible dish from the **same** restaurant. Removes the full old line and transfers its quantity (or `quantity` if supplied) to the target dish, merging if already present.

- **Input:** `old_dish_id` (**required**), `new_dish_id` (**required**, must differ from `old_dish_id`), `quantity?` (int `1..100`), `expected_version?`, `constraints?`.
- **Output:** `CartResponse`.
- **Errors:** `CART_ITEM_NOT_FOUND`, `DISH_NOT_FOUND`, `CART_RESTAURANT_CONFLICT`, `CART_VERSION_CONFLICT`, validity errors.

#### 11. `clear_cart` *(destructive)*
Empty the cart and reset all temporary active constraints on explicit user request.

- **Input:** `expected_version?`.
- **Output:** Empty `CartResponse`.

#### 12. `replace_cart` *(destructive)*
Atomically replace the entire cart with a validated selection of distinct dishes from **one** restaurant (enabling explicit restaurant switches). Preserves existing active hard constraints and commits only if the proposed cart is valid.

- **Input:** `items` (**required**, 1–100 distinct `{dish_id, quantity=1}`), `expected_version` (**required**, int `>= 0`), `constraints?`.
- **Output:** `CartResponse`.
- **Errors:** `CART_VERSION_CONFLICT`, `CART_RESTAURANT_CONFLICT` (mixed restaurants), validity errors.

#### 13. `set_cart_budget` *(mutation; REST & external MCP only)*
Set, revise, or clear (`null`) the temporary whole-cart cap in INR without changing items or the saved profile budget. Passing `null` removes the temporary aggregate cap and any temporary `budget_override`, restoring the saved profile budget while keeping diet, allergen, and other active constraints. Allowed on an empty cart. Lowering a cap below the current total preserves items and sets `is_valid: false` with `BUDGET_EXCEEDED` violations.

- **Input:** `budget` (**required**, INR `>= 0` with `<= 2` decimals, or `null`), `expected_version` (**required**, int `>= 0`).
- **Output:** `CartResponse`.

#### 14. `get_profile` *(read-only, idempotent)*
Return the authenticated user's profile settings, delivery address/city, diet, allergens, saved budget, ordinary preferences, and `version`.

- **Input:** `{}`.
- **Output (`ProfileResponse`):** `{user_id, name, email, city, address, lat, lng, diet, allergens, budget, default_budget_paise, favorite_cuisines, preferred_spice, version, updated_at}`.

#### 15. `update_profile` *(mutation; REST & external MCP only)*
Apply explicitly requested profile updates—including ordinary settings or **stricter** diet, allergen, or budget constraints—and return the updated profile alongside the transactionally revalidated cart. Changing `city` or `address` without supplying new `lat`/`lng` clears old coordinates. Any real edit increments both `profile.version` and `cart.version` and invalidates outstanding checkout previews.

- **Input:** `city?`, `address?`, `lat?`, `lng?` (pair or both `null`), `diet?`, `allergens?`, `budget?`, `favorite_cuisines?`, `preferred_spice?` (`0..5`), `expected_version?`. Password fields are not accepted.
- **Output (`ProfileUpdateResponse`):** All `ProfileResponse` fields plus `cart: CartResponse`.
- **Errors:** `PROFILE_RELAXATION_REQUIRES_PASSWORD` (HTTP 403 equivalent: relaxing diet, removing allergens, or raising/clearing saved budget requires authenticated REST `PATCH /api/profile` with `current_password`), `PROFILE_VERSION_CONFLICT`.

#### 16. `get_preferences` *(read-only, idempotent)*
Refresh (if new delivered orders exist) and return the caller's learned preference summary and `learning_enabled` status.

- **Input:** `{}`.
- **Output (`PreferencesResponse`):** `{learning_enabled, learned_preferences, orders_analyzed, reset_at, updated_at}`. When disabled or no eligible delivered orders exist, `learned_preferences` is `{}` and `orders_analyzed` is `0`.

#### 17. `get_order_history` *(read-only, idempotent)*
Return a paginated, newest-first list of the caller's orders with refreshed simulated statuses.

- **Input:** `offset` (default `0`), `limit` (default `20`, `1..50`).
- **Output (`OrderHistoryResponse`):** `{orders: OrderResponse[], total, offset, limit}`.

## Checkout Confirmation Flow and Safety Caveat

1. Call `preview_order` (optionally with `expected_version`) to obtain a stage-1 `confirmation_id`, full itemized summary, total in paise, ETA, delivery city/address, and 5-minute `expires_at`.
2. Present the exact items, total, ETA, and expiry to the user and **wait for explicit user approval**.
3. **Standard order (`total_paise <= 200000`):** Call `place_order` with the stage-1 `confirmation_id`. The order commits atomically and the cart resets.
4. **High-value order (`total_paise > 200000`):**
   - On the user's first explicit confirmation, call `place_order` with the stage-1 `confirmation_id`. The backend invalidates stage 1 and returns a **stage-2 `PreviewResponse`** with a new `confirmation_id` and the original snapshot and `expires_at`. No order is placed.
   - Show the `> ₹2,000` warning and **wait for a separate explicit final confirmation**.
   - Call `place_order` with the stage-2 `confirmation_id` to commit the order.
5. Any real cart edit, profile edit, or new `preview_order` invalidates prior confirmations (`CONFIRMATION_STALE`). Expired previews return `CONFIRMATION_EXPIRED`. Reusing a consumed confirmation returns `CONFIRMATION_STALE`.

> **Trust boundary note:** External MCP clients cannot cryptographically prove to the server that a human approved a tool call. The backend enforces capability binding, TTL, version matching, digest checks, and mandatory two-stage UUID rotation for orders above ₹2,000, while the first-party Genie agent enforces separate user turns with server-owned state.

## Common Error Codes

| Code | Meaning |
|---|---|
| `INVALID_BEARER` | Missing, duplicate, malformed, or invalid JWT |
| `VALIDATION_ERROR` | Schema validation failed (`details.fields` lists locations and types, never values) |
| `RESTAURANT_NOT_FOUND` / `DISH_NOT_FOUND` / `CART_ITEM_NOT_FOUND` / `ORDER_NOT_FOUND` | Unknown or unowned resource ID |
| `CART_VERSION_CONFLICT` / `PROFILE_VERSION_CONFLICT` | Stale `expected_version`; re-read current state |
| `CART_RESTAURANT_CONFLICT` | Cart holds items from another restaurant; use explicit `replace_cart` |
| `RESTAURANT_CLOSED` / `DELIVERY_CITY_MISMATCH` | Restaurant closed or outside saved delivery city |
| `DIET_VIOLATION` / `ALLERGEN_VIOLATION` / `BUDGET_EXCEEDED` / `ETA_EXCEEDED` / `SPICE_VIOLATION` | Deterministic guardrail rejection |
| `CART_EMPTY` | Preview requested with no items |
| `CONFIRMATION_NOT_FOUND` / `CONFIRMATION_STALE` / `CONFIRMATION_EXPIRED` / `ADDITIONAL_APPROVAL_REQUIRED` | Checkout capability invalid, mutated, expired, or wrong stage |
| `CANCELLATION_NOT_ALLOWED` | Order is already `OUT_FOR_DELIVERY` or `DELIVERED` |
| `PROFILE_RELAXATION_REQUIRES_PASSWORD` | Relaxation blocked over MCP; use manual profile settings with password |
| `SERVICE_UNAVAILABLE` | Temporary database or service outage |
