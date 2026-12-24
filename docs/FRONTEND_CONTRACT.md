# Frontend API handoff — provisional contract

Build minimal professional responsive React + Vite + TypeScript + Tailwind. React Router if useful, native fetch/context or lightweight query cache; no elaborate UI system. The backend is authoritative for prices, safety rules, order state and mutations. Label mock-only features and remove mocks before live integration. Follow the documented API behavior.

## Implemented API baseline

The machine-readable source for frontend request and response types is `docs/FRONTEND_API_SCHEMA.json`, the verified local OpenAPI 3.1 snapshot from actual `GET /openapi.json`. It contains 24 paths and 29 operations. The snapshot covers implemented REST endpoints. Pending endpoints below have provisional contracts for mocks. Regenerate the snapshot from the live API after contract changes.

Local API origin: `http://127.0.0.1:8000`. Use a configured API origin; for local browser integration a Vite dev proxy can avoid cross-origin requests while backend deployment CORS configuration is pending. Keep access tokens in memory where possible; send `Authorization: Bearer <token>` on protected routes. No credentials in URL, logging or mock fixtures. Send JSON with `Content-Type: application/json` for bodies.

| Method and path | Request | Success / response schema |
|---|---|---|
| GET `/health` | none | 200 `HealthResponse` |
| GET `/ready` | none | 200 `ReadinessResponse`, 503 if unavailable |
| POST `/api/auth/signup` | `SignupRequest` | 201 `AuthResponse` |
| POST `/api/auth/login` | `LoginRequest` | 200 `AuthResponse` |
| POST `/api/eval/token` | `EvalTokenRequest` | 200 `TokenResponse` (only token; evaluator/test use) |
| GET `/api/profile` | bearer | 200 `ProfileResponse` |
| PATCH `/api/profile` | bearer + `ProfilePatch` | 200 `ProfileUpdateResponse` (profile plus revalidated cart) |
| GET `/api/preferences` | bearer | 200 `PreferencesResponse` |
| PATCH `/api/preferences` | bearer + `{learning_enabled: boolean}` | 200 `PreferencesResponse` |
| POST `/api/preferences/reset` | bearer, no body | 200 `PreferencesResponse` |
| GET `/api/restaurants` | bearer + catalogue query parameters | 200 `SearchResponse` |
| GET `/api/restaurants/{restaurant_id}/menu` | bearer + optional query parameters | 200 `MenuResponse` |
| GET `/api/cart` | bearer | 200 `CartResponse` |
| PATCH `/api/cart/budget` | bearer + `CartBudgetRequest` | 200 `CartResponse` |
| POST `/api/cart/items` | bearer + `AddCartItem` | 200 `CartResponse` |
| PATCH `/api/cart/items/{dish_id}` | bearer + `SetCartItem` | 200 `CartResponse` |
| DELETE `/api/cart/items/{dish_id}` | bearer + optional `expected_version` query | 200 `CartResponse` |
| POST `/api/cart/swap` | bearer + `SwapCartItem` | 200 `CartResponse` |
| POST `/api/cart/replace` | bearer + `ReplaceCart` | 200 `CartResponse` |
| DELETE `/api/cart` | bearer + optional `expected_version` query | 200 `CartResponse` |
| POST `/api/orders/preview` | bearer + optional `PreviewRequest` | 200 `PreviewResponse` |
| POST `/api/orders/preview/approve` | bearer + `ConfirmationRequest` | 200 `PreviewResponse` |
| POST `/api/orders` | bearer + `ConfirmationRequest` | 201 `OrderResponse` |
| GET `/api/orders` | bearer + offset?, limit? | 200 `OrderHistoryResponse` |
| GET `/api/orders/{order_id}` | bearer | 200 `OrderResponse` |
| GET `/api/orders/{order_id}/events` | bearer | 200 SSE order updates |
| POST `/api/orders/{order_id}/cancel` | bearer, no body | 200 `OrderResponse` |
| POST `/api/chat` | bearer + `ChatRequest`; optional Accept: text/event-stream | 200 JSON ChatResponse or SSE |
| GET `/api/conversations/{conversation_id}` | bearer | 200 `ConversationResponse` |

