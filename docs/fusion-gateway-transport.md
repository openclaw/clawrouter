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

Successful receipts contain `model` (requested router identity), `reportedModel` (provider-reported identity), `serviceTier` (the reported tier, or `null` when absent), validated usage, disposition, and whitelisted metadata. Provider aliases mean these two model identities need not match. A reported tier does not qualify its tariff. Only `complete` supplies content. Refused, truncated, paused, empty and unknown-stop responses supply `content: null` while retaining usage for accounting. Count validation is intentionally strict; unsupported usage detail shapes fail instead of being guessed.

The only retained headers are HTTP status, `x-clawrouter-request-id` and `x-clawrouter-upstream-provider`. Error messages are fixed codes; errors expose `attempted` and the same metadata. They never include upstream error bodies, arbitrary headers, URLs, prompts, credentials or network exception causes. An attempted call with missing/invalid usage, a timeout, or a transport error has **unknown cost**. Keep its reservation and stop dependent work. Neither HTTP failure nor missing usage proves a free request.

Usage is not an authoritative gateway charge. This transport does not estimate or settle cost. The caller must qualify tariffs, cache/modalities and service tiers separately, and must keep the server's own proxy-key budget enforcement. Do not infer per-call charges from concurrent aggregate usage or arbitrary upstream cost headers.

When present, `prompt_tokens_details.cache_write_tokens_details` can contain `ttl_12h_tokens` and `ttl_30m_tokens`. Their nonnegative integer counts must sum to `cache_write_tokens`; cache reads plus writes cannot exceed input tokens. The nested counts remain intact for caller-side tariff qualification. Accepting a count does not establish its price.

For reservation and settlement across parallel workers, use the [gateway worker-group adapter](fusion-gateway-workers.md).

HTTPS is required except for explicit loopback HTTP. Redirects are rejected. Default limits are 1 MiB request, 2 MiB response and 120 seconds, including body reads. Cancellation and response-limit failures cancel an unfinished reader; cleanup does not wait indefinitely. No retries, logs, catalog lookups or other background calls are performed.

Validation uses mocked HTTP responses, including partial bodies and cancellation. This is not a live gateway, billing, or end-to-end repair qualification.
