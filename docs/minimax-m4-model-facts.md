# MiniMax M4 model facts

`minimax/MiniMax-M4` is declared on the existing MiniMax manifest as a bare,
unpriced row on the existing OpenAI-compatible Chat endpoint
(`https://api.minimax.io/v1/chat/completions`). No new provider, transport,
model generation, default model, credential flow or account entitlement is
introduced. The row adds catalog visibility and a display name; it is
functionally identical to today's unknown-model passthrough card.

## Every model fact is currently unknown

Checked 2026-12-03. No first-party MiniMax documentation page names
`MiniMax-M4`, so no fact below is qualified and none is declared in the
manifest:

- context window: unknown
- maximum output tokens: unknown
- input modalities (text / image / video): unknown
- supported reasoning efforts and request parameters: unknown
- supported service tiers: unknown
- availability, deprecation or effective dates: unknown
- input, cached-input and output prices: unknown
- price-card reservation bounds: unknown

Sources checked 2026-12-03 (full page bodies, not excerpts):

- [Models FAQ](https://platform.minimax.io/docs/faq/models) - no `M4` mention
- [Model release notes](https://platform.minimax.io/docs/release-notes/models) - no `M4` mention
- [OpenAI compatibility](https://platform.minimax.io/docs/api-reference/text-openai-api) - no `M4` mention
- [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai.md) - no `M4` mention
- [Pricing overview](https://platform.minimax.io/docs/pricing/overview) - no `M4` mention
- [Anthropic list-models reference](https://platform.minimax.io/docs/api-reference/models/anthropic/list-models.md) - no `M4` mention
- [API overview](https://platform.minimax.io/docs/api-reference/api-overview.md) - no `M4` mention
- [Documentation index](https://platform.minimax.io/docs/llms.txt) - no `M4` mention
- CN platform [models FAQ](https://platform.minimax.cn/docs/faq/models) and
  [release notes](https://platform.minimax.cn/docs/release-notes/models) - no `M4` mention

The only `M4` byte sequences on those pages are inline SVG path data, not model
names. Consequently the manifest row carries no `pricing`, `pricingRef`,
`nativeCapabilities`, `requestParameters`, `supportedReasoningEfforts` or
`availability` block, and `docs/minimax-m3-model-facts.md` facts are not
inherited by analogy: M3 and M3.1-Flash context, modality and price facts belong
to those models only.

## What the unpriced row does and does not do

The compiled card has `pricing: null`, `pricing_ref: null`, no
`nativeCapabilities` and no `availability`. Requests to
`minimax/MiniMax-M4` are prepared through the existing selected-key Chat
transport and forwarded with `model: "MiniMax-M4"`; the caller body is
preserved unchanged. Cost estimation stays `flat_fallback` with null token
counts, caller and provider hard-dollar budgets stay denied with
`pricing_required`, and an explicit `policy_fixed` charge remains separately
labeled. Unknown-model passthrough, the existing M2.7 / M3 / M2.7-highspeed /
M3.1-Flash cards, their prices and their order are unchanged.

Four focused cases in `worker/test/minimax-m4-facts.test.mjs` cover the exact
compiled facts, selected-key Chat preparation with an unchanged caller body,
unpriced accounting guards at both budget levels, and unchanged
legacy/default/passthrough behavior.

## Extending this row

This row may only gain context, modality, request-parameter, availability or
price facts from first-party pages that actually name `MiniMax-M4`, each with
its own `checkedAt` date and source list. Do not record a `checkedAt` and
source pair for a page that does not mention the model, do not convert a
published unit rate into a price card without qualified reservation bounds, and
do not take any number from a private pre-launch brief into a public manifest.
Re-check the sources above and rewrite this document when MiniMax publishes M4
documentation.

Static manifest facts do not certify runtime, account entitlement or live
vendor delivery; hosted qualification of the composed head remains required
before landing.