### Integration rules

- AuthResponse `{token,profile}`; token is a 24h bearer. Signup validates real fields, normalized email, 8–128 character password, delivery city/address, diet, allergens, optional budget, optional coordinates as a pair. Diet enum Jain/veg/eggetarian/nonveg uses lowercase `jain`, `veg`, `eggetarian`, `nonveg`; canonical allergen labels are `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`. Known aliases such as milk, eggs, groundnuts, soya and tree nuts are normalized to these labels; unsupported labels return 422. `ProfileResponse` gives user_id and profile version, current preferences, coordinates nullable, `default_budget_paise` authoritative. PATCH takes optional `expected_version`, `current_password` when manually relaxing diet/allergies/default budget. Never request password through Genie. Location changes without new coordinates clear old ones. PATCH returns the usual profile fields plus `cart`, revalidated against the updated profile in the same transaction. Use this cart and display any violations; incompatible items remain available for correction. Any real profile edit invalidates outstanding previews and increments profile version, and also increments cart version to invalidate edits approved against the old profile.
- Search query example `GET /api/restaurants?city=Bengaluru&query=Masala%20Dosa&diet=veg&allergens=peanut&allergens=soy&max_price=300&max_eta=30&limit=10&offset=0`. Repeated `allergens` parameters, no comma encoding. `min_rating` is restaurant rating; `spice_min` 0–5. Query prices/budgets in INR, ETA in minutes; response `price_paise`, `unit_price_paise`, `line_total_paise`, `total_paise`, `default_budget_paise` are authoritative integer paise. Derive display INR from paise (₹1 = 100 paise). Preserve original Rxxx/Dxxxx IDs and use returned IDs for action. Search contains `restaurants`, `total`, `offset`, `limit`, `constraints`; each restaurant has three or fewer eligible dish previews and `eligible_dish_count`. Menu uses `restaurant`, `dishes`, `total`, `offset`, `limit`, `constraints`. `eta_basis=city_centroid` is approximate; `profile_coordinates` uses saved delivery coordinates. Closed restaurant menus have zero eligible dishes. Search and menu eligibility include profile and persisted cart constraints. Whole-keyword restaurant description matches supplement dish, restaurant and cuisine matches with lower relevance. Responses omit raw descriptions. Optional `budget` imposes a hard per-dish browsing cap, and `budget_override` explicitly replaces the saved default for this request in INR. Browsing does not change the cart or profile. Render canonical allergen labels without implying an allergy guarantee.
- Cart add example `{ "dish_id": "D0001", "quantity": 1, "expected_version": 0 }`; add increments. PATCH `{ "quantity": 2, "expected_version": 1 }` sets exact quantity, zero removes. Use returned `id`, `version`, `profile_version`, `items`, `restaurant`, `total_paise`, `eta_minutes`, `eta_basis`, `constraints`, `active_constraints`, `is_valid`, `violations`. `restaurant_id`, restaurant and ETA are null in empty cart. Request `constraints` on add/set/swap/replace may contain diet, allergens, budget, budget_override, max_price, max_eta, spice_min. Amounts in requests are INR and active/effective constraint caps use integer paise. Hard constraints persist restrictively until the last item is removed. Submit a numeric `budget_override` only after the user explicitly authorizes a temporary replacement for their saved budget. The hard request budget and per-unit price cap still apply. The override is stored in `active_constraints.budget_override_paise` with `budget_override_profile_version`, which the server sets. A later profile edit prevents the old override from raising the effective budget. Removing the last item or clearing the cart resets all temporary constraints. Use `POST /api/cart/swap` with `{old_dish_id,new_dish_id,quantity?,expected_version?,constraints?}` for an atomic same-restaurant swap. It removes the entire old line and adds its old quantity (or explicit positive quantity) to the new line. Use `POST /api/cart/replace` with `{items:[{dish_id,quantity?}],expected_version,constraints?}` only after the user explicitly chooses to replace the entire cart. It requires the displayed version and distinct dishes from one restaurant, preserves the existing hard constraints, and commits only if the new cart is valid. Ordinary add/swap never silently changes restaurants. Use `DELETE /api/cart?expected_version=...` for explicit clear. Successful real cart edits increment the cart version once and invalidate outstanding previews. If `is_valid=false`, show typed violations and permit corrective removals/decreases, a fully valid swap or replacement, and explicit clear. Checkout and incompatible expansions are blocked. Use expected_version from the last server cart on edits and refresh on 409 `CART_VERSION_CONFLICT` instead of retrying blindly. Use the cart returned by profile PATCH or fetch the current cart when resynchronizing.
- Common errors are `ApiErrorResponse` `{code,message,details?}`. 401 returns missing/invalid bearer or bad login; 403 requires reauthentication for profile relaxation; 404 unknown item/restaurant; 409 duplicate email, stale cart/profile, conflicting/closed restaurant; 422 invalid inputs or eligibility failures. Validation details are an array of `{field:[string|number,...],type}`, business details may be an object (for example current_version/violations). Do not assume a `detail` wrapper or echo passwords/tokens. Handle unstructured network/server failures generically.
- Connect AI: local Streamable HTTP URL `http://127.0.0.1:8000/mcp`; user pastes their issued bearer into client header. All eight required tools plus nine additions are available over authenticated MCP HTTP. Additional tools support exact cart quantity, swap, clear, explicit replacement, temporary cart-budget edits, profile read/update, stored preference read and paginated order history. MCP profile updates exclude passwords and cannot relax saved safety constraints; manual profile settings support password reauthentication. Inspector 2.0.0 verified the mandatory list and view_cart earlier; the original 16-tool surface passed direct local HTTP checks; the added tool is `set_cart_budget`. MCP place_order returns either a placed OrderResponse or a stage-2 PreviewResponse for high-value initial confirmation. Require the separate final approval before calling with the new ID. No public deployment URL or other client compatibility claim yet. MCP is an ASGI transport, not included in the REST OpenAPI snapshot.

