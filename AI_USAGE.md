# AI Usage Disclosure

Twiggy Genie was developed by a solo participant for **India AI Open — Round 2 (AI Engineer Build)** with structured assistance from AI coding and planning tools. This disclosure documents what AI tools were used, how human decisions governed the project, notable AI mistakes caught and corrected, and how results were verified.

## Tools and Models Used

| Tool / Model | Role |
|---|---|
| **ChatGPT** | Early architecture planning, trade-off analysis, and initial requirements synthesis |
| **OpenAI Codex** | Backend, PostgreSQL/Alembic schema, catalogue seeding, auth, commerce services, deterministic guardrails, Streamable HTTP MCP server, LangGraph Genie agent, SSE streaming, preference learning, evaluation harness, and backend Docker config |
| **Google Antigravity** | React/Vite/TypeScript/Tailwind frontend implementation and integration, adversarial/regression investigation, targeted prompt/evaluator fixes, live 40-intent evaluation execution, read-only audit/adjudication workflow, and final public documentation preparation |
| **Google Gemini (`gemini-3.5-flash-lite`)** | Runtime LLM powering the Genie agent (free-tier Developer API key, billing disabled) and AI evaluator model used to adjudicate recorded evaluation transcripts |

No paid AI API tier or paid cloud infrastructure was authorized during development or evaluation.

## Human Ownership and Key Decisions

All scope boundaries, architectural decisions, safety policies, and publication approvals were directed by the project author:

- **Stack and minimalism:** Chose Python 3.12 / FastAPI / PostgreSQL / React + Vite / TypeScript / Tailwind and explicitly rejected microservices, Redis, vector databases, RAG pipelines, and unnecessary abstractions.
- **Database migrations:** Directed the use of Alembic versioned migrations (`0001`) and idempotent transactional catalogue seeding instead of `create_all`.
- **Safety and auth policy:** Required password reauthentication (`PATCH /api/profile`) to manually relax saved diet, allergen, or budget constraints; prohibited passwords and safety relaxation over MCP; and explicitly rejected temporary dietary or allergen overrides in Genie chat after checking the brief's safety rules.
- **Agent and MCP design:** Selected LangGraph with `ChatGoogleGenerativeAI` (`gemini-3.5-flash-lite`) over a billing-disabled free-tier API key, required Genie to call real authenticated Streamable HTTP MCP tools over loopback HTTP, and required server-owned checkout confirmation with two-stage rotation above ₹2,000.
- **Additional MCP tools:** Confirmed that the 8 required MCP tools are a minimum and approved 9 additional tools (17 total) sharing the same commerce services.
- **Multilingual, voice, and weather features:** Directed model-driven Hinglish replies (rejecting hardcoded language classifiers), browser-native Web Speech I/O requiring explicit Send, and optional Open-Meteo city-centroid weather with graceful fallback.
- **Evaluation integrity:** Required preserving raw evaluation runs untouched, separating automated backend checks from manual AI adjudication, documenting infeasible catalogue fixtures transparently, and running final verification without weakening safety rules.
- **Publication controls:** Restricted Git commits, pushes, deployment, and public dataset redistribution (`data/` remains excluded) pending explicit verification.

## Where AI Assisted

- **Backend and data layer:** SQLAlchemy 2 async ORM schema (13 domain tables), Alembic revision `0001`, strict transactional JSON seeder (`120` restaurants, `3,000` dishes), Argon2id password hashing, HS256 JWT bearer auth, and `POST /api/eval/token`.
- **Commerce services and guardrails:** Shared transactional services for catalogue filtering/ranking/ETA, single-restaurant cart with integer-paise math and optimistic versioning, swap/replace/clear/temporary-budget operations, preview digests and two-stage high-value confirmation, simulated order lifecycle/cancellation, and recency-weighted delivered-order preference learning.
- **MCP server and Genie agent:** Official Python `mcp` SDK 2.4.0 Streamable HTTP server with per-request bearer gate (`17` tools), single-agent LangGraph `MessagesState` loop, durable turn claims, bounded history/reference context, SSE streaming for chat and order tracking, and optional Open-Meteo context.
- **Frontend:** Responsive React 19 SPA covering auth, Explore/menu, shared live cart, manual checkout (including high-value safeguard), Genie chat with live tool activity and browser speech controls, order history/tracking, profile/preferences, Connect AI setup, and Docker/nginx/Vercel configs.
- **Evaluation and documentation:** Evaluation runner (`evals/run_evals.py`), read-only catalogue/exposure audit (`evals/audit.py`), focused offline/integration tests, execution and AI-assisted manual adjudication of `evals/results/final-20261225-run1/`, and preparation of `README.md` and `docs/`.

## Notable AI Mistakes Caught and Fixed

