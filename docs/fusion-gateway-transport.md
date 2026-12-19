# Call ordinary gateway models from a Fusion client

`createGatewayTransport` sends text-only, non-streaming chat requests through a ClawRouter proxy key. It is a caller-side building block for verified repair workflows. It does not change the Worker, enable Fusion, execute generated edits, or call `clawrouter/fusion` recursively.

```js
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';

const gateway = createGatewayTransport({
  baseUrl: process.env.CLAWROUTER_BASE_URL, // origin or /v1
  apiKey: process.env.CLAWROUTER_API_KEY,
});
const call = gateway.prepare({
  model: 'openai/gpt-6-luna',
  messages: [{role: 'user', content: prompt}],
  max_completion_tokens: 4096,
  reasoning_effort: 'medium',
});
// Persist a conservative reservation before sending. For parallel workers,
// prepare and reserve the entire group before dispatching any member.
const receipt = await gateway.send(call, {signal});
// Settle qualified usage independently of whether the answer is usable.
if (receipt.disposition === 'complete') {
  // Admit scoped edits, then verify the complete task in an isolated runner.
  acceptCandidate(receipt.content);
}
```

Preparation snapshots the request and performs no network I/O. Its frozen handle contains the model, requested output limit, serialized request byte count and SHA-256. Only the originating transport can send that handle, once. A retry needs a new preparation and reservation. Optional `response_format` supports `text`, `json_object` and `json_schema`; tool calls, multimodal messages and unknown request options are rejected.