## Temporary cart budget integration

Display one applicable order budget (`constraints.budget_paise`), spent and remaining. Saved default stays in Profile. All values are integer paise; zero is a real cap. Search filters are browsing-only.

Use authenticated `PATCH /api/cart/budget` with `{ "budget": 350, "expected_version": 2 }` to set or revise the temporary whole-cart cap. `budget` is required and in INR (nonnegative, at most two decimals); send explicit `null` to remove the temporary aggregate cap and any temporary saved-budget override. This restores the saved profile budget, leaves diet, allergen and other active restrictions intact, and works even when the cart is empty. The response is the full existing `CartResponse`. A real change increments version and invalidates pending checkout previews. A lower cap can return `is_valid: false` and budget violations while preserving items; display these and disable checkout until valid. On 409 refresh the cart before letting the user try again. Manual additions continue to enforce the returned effective cap.

Genie handles conversational set/edit/remove requests; the cart displays the resulting budget using existing `cart_updated` SSE handling. The manual REST budget endpoint remains available. Clear/last-item removal/checkout reset the temporary constraints. Add `set_cart_budget` to the Connect AI list (17 tools) and tool activity display. No change to the existing chat or SSE payload types is required.

## Preferences

GET /api/preferences, PATCH /api/preferences and POST /api/preferences/reset return `{learning_enabled,learned_preferences,orders_analyzed,reset_at,updated_at}`. Use the PATCH body `{learning_enabled: true|false}` for the learning toggle and POST with no body for reset. Reset clears learned memory and keeps the current toggle. Disabling clears learned memory; re-enabling learns only from future orders. Neither changes order history, profile, cart or pending approval. Repeating the same toggle is idempotent.

When there is eligible delivered history, learned_preferences contains favorite_cuisines [{cuisine,score}], favorite_restaurants [{restaurant_id,name,score}], favorite_dishes [{dish_id,name,score}], preferred_spice (0–5, nullable), average_order_total_paise (integer paise), usual_order_periods [{period,score}]. Each ranked list has up to five entries, with score 0–1 relative to the strongest entry; display these as inferred preferences. order periods are late_night, morning, lunch, evening, dinner in IST. When disabled or no eligible orders exist, learned_preferences is {} and orders_analyzed is zero. Render an empty state and keep the explicit profile fields separate. GET /api/orders and MCP get_order_history return the actual order history.

