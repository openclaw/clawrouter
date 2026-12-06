# UncensoredLabs provider

`providers/uncensoredlabs.provider.yaml` declares the experimental API-key
provider for [UncensoredLabs](https://uncensoredlabs.dev) using origin
`https://uncensoredlabs.dev` and Bearer authentication (`UNCENSOREDLABS_API_KEY`
or a scoped `api_key` grant). All model facts, endpoints, and pricing bounds
below were checked directly against first-party UncensoredLabs documentation and
the live `GET https://uncensoredlabs.dev/v1/models` catalog on 2026-12-22. No
live authenticated inference qualification or account entitlement is claimed.

## Declared endpoints

| Endpoint | Method | Path | Wire format | Streaming |
| --- | --- | --- | --- | --- |
| `chat_completions` | `POST` | `/v1/chat/completions` | `openai.chat_completions` | `sse` |
| `responses` | `POST` | `/v1/responses` | `openai.responses` | `sse` |
| `messages` | `POST` | `/v1/messages` | `anthropic.messages` | `sse` |
| `models_list` | `GET` | `/v1/models` | `openai.models` | omitted |
| `models_retrieve` | `GET` | `/v1/models/${model_id}` | `openai.models` | omitted |

- Unified OpenAI callers route `uncensoredlabs/<model>` through
  `POST /v1/chat/completions` and `POST /v1/responses`.
- Native OpenAI / Codex callers use `/v1/native/uncensoredlabs/v1` for
  `/chat/completions`, `/responses`, `/models`, and `/models/{model_id}`.
- Native Anthropic / Claude Code callers use `/v1/native/uncensoredlabs`
  (appending `/v1/messages`), forwarding `anthropic-version` and
  `anthropic-beta` while injecting the selected Bearer credential.
- `responses` is stateless (`store: false`, zero-retention); stateful
  `responsesLifecycle` retrieve/cancel routes and WebSocket transport are not
  declared.
- `modelPassthrough: {}` permits unlisted model IDs on inference endpoints
  without inventing capabilities or pricing; hard-budget requests for unlisted
  models require an explicit policy fixed charge.

## Qualified catalog snapshot (checked 2026-12-22)

All nine models declare a 1,048,576-token context window, function tool calling,
and SSE streaming in `GET https://uncensoredlabs.dev/v1/models`.

| Exact upstream ID (`uncensoredlabs/`) | Input | Max output | Reasoning efforts | List rates (USD / 1M: in / cached / out) |
| --- | --- | ---: | --- | --- |
| `deepseek-v4.1-flash-1214` | text, image | 131,072 | `none`, `low`, `high`, `max` | $0.04 / $0.003 / $0.12 |
| `deepseek-v4.1-flash-1214-abliterated` | text, image | 131,072 | `none`, `low`, `high`, `max` | $0.12 / $0.019 / $0.45 |
| `kimi-k3.1-pro-abliterated` | text, image | 131,072 | `low`, `high`, `max` | $1.50 / $0.15 / $3.00 |
| `kimi-k3.1-pro` | text, image | 131,072 | `low`, `high`, `max` | $0.25 / $0.15 / $2.50 |
| `glm-5.3-abliterated` | text | 131,072 | `low`, `high`, `max` | $1.00 / $0.15 / $2.00 |
| `glm-5.3-flash-abliterated` | text, image | 131,072 | `low`, `high`, `max` | $0.12 / $0.025 / $0.50 |
| `mistral-5-nano-abliterated` | text, image | 131,072 | `low`, `high`, `max` | $0.06 / $0.006 / $0.24 |
| `qwen4-35b-a3b-abliterated` | text, image | 131,072 | `none`, `low`, `high`, `max` | $0.03 / $0.003 / $0.12 |
| `minimax-m3.1-flash` | text, image | 512,000 | `low`, `high`, `max` | $0.02 / $0.002 / $0.08 |

## Pricing and reservation bounds

- Published token prices come from `GET https://uncensoredlabs.dev/v1/models`
  (`pricing.*_nano_per_million` converted to integer micro-USD per million
  tokens: `nano / 1000`).
- Cached input tokens are a subset of prompt tokens and are not double-charged.
- Accounts may hold an active 30-day package discount or limited-time free-tier
  allowance (`mistral-5-nano-abliterated`, `qwen4-35b-a3b-abliterated`) that
  reduces upstream billing below published list prices without exceeding them.
  Each rate card therefore declares `settlementBasis: published_upper_bound`:
  hard-budget admission uses `manifest_pricing`, while token settlement is
  labeled `manifest_rate_upper_bound` rather than asserting an exact account
  invoice.
- `maxInputTokens: 1048576` uses the full published context window as a
  conservative input reservation ceiling, and `defaultMaxOutputTokens` uses each
  model's published `max_output_tokens` ceiling.
- Token-based hard-budget pricing applies to `chat_completions` and `responses`.
  Each model declares `endpointPricing.messages: { pricingRef: uncensoredlabs-messages-accounting-unqualified, pricing: null }`
  per [endpoint-price-qualification.md](endpoint-price-qualification.md) because
  Anthropic Messages token modifier accounting is restricted to first-party
  Anthropic manifests; `messages` works on unmetered policies or with an
  explicit `policy_fixed` request price.

## Explicit boundaries

- Credentials stay isolated to `UNCENSOREDLABS_API_KEY` or a scoped
  `uncensoredlabs` API-key grant. Foreign provider keys (`OPENAI_API_KEY`,
  `ANTHROPIC_API_KEY`, `ABLITERATION_API_KEY`, `OPENROUTER_API_KEY`) and caller
  headers (`x-api-key`) never substitute.
- Account wallet/key read endpoints (`GET /v1/credits`, `GET /v1/key`),
  signed-in dashboard account/billing APIs (`/api/account/*`), and credit
  funding remain separate from this inference manifest.
- Default reasoning effort and conditional `logprobs` behavior are not published
  per model and remain omitted.

## Primary references (checked 2026-12-22)

- [Model catalog API](https://uncensoredlabs.dev/v1/models)
- [Documentation overview](https://uncensoredlabs.dev/docs)
- [Authentication](https://uncensoredlabs.dev/docs/authentication)
- [Models guide](https://uncensoredlabs.dev/docs/models)
- [OpenAI compatibility](https://uncensoredlabs.dev/docs/openai-compatibility)
- [Tool calling](https://uncensoredlabs.dev/docs/tool-calling)
- [Streaming](https://uncensoredlabs.dev/docs/streaming)
- [Credits and billing](https://uncensoredlabs.dev/docs/billing)
- [OpenAI Codex CLI setup](https://uncensoredlabs.dev/docs/codex)
- [Claude Code setup](https://uncensoredlabs.dev/docs/claude-code)
- [API keys dashboard](https://uncensoredlabs.dev/dashboard/keys)
