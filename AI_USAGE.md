# AI Usage Disclosure

I built **Twiggy Genie** as a solo participant in **India AI Open, Round 2 (AI Engineer Build)**. The app lets people order food through a web assistant or an external MCP client. I used AI for planning, implementation, testing, documentation and evaluation. I chose the scope and safety policies, approved changes and remain responsible for the submission.

## AI contributions

| Tool | Contribution |
|---|---|
| ChatGPT | Interpreted the problem statement, compared architecture options and helped define requirements. |
| OpenAI Codex | Implemented the FastAPI backend, PostgreSQL schema and migrations, catalogue seeding, authentication, shared commerce services, MCP server and LangGraph agent. Built the evaluation runner, tested the deployed endpoint and verified the public documentation against the code and saved results. |
| Google Antigravity | Built and integrated the React frontend, including chat, voice, checkout, tracking and the external client setup page. Investigated safety regressions, refined prompts and evaluation checks, ran an earlier intent benchmark and helped prepare the audit and documentation. |
| Google Gemini | Powered Genie through `gemini-3.5-flash-lite` during the full evaluation. The project used a free-tier Developer API account with billing disabled. I authorized no paid AI tier or cloud infrastructure. |

## Human Contributions and Engineering Ownership

- **Architecture and technical direction.** I selected the stack and defined the boundaries between the web app, Genie and the commerce services. I chose a single FastAPI application with PostgreSQL, versioned migrations and repeatable catalogue seeding. I kept the system maintainable by ruling out unnecessary infrastructure and abstractions. I required Genie and external clients to use the same authenticated MCP tools over HTTP and approved nine tools beyond the eight required.
- **Product design.** I directed how customers carry a conversation across turns, edit a shared cart, approve checkout and control what Genie learns from delivered orders. I chose model-driven Hinglish replies, voice ordering with an editable transcript and explicit Send, and recommendations informed by time of day and local weather when available.
- **Hands-on testing.** I manually tested the app in development and production. I found cases where Genie selected the wrong dish, items went missing from the cart or a budget failed to carry over. I also identified problems with language switching, ambiguous confirmations and continuity across turns.
- **Debugging and review.** I investigated failures with AI tools, challenged proposed explanations and reviewed changes before authorizing implementation. I asked for fixes that addressed the underlying cause across similar requests and rejected hardcoded replies and special cases for benchmark inputs.
- **Security and reliability.** I defined the rules for user isolation and backend enforcement of diet, allergens, budgets and checkout. Relaxing saved restrictions requires password verification in profile settings. Chat and MCP cannot relax saved dietary or allergen exclusions. The server controls placement and requires a second approval above ₹2,000. I directed targeted regression checks and reviewed the results before approving release.
- **Evaluation oversight.** I reviewed failed cases, challenged inaccurate interpretations and metrics, and required preservation of the original evidence. I made sure the report separated automated checks from AI-assisted adjudication and explained which requests the catalogue could not satisfy.
- **Production deployment.** I personally configured Neon PostgreSQL, the Render backend, the Vercel frontend, production environment variables and CORS. I applied the database migrations and seeded the catalogue. On the live app, I verified authentication, manual ordering, Genie conversations, order history and repeat ordering.
- **Release ownership.** I prioritized features, reviewed documentation and controlled repository publication and deployment decisions. I kept the supplied dataset outside Git and assessed readiness for final submission.

## Mistakes and corrections

- **MCP and model integration.** An early adapter choice was incompatible with the installed MCP SDK. Codex switched to the official Streamable HTTP client, corrected SDK field names and used the library’s message text accessor after mixed-content replies produced punctuation alone.
- **Allergy advice.** A prompt rewrite dropped guidance against suggesting changes to saved exclusions. Earlier replies offered to relax an egg allergy restriction. The revised prompt tells Genie to decline conflicting requests and suggest eligible alternatives. All five egg-allergy cases in the final run passed AI review.
- **Evaluation errors.** Earlier parsing missed multiline options and confused spice scores with ratings. The parser was corrected and checked against saved examples. The benchmark audit identified seven restaurants with injected descriptions across 19 cases. The audit checked whether raw descriptions reached the model.
- **Frontend integration.** Antigravity fixed duplicated API origins in separate-host deployments. Codex added server-side validation of approval references, and Antigravity connected the web client to the displayed proposal. A stale reference now triggers a refresh without replaying the reply. I kept reissued reminders actionable and retained support for unreferenced replies to the current proposal. Frontend fixes also covered menu filtering, checkout version checks, bounded tracking retries and conversation switching.
- **Credential handling.** During local testing, an npm debug log captured a synthetic evaluator token. The account was deleted and the token redacted. A separate environment inspection printed a commented-out Gemini key entry. I was advised to remove or revoke any unused key. A scan of five earlier evaluation files found no credentials.

## Verification and evaluation

I directed Codex to reuse the Gemini client across turns, synchronize model binding updates when schemas change and close the client after outstanding streaming turns finish. Each turn uses an authenticated MCP session and public tool discovery.

Codex ran the 26 December 2026 benchmark with Gemini 3.5 Flash-Lite and 10 interactive follow-ups. I selected this complete run as the primary benchmark and kept targeted verification local.

| Evidence | Result |
|---|---|
| Local deterministic checks | **56 deterministic checks passed** (21 unit tests and 35 adversarial checks). Concurrent initialization, schema rebinding and local integration checks passed. Scripted model responses exercised real MCP and PostgreSQL operations, including stale approvals, high-value checkout, replay protection and isolation. All 17 tools were exercised locally. Codex configured MCP host and origin allowlists and verified rejection of invalid credentials, hosts and origins. |
| Frontend and API | Typechecking and both production builds passed with a bundle-size warning. Checks covered URL construction, approval handling and interrupted streams. Codex refreshed the OpenAPI snapshot, including cart quantity limits, and verified it against the deployed API. |
| Live intent benchmark | Automated checks recorded **5 pass, 4 fail and 31 for review**. OpenAI Codex reviewed all 40 transcripts, authoritative REST state, catalogue reads and the audit. The resulting **35/40 (87.5%)** is an AI-assisted judgment from one run. |
| Deployed MCP | The Python SDK passed **24/24 live smoke checks** and two final state checks. It discovered all 17 tools, exercised the eight mandatory tools, placed and cancelled an order and verified isolation between two evaluator accounts. |

The benchmark recorded zero constraint violations and zero provider failures. Four requests were infeasible in the supplied catalogue. Genie missed a clarifying question for “something nice.” The run used revision 74785ac with uncommitted changes. Local checks separately verified the final resource lifecycle.

[Evaluation methodology](docs/EVALUATION.md) · [Case report](evals/results/optimized-20261226T161624Z/REPORT.md) · [AI judgments](evals/results/optimized-20261226T161624Z/adjudication.json) · [Deployment checks](docs/DEPLOYMENT.md#deployed-mcp-smoke-test)