## Genie JSON turns

Send `{turn_id,conversation_id?,message}` to POST /api/chat with a unique client-generated UUID for the intended turn. Success returns `{conversation_id,turn_id,message,tool_calls:[{name,ok,code,duration_ms?}],preview,order}`. The nullable preview contains `{summary,expires_at,approval_stage,requires_additional_approval}`; render the structured items, total, delivery details and expiry. No confirmation capability is exposed through chat. The nullable order is the actual OrderResponse returned after placement. Resume via GET /api/conversations/{id}, which returns conversation_id, version, pending_preview and the latest 50 messages with id, created_at, text, turn_id, tool_calls, error_code, preview and order. Assistant messages may also contain nullable metrics with provider/model configuration, request/token usage, and bounded catalogue evidence for evaluation. Existing chat rendering may ignore metrics.

A preview requires a **new** turn with message `yes` to approve; a refusal `no` or other intervening message clears pending approval. Above ₹2,000 the first yes returns a new stage-2 preview and no order. Render the additional warning and require another explicit yes in a separate turn. Do not call manual REST checkout for a chat preview. A stale/expired preview or contextless approval cannot place. Scope the confirmation UI to the current pending_preview, never historical preview cards. A duplicate submission returns 409 TURN_ALREADY_SUBMITTED; an active turn returns 409 TURN_IN_PROGRESS. Failed claimed turns return 503 or 504 with conversation_id, turn_id and check_cart details. Resume and refresh current cart and orders; avoid replaying a cart or checkout action. Genie reads profile/cart/preferences when relevant and supports read, add, exact quantity, swap, clear/explicit replacement, temporary cart-budget edits and checkout. Genie explains diet conflicts and can direct the user to Profile settings for a deliberate permanent dietary preference change, confirmed with their account password. Temporary dietary or allergen overrides are unsupported. Profile changes and order cancellation remain manual. Streaming is implemented through the Accept header.

## Checkout and tracking

OrderResponse is `{order_id,restaurant_id,status,items,total_paise,placed_at,eta_minutes,timeline}`; statuses PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, CANCELLED. Preview summary is server-owned structured content; show exact items, total and expiry. Preview issuance returns a five-minute UUID capability and a structured summary with delivery details, cart/profile versions, current items and total. For totals above ₹2,000, after the initial explicit confirmation, POST /api/orders/preview/approve with the stage-1 confirmation_id. Replace the displayed ID with the returned stage-2 ID and original expiry, show the high-value warning, and wait for a separate explicit final confirmation. For totals at or below ₹2,000, use the initial stage-1 ID for ordinary checkout. No order is placed by preview issuance or advancement. POST /api/orders with the active confirmation_id after the required final user consent returns 201 with immutable items, integer total and initial PLACED timeline event. On success clear the pending capability and refresh the cart; it has been reset atomically. High-value stage 1 returns 409 ADDITIONAL_APPROVAL_REQUIRED, requiring advancement through the approval endpoint. Stale, expired, and consumed confirmations return 409; request a new preview after reviewing the current cart. GET /api/orders returns {orders,total,offset,limit}, newest first; default limit 20 (1–50). Poll GET /api/orders/{order_id} for timestamp-derived demo progress (0, 10, 20, 60 and 120 seconds). The original ETA estimate remains independent of these demo offsets. POST /api/orders/{order_id}/cancel is allowed until 60 seconds after placement; show CANCELLED as terminal, and handle 409 CANCELLATION_NOT_ALLOWED by refreshing. Repeated cancellation returns the original cancelled order. Order SSE is available.

## Screens
- Signup/login: name/email/password, city/address, diet, allergens, budget, optional spice/cuisines. Handle auth errors.
- Explore/menu: city/cuisine/search filters, dish price/diet/allergen/spice/ETA, add and quantity controls.
- Genie: text input, streaming response, readable tool traces, structured recommendation cards, live cart panel, voice if feasible.
- Cart/checkout: exact quantities, remove/swap, total and ETA, preview then confirm/cancel; second explicit approval above ₹2,000; show stale preview error and refresh. Never place on preview.
- Orders: history, timeline, cancellation when allowed, reorder via fresh validation.
- Profile: explicit preferences, learned summary, disable/reset, safety-sensitive update approval.
- Connect AI: public /mcp URL when deployed, user bearer and copyable verified client setup. Keep token out of logs/URLs; no LLM keys in frontend.