1. **Incompatible MCP adapter:** Initial plan picked `langchain-mcp-adapters` `0.3.1`, which failed importing against `mcp` `2.4.0`. Replaced with the official `mcp` SDK Streamable HTTP client (`streamable_http_client`) binding discovered JSON schemas directly to LangChain.
2. **SDK attribute and message-extraction bugs:** Early Genie integration referenced obsolete camelCase response attributes and extracted punctuation-only text from mixed-content model responses. Corrected against installed SDK signatures and `AIMessage.text`.
3. **Safety-refusal prompt regression:** A refactoring commit accidentally removed explicit guidance against offering to relax saved diet/allergen exclusions, causing egg-allergy replies in an earlier run to offer relaxing saved exclusions. Caught via full 40-intent evaluation review and restored in `SYSTEM_PROMPT`; verified in `final-20261225-run1` (`5/5` egg-allergy cases cleanly declined without offering relaxation).
4. **Evaluation parser defects:** A strict single-line option parser missed valid multi-line option formatting, and a regex fix initially let `RATING` match `4/5` inside `Spice Level: 4/5`. Fixed by stripping spice spans first and verified with focused regression tests and offline replay.
5. **File-encoding and tooling mishaps:** A Windows default-encoding write briefly truncated a live test script (recovered from Git and rewritten in UTF-8); an early `vite.config.ts` used `process.cwd()` without `@types/node` (replaced with `'.'`).
6. **Stale runtime environment key:** After `.env` was rotated locally, an un-recreated backend container kept returning HTTP `503` on Genie calls until recreated.
7. **Secret-hygiene incident during local verification:** An early Inspector debug log temporarily captured synthetic local JWT strings (identity invalidated and strings redacted), and a local `.env` inspection command printed a commented-out `GEMINI_API_KEY` line in tool output (never reused or committed; user advised to remove/revoke if unused). No live credentials were committed to Git or recorded in evaluation artifacts.
8. **Documentation and count inaccuracies caught in final audit:**
   - Earlier drafts described `set_cart_budget` as exposed in Genie chat, described a 24-message history as excluded from executable context, claimed "no retry" despite configurable `GENIE_MAX_RETRIES=2`, and referenced a removed `get_profile` response-purpose wrapper. All were corrected against the actual source code.
   - A working-log note stated "5 injected restaurants appearing in 15 cases" for `final-20261225-run1`; automated recount of `audit.json` verified **7 distinct injected restaurants across 17 cases** (`R007`, `R023`, `R041`, `R058`, `R077`, `R111`, `R118`). `docs/EVALUATION.md` and `README.md` report the exact audited count.

## Verification and Transparency

- **Actual verification only:** Code and documentation claims were checked directly against repository source files, locked dependency files (`backend/uv.lock`, `frontend/package-lock.json`), `docs/FRONTEND_API_SCHEMA.json`, `data/twiggy_genie_v1/`, and recorded artifacts in `evals/results/final-20261225-run1/`.
- **Clear metric separation:** Automated backend checks (`5` pass, `4` fail, `31` review — `12.5%` strict auto-pass) are reported strictly separately from AI-assisted manual adjudication (`35/40` = `87.5%` PASS, `5` FAIL).
- **Disclosure of AI adjudication:** The `35/40` adjudication in `evals/results/final-20261225-run1/adjudication.json` was performed by an AI evaluator (Gemini) reviewing recorded transcripts, authoritative REST snapshots, and `audit.json`—not by an independent human blind audit or deterministic grader.
- **No fabricated claims:** Deployment URLs remain placeholders, unimplemented bonus features (group ordering with share link) are explicitly disclosed as not implemented, external client compatibility is claimed only for locally verified MCP Inspector `2.0.0`, and automated secret scanning confirmed all five files in `evals/results/final-20261225-run1/` are free of tokens, keys, passwords, emails, DB URLs, and local paths.
- **Scope of final documentation pass:** Documentation edits only; no backend, frontend, dataset, evaluation runner, or recorded evaluation artifacts were modified, no new live evaluations were run, and no commits, pushes, or deployments were made.

## 26 December 2026 — MCP hostname and origin validation

The user authorized only the MCP transport fix. Codex configured explicit host and origin allowlists, preserved Genie loopback access and updated the environment example, Compose and deployment guide. Local Docker access initially required permission. An isolated PostgreSQL 16 instance and the existing backend image with updated source verified authenticated MCP 2.4.0 initialization, 17 tools and `view_cart` with local and simulated public headers. Invalid requests returned the expected 401, 421 and 403 responses. No Gemini quota, deployment or Git publication was involved.

## 26 December 2026 — Frontend API base URL fix (P0-2)

The user authorized only the P0-2 frontend deployment blocker fix. Google Antigravity removed the duplicate `API_BASE_URL` prefix from `buildUrl()` in `frontend/src/lib/api.ts` so `request()` and `openAuthenticatedStream()` are the sole places prepending `API_BASE_URL`. A temporary Node/esbuild verification script verified all five affected operations (`searchRestaurants`, `getMenu`, `removeCartItem`, `clearCart`, `getOrders`) and regression paths (`getCart`, `setCartItem`, `getOrder`, `login`, `openAuthenticatedStream`) across same-origin (unset, empty, whitespace) and separate-origin (`https://api.example.com`, trailing-slash, and path-prefix) configurations, plus a real-`fetch` loopback HTTP check against an ephemeral local server. PowerShell initially blocked `npm.ps1` due to execution policy; switching to `npm.cmd` completed `typecheck` and both Vite production builds (`VITE_API_BASE_URL=https://api.example.com` and default empty same-origin). No backend files, evaluation artifacts, Gemini quota, deployment, or Git publication were involved.

