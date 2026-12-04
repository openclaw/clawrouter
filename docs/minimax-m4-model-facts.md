# MiniMax M4 model facts

`minimax/MiniMax-M4` is declared on the existing MiniMax manifest on the existing
OpenAI-compatible Chat endpoint (`https://api.minimax.io/v1/chat/completions`).
No new provider, transport, model generation, default model, credential flow or
account entitlement is introduced.

## What changed on 2026-12-04

Checked 2026-12-03, no first-party MiniMax page named `MiniMax-M4`, so the row
shipped as a bare unpriced passthrough. Re-checked 2026-12-04T05:51Z, every page
in the vendor documentation check names the model, so the row now declares the
qualified facts below. Nothing is inherited from M3 or M3.1-Flash by analogy:
those context, modality, parameter and price facts belong to those models only.

## Qualified facts

Every fact below comes from a first-party page that names `MiniMax-M4`, and
each declared block carries its own `checkedAt` and `sources`.

| Fact | Value | Source (checked 2026-12-04) |
| :- | :- | :- |
| Wire model id | `MiniMax-M4` | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) request `model` enum; [List Models](https://platform.minimax.io/docs/api-reference/models/anthropic/list-models.md) `id: MiniMax-M4` |
| Context window | 1,000,000 tokens, stated as the total of input and output tokens | [API overview](https://platform.minimax.io/docs/api-reference/api-overview.md) Supported Models table; [OpenAI compatibility](https://platform.minimax.io/docs/api-reference/text-openai-api); [Models FAQ](https://platform.minimax.io/docs/faq/models); [Model Invocation](https://platform.minimax.io/docs/guides/text-generation) |
| Maximum output | `max_completion_tokens` maximum 262,144 (recommended 131,072) | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) |
| Input modalities | text, image, video | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) message content and its M4 image and video examples; [Model Invocation](https://platform.minimax.io/docs/guides/text-generation) |
| Thinking | always on; `thinking.type: disabled` returns HTTP 400 | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md); [OpenAI compatibility](https://platform.minimax.io/docs/api-reference/text-openai-api); [Model Invocation](https://platform.minimax.io/docs/guides/text-generation) |
| Reasoning effort | `low`, `medium`, `high`, `xhigh`, `max`; defaults to `max` when omitted; `none` returns HTTP 400 | same three pages |
| Sampling | `temperature` fixed at 1 and `top_p` fixed at 0.95; passed values have no effect | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) request schema; [OpenAI compatibility](https://platform.minimax.io/docs/api-reference/text-openai-api) request-parameter table |
| Tool calling | supported | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) M4 tool-use example; [Model Invocation](https://platform.minimax.io/docs/guides/text-generation) |
| Prices | input $0.80, output $3.10, prompt-caching read $0.05 per million tokens | [Pricing overview](https://platform.minimax.io/docs/pricing/overview) LLM table |

## Declared manifest facts

`providers/minimax.provider.yaml` declares `supportedReasoningEfforts`,
`requestParameters.chat_completions`, `nativeCapabilities.endpoints.chat_completions`,
`pricingRef: minimax-m4-standard-2026-12-04` and `pricing`, each with
`checkedAt: "2026-12-04"` and the sources above. The native block declares
`contextWindow: 1000000`, `maxOutputTokens: 262144`, `input: [text, image,
video]` and `inference.chat: true`. The request-parameter block declares
`defaultReasoningEffort: max`, `temperature: unsupported`, `topP:
unsupported` and `toolCalling: supported`. The price card declares
`inputMicrosPerMillion: 800000`, `cachedInputMicrosPerMillion: 50000`,
`outputMicrosPerMillion: 3100000`, `maxInputTokens: 1000000` and
`defaultMaxOutputTokens: 262144`.

## Reservation bounds

A published unit rate is not a price card. This card is declared only because
both reservation bounds are qualified from pages that name the model:

- `maxInputTokens: 1000000` is the published M4 context window. That page
  states the maximum covers input and output together, so full context is used
  as a conservative input reservation ceiling, exactly as the M3.1-Flash card
  does. No page publishes a separate maximum input bound.
- `defaultMaxOutputTokens: 262144` is the published M4 `max_completion_tokens`
  maximum, so an omitted caller limit cannot reserve less than the upstream
  accepts. The published recommended value is 131,072.

## What is not declared, and why

- `availability`: the schema records only `stopped`, `deprecated` or
  `upstream_alias` dispositions. The [model release notes](https://platform.minimax.io/docs/release-notes/models)
  entry dated Dec. 3, 2026 is a launch notice, not a disposition.
- `serviceTiers` and `supportedServiceTiers`: the pricing page publishes one
  M4 rate row with no tier column. M3's priority tier is not inherited.
- Cache-write rates, long-context rates and `maxRequestInputTokens`: not
  published for M4.
- `logprobs`: not stated for M4.
- `endpointPricing`: the row prices the existing `chat_completions` endpoint
  only. The Anthropic-compatible, CN-platform, OAuth and regional contracts keep
  their own owners and activation prerequisites.

## Effects

Requests to `minimax/MiniMax-M4` are prepared through the existing selected-key
Chat transport and forwarded with `model: "MiniMax-M4"`; the caller body is
preserved unchanged. Cost estimation is now `manifest_pricing`, so caller and
provider hard-dollar budgets are admitted instead of denied with
`pricing_required`; an explicit `policy_fixed` charge remains separately
labeled. Native capability and request-parameter facts are declared model
support for catalog consumers and never replace pricing bounds or admission
reservations. Unknown-model passthrough, the existing M2.7 / M3 /
M2.7-highspeed / M3.1-Flash cards, their prices and their order are unchanged.

Four focused cases in `worker/test/minimax-m4-facts.test.mjs` cover the exact
compiled facts, selected-key Chat preparation with an unchanged caller body,
priced reservation with admitted hard budgets, and unchanged
legacy/default/passthrough behavior.

## Sources checked 2026-12-04

Full page bodies, not excerpts:

- [Models FAQ](https://platform.minimax.io/docs/faq/models) - names `MiniMax-M4`
- [Model release notes](https://platform.minimax.io/docs/release-notes/models) - names `MiniMax M4` under Dec. 3, 2026
- [OpenAI compatibility](https://platform.minimax.io/docs/api-reference/text-openai-api) - names `MiniMax-M4`
- [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) - names `MiniMax-M4`
- [Pricing overview](https://platform.minimax.io/docs/pricing/overview) - names `MiniMax-M4`
- [Anthropic list-models reference](https://platform.minimax.io/docs/api-reference/models/anthropic/list-models.md) - names `MiniMax-M4`
- [API overview](https://platform.minimax.io/docs/api-reference/api-overview.md) - names `MiniMax-M4`
- [Documentation index](https://platform.minimax.io/docs/llms.txt) - names `MiniMax-M4`
- [Model Invocation](https://platform.minimax.io/docs/guides/text-generation) - names `MiniMax M4`
- CN platform [models FAQ](https://platform.minimax.cn/docs/faq/models) and
  [release notes](https://platform.minimax.cn/docs/release-notes/models) - name
  `MiniMax-M4`; not used, the manifest serves `https://api.minimax.io`

Static manifest facts do not certify runtime, account entitlement or live vendor
delivery; hosted qualification of the composed head remains required before
landing.