## Streaming

Use authenticated fetch POST /api/chat with Accept: text/event-stream, the usual JSON request body and unique turn_id. Pre-stream errors retain HTTP JSON semantics (including 401/404/409/422). Parse event frames and JSON data. Without the SSE Accept header the JSON turn remains compatible.

| Event | JSON data |
|---|---|
| turn_started | conversation_id, turn_id |
| tool_start | call_id, name, label |
| tool_result | call_id, name, summary, ok, code |
| cart_updated | cart (CartResponse) or refresh_required=true (fetch current cart) |
| preview | CheckoutPreview, no confirmation ID |
| order_updated | order (OrderResponse) |
| text_delta | delta (buffered validated final reply chunk) |
| done | conversation_id, turn_id |
| error | code, message, conversation_id, turn_id, check_cart, retryable=false |

Tool progress is live. Final reply text comes after persistence. Ignore SSE comment keep-alives. A disconnect does not cancel an already claimed turn; recover its conversation and refresh cart/order state rather than replaying a mutation. Confirm previews by a distinct chat turn, including a separate second confirmation when required.

GET /api/orders/{order_id}/events with bearer returns SSE order_updated {order} immediately and on change. On DELIVERED or CANCELLED it emits done {order_id,status} and closes; on expiry of the 180-second tracking window or a polling failure it emits error {code,message,retryable}. Reconnect with the same order ID, which returns the latest full snapshot/timeline. No Last-Event-ID replay required.

## Synchronization
One server cart across manual, Genie, external MCP. Refresh after successful mutations/tool events, on focus and periodic refresh while cart visible (proposed 3–5s). Use returned versions, handle 409 by refresh and ask user if needed. No silent optimistic checkout. Tracking SSE reconnects by fetching latest status; close on terminal. Manual checkout invalidates pending chat preview. Use loading/empty/error states and mobile-friendly layout. No need for elaborate animations or generated food images.

## Bonuses
Genie supports browser-native dictation in English (en-IN) and Hindi (hi-IN) when available. Speech recognition requires a supported browser and secure context (HTTPS or localhost). The browser may use its own speech service. Final transcriptions are appended to the editable draft and require an explicit Send action; the existing text, streaming and checkout approval flow applies. Optional playback reads the latest completed assistant reply, with Stop playback and voice availability determined by the browser/platform. Microphone denial, recognition errors and unsupported speech leave the text composer usable.

Genie uses server-side current IST time and optional Open-Meteo current conditions for the authenticated delivery city, using catalogue city-centroid coordinates. Only approximate city coordinates go to Open-Meteo. Weather is temporary per-turn context, with a three-second request bound and a graceful time-only fallback for unavailable or invalid conditions. Weather claims should identify [Open-Meteo](https://open-meteo.com/). No new chat fields or MCP tools are required. Hinglish is handled by the backend model. Group UI only after backend contract and core stable; host link, participant items, host approval. No payment splitting.

## Acceptance
Actual signup/login, browse/add, chat add and quantity edit, manual edit reflected in Genie, preview/yes/second approval, order tracking/cancel, profile update, external MCP cart refresh. Test deployed CORS/SSE and errors. Vercel static build with API base URL env; configure SPA routing. No paid dependencies. Report verified and mocked features separately.

### Genie sensitive cart actions
A server-generated proposal for a saved-budget override, raising/removing a temporary cap, clearing or replacing the cart requires a new explicit `yes` turn. The proposal is single-use, expires in five minutes, and is bound to the cart ID, cart version and profile version. A different intervening message consumes the proposal without executing it. No checkout preview is created for these actions. `APPROVAL_REQUIRED` means waiting for confirmation, not a commerce failure. After approval, ask Genie to continue any remaining compound request.