For `openai/*` chat requests using `response_format: {type: 'json_object'}`, mention JSON in at least one message. The Fusion client checks the messages before the worker group reserves budget. For example, a system message can say `Return a JSON object with a cases array.` [OpenAI JSON mode](https://developers.openai.com/api/docs/guides/structured-outputs/#json-mode).

Successful receipts contain `model` (requested router identity), `reportedModel` (provider-reported identity), `serviceTier` (the reported tier, or `null` when absent), validated usage, disposition, and whitelisted metadata. Provider aliases mean these two model identities need not match. A reported tier does not qualify its tariff. Only `complete` supplies content. Refused, truncated, paused, empty and unknown-stop responses supply `content: null` while retaining usage for accounting. Count validation is intentionally strict; unsupported usage detail shapes fail instead of being guessed.

The only retained headers are HTTP status, `x-clawrouter-request-id` and `x-clawrouter-upstream-provider`. Error messages are fixed codes; errors expose `attempted` and the same metadata. For HTTP failures, both Chat and Messages transports also read at most 16 KiB for at most 250 ms to retain recognized error types, request-field categories and the existing insufficient-credit hint. Unknown fields and provider prose are discarded. Error diagnostics do not authorize a retry or settle unknown charges. They never include upstream error bodies, arbitrary headers, URLs, prompts, credentials or network exception causes. An attempted call with missing/invalid usage, a timeout, or a transport error has **unknown cost**. Keep its reservation and stop dependent work. Neither HTTP failure nor missing usage proves a free request.

Usage is not an authoritative gateway charge. This transport does not estimate or settle cost. The caller must qualify tariffs, cache/modalities and service tiers separately, and must keep the server's own proxy-key budget enforcement. Do not infer per-call charges from concurrent aggregate usage or arbitrary upstream cost headers.

When present, `prompt_tokens_details.cache_write_tokens_details` can contain `ttl_12h_tokens` and `ttl_30m_tokens`. Their nonnegative integer counts must sum to `cache_write_tokens`; cache reads plus writes cannot exceed input tokens. The nested counts remain intact for caller-side tariff qualification. Accepting a count does not establish its price.

For reservation and settlement across parallel workers, use the [gateway worker-group adapter](fusion-gateway-workers.md).

HTTPS is required except for explicit loopback HTTP. Redirects are rejected. Default limits are 1 MiB request, 2 MiB response and 120 seconds, including body reads. Cancellation and response-limit failures cancel an unfinished reader; cleanup does not wait indefinitely. No retries, logs, catalog lookups or other background calls are performed.

Validation uses mocked HTTP responses, including partial bodies and cancellation. This is not a live gateway, billing, or end-to-end repair qualification.

## Native Claude Messages

`createGatewayMessagesTransport` from
`scripts/fusion-gateway-messages-transport.mjs` implements the same `prepare` and
`send` interface for catalog-pinned Anthropic models. Pass `catalog` and `models`
in addition to the ordinary gateway connection options. Pair it with
`createGatewayMessagesPricing` and the existing worker-group ledger. This is a
client module; the scoped CLI still requires separate opt-in integration.

Preparation accepts string-only system/user/assistant messages, a positive
`max_completion_tokens`, optional `low`, `medium` or `high` reasoning effort,
and either text output or a strict JSON schema. System messages must precede
conversation messages. The conversation must begin and end with a user message.
Developer messages, media, tool options, assistant prefills and arbitrary native
fields are rejected before dispatch. System strings become ordered native text
blocks; the JSON schema becomes `output_config.format`, and effort becomes
`output_config.effort`.

Requests use the catalog's upstream model identity and native Messages route,
`anthropic-version: 2023-06-01` (matching the bundled gateway manifest), explicit
standard-only service, standard speed and global inference geography. The proxy
key stays in the gateway Authorization header. Preparation freezes exact native
request bytes and their hash; each handle can be sent once, by its creator.
The pricing helper retains full-input-limit reservations despite this transport's
text-only restriction.

Responses retain the original native usage object, served model and gateway
correlation metadata. Only complete text is exposed to the caller. Thinking and
redacted-thinking blocks are omitted; tools and unknown block types withhold the
answer. Refusal, truncation and pause reasons remain distinct. Unsupported
billing fields remain visible to pricing and therefore retain the reservation.
The existing response-size, abort, deadline and redacted-error helpers are shared
with the ordinary chat transport.

Native HTTP failures can additionally retain a recognized `providerErrorType`
and a whitelisted `providerErrorField`. `providerErrorFieldSource` distinguishes
an explicit `param` from a `message-prefix` hint. Nested paths are reduced to
known request-field categories; arbitrary field names and message text are not
retained. A hint is diagnostic evidence, not proof of the failure's cause.
Recognized credit-balance wording can produce the finite
`providerErrorHint: 'insufficient-credit'` category. The worker ledger retains
only this same allowlisted metadata, never adapter-supplied prose or extra keys.

Diagnostic reads stop at 16 KiB or 250 ms, subject to the smaller response limit
and the existing request deadline. Missing, malformed or oversized diagnostics
still produce an HTTP failure. No error body supplies usage or establishes that
the attempted call was free; its unknown-cost reservation remains held.

Offline tests cover request conversion, native usage preservation, response
classification, limits, cancellation and ledger reservation retention. This does
not yet establish live compatibility for every catalog model or mixed-provider
quality gains. See [Claude effort](https://platform.claude.com/docs/en/build-with-claude/effort)
and [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
for the native fields; gateway API-version compatibility remains part of live
qualification.

Native strict schemas use a bounded subset: closed objects with named properties,
required fields, homogeneous arrays, strings, numbers, integers, booleans, null,
and primitive enum/const values. Unsupported schema keywords fail preparation.
Numeric minimum/maximum, string length bounds, and array size bounds are enforced
locally against the original schema. Constraints unsupported by Anthropic's wire
format move into field descriptions; `minItems` of 0 or 1 remains on the wire.
The original schema is snapshotted, and a complete response that violates it
returns `invalid_schema` with no usable content while preserving its billable
usage. Native string length validation counts Unicode code points.

This follows [Anthropic's documented schema transformation](https://platform.claude.com/docs/en/build-with-claude/structured-outputs#how-sdk-transformation-works).
The first mixed live qualification returned HTTP 400 for Claude with these
unsupported constraints present. Its provider error body was not retained, so
that specific error's cause is not established by the HTTP status alone.

A later [minimal diagnostic smoke](fusion/native-transport-diagnostic-results.md)
returned a recognized insufficient-credit hint. Native Claude remains
unqualified; this does not diagnose the earlier schema-bearing request.
