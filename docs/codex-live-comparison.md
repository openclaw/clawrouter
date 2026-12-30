# Codex transport comparison (off by default)

This is a paid, single-turn **Responses HTTP task check**, not Codex client
parity. Once enabled, it compares direct OpenAI with ClawRouter's native
`/v1/native/openai/v1/responses` route. Both get the same synthetic arithmetic
task and fresh marker. A fixed request rather than an agent loop bounds calls
and output. No tools, shell, checkout contents, user prompts or model-selected
URLs go to either provider. It does not test streaming, WebSockets, tools,
continuation, login, pools or project selection.

## Activation by a repository administrator

1. Protect `main`. Before enabling, create the GitHub environment
   `codex-live-comparison` with required reviewers, no self-approval and a
   deployment rule allowing only the `main` branch. A workflow environment name
   alone does not configure these protections.
2. Only in that environment, supply `CODEX_LIVE_DIRECT_KEY` (dedicated OpenAI
   project API key) and `CODEX_LIVE_ROUTER_KEY` (dedicated `clawrouter-live-`
   proxy key). Restrict the latter to one metered OpenAI API binding in the
   **same project**, with no fallback, subscription or pool. Verify this
   independently before approval; response metadata cannot prove it. Use
   separate spending controls, minimal permissions and disabled content retention.
3. Set environment variable `CODEX_LIVE_BUDGET_MICROS` to an integer per-run
   allowance in micro-USD (4480–999999). Set repository variable
   `CODEX_LIVE_ENABLED` to `1` last. This enables both manual dispatch from main
   and Tuesday 07:23 UTC runs. Only first attempts qualify; a fresh dispatch
   has a fresh budget. To stop, remove the enable variable and cancel any
   pending approvals or runs. PRs run only the offline script tests.

## Limits and interpretation

Before either call, reserve on paper for **both** requests: GPT-5.4,
standard tier, at most 256 request bytes plus a 256-token framing allowance,
all 512 input tokens uncached and 64 output tokens per arm. The OpenAI
manifest rates ($2.50/$0.25/$15 per million input/cached/output tokens)
give 2240 micro-USD per arm, 4480 total. Recheck pricing and policies before
activation. This is a conservative estimate, not a billing cap: provider
framing, price changes, router fees and independent upstream behavior can
change real charges. There is no cumulative budget across dispatches.

One POST per arm, 20 seconds each, no redirects or client retries. An
uncertain direct charge stops the second call. A timeout can still be billed;
reconcile it before dispatching again. The job prints only a JSON result
with per-route status, elapsed milliseconds, input/cached/output/total tokens
and estimated micro-USD rounded up per request. Null usage means unknown, not
free. A pass requires both exact completed answers, matching model versions,
standard tier and consistent bounded usage. A routed task failure, latency
above 3× direct plus 2 seconds, or estimated cost above 2× direct signals
degradation. Blocked, degraded or inconclusive runs fail. A single sample
is noisy: inspect repeated observations before drawing performance conclusions.

Offline: `node --test test/codex-live-comparison.test.mjs` on Node 24 after
installing workspace dependencies. No live credentials required.