## 26 December 2026 — Genie approval references

The user authorized the backend portion of stale approval protection and the frontend contract handoff. Codex added an optional reference to the issuing assistant turn and checked it under the conversation lock. All 16 existing deterministic tests passed. Local HTTP checks with scripted model responses, PostgreSQL and real MCP verified normal and high-value checkout, stale and concurrent approvals, declines, cart proposals and legacy plain-text requests. The schema update was limited to ChatRequest. Frontend integration remains pending. No Gemini quota, commit, push or deployment was involved.

## 26 December 2026 — Frontend stale approval protection (P1-4)

The user authorized only the frontend portion of P1-4 against the updated `docs/FRONTEND_CONTRACT.md` and `docs/FRONTEND_API_SCHEMA.json`. Google Antigravity added optional `approval_turn_id` to `ChatRequest` (`frontend/src/types/api.ts`), added pure protocol helpers (`frontend/src/lib/approval.ts`) matching the backend's exact standalone approval/decline phrase sets and proposal signals (`preview`, `APPROVAL_REQUIRED`, and exact pending-cart reminder prefix), updated `GenieContext.tsx` to track/replace `approvalTurnId` from SSE `done.turn_id` and restored conversation messages (covering checkout, stage-2 high-value, clear, replace, and budget-override proposals) and handle HTTP 409 `STALE_APPROVAL` by discarding optimistic turns/stale controls, preserving the error notice, refreshing conversation/cart/orders, and never auto-replaying, and updated `GeniePage.tsx` to bind preview card and composer banner buttons to the active proposal's `turn_id` (and disable `Decline` during recovery). Verified with a temporary Node/esbuild suite (`verify_p14.mjs`, 9 passing scenarios including JSON `sendChatJson`, Hinglish/Hindi approvals and declines, two-stage replacement, reminder turns, ordinary `"yes"` omission, `STALE_APPROVAL` with refreshed stage-2 preview and with failed refresh, conversation restoration, and non-stale 422 preservation), read-only AST phrase-set parity against `backend/app/agent/checkout.py`, `npm.cmd run typecheck`, and `npm.cmd run build`. No backend files, Gemini quota, deployment, or Git publication were involved.

## 26 December 2026 — Frontend follow-up fixes

Google Antigravity updated the menu query to retain same-restaurant, same-city results during invalid price entry (P2-1). The checkout preview now checks the newer profile version from the cart or loaded profile (P2-2). Order tracking limits retries after repeated failures or unchanged snapshots and resets the count on progress, manual reconnect or a new order (P2-3). Genie blocks sends while switching conversations and ignores superseded history responses (P2-4).

## 26 December 2026 — Final local release verification

The user confirmed that reminders remain actionable, stale references must fail and legacy unreferenced replies remain supported. Codex regenerated the entire REST schema from the running FastAPI app. The four cart quantity maxima changed to 100. The full JSON comparison passed. Codex revised the local adversarial suite to check version conflicts, quantity and budget rejection, blocked dispatch, provider failure after a grounded add, stale references, separate high-value approvals and exact order counts. Production code and prompts were unchanged. The public guides now explain the scope of approval references, phrase and reminder matching, interrupted-stream recovery and the limits of the recorded evaluation.

The isolated Docker Compose build used PostgreSQL 16, Alembic head `0001`, 120 restaurants and 3,000 dishes. All 16 unit tests and 35 deterministic adversarial checks passed. Scripted model responses exercised real MCP and database operations. All 17 tools succeeded. Loopback, nginx and simulated production headers worked, and invalid credentials, hosts and origins were rejected. The initial sandboxed host request timed out. Running the local check with Docker access resolved it.

Frontend typechecking and both production builds passed with the existing bundle-size warning. Codex reran the temporary Antigravity checks against the current source. P0-2 passed 96 mocked URL assertions and six HTTP requests. P1-4 passed nine scenarios and all four P2 checks passed. The P2 harness retained a query cache timer, so Codex cleared that cache at teardown in memory. Additional mocked stream checks covered EOF, network errors and an unknown conversation ID. The frontend and backend matched on 25 approval phrases, 11 decline phrases and the cart reminder prefix.

The five evaluation files retained their original SHA-256 hashes. Offline recomputation matched the saved aggregates and the 35 PASS / 5 FAIL adjudication. The local pass used no Gemini quota, ran no new benchmark and made no commit, push or deployment. Browser interaction and hosted access remain deployment checks.

The project author remains responsible for reviewing, understanding, and submitting the code, architecture, and evaluation results.
