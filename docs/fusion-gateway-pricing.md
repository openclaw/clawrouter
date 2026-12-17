# Pin published prices for gateway workers

`createGatewayCatalogPricing` supplies the `quote` and `estimate` callbacks for [gateway worker groups](fusion-gateway-workers.md). It consumes a `/v1/catalog` response obtained by the application with the same proxy key. It makes no network calls and does not grant permission to use a model.

```js
import {createGatewayCatalogPricing} from '../scripts/fusion-gateway-pricing.mjs';
import {createGatewayWorkerInvoker} from '../scripts/fusion-gateway-workers.mjs';

const pricing = createGatewayCatalogPricing({
  catalog,
  models: ['openai/gpt-6-luna', 'openai/gpt-6.1-sol'],
});
// Persist these pins with the experiment, alongside the ledger.
const pricingPins = pricing.pins;
const invokeGroup = createGatewayWorkerInvoker({
  transport: gateway,
  ledger,
  trialId: 'repair-1',
  quote: pricing.quote,
  estimate: pricing.estimate,
});
```

Each selected model must have an eligible unified `/v1/chat/completions` offer with one unambiguous endpoint. Endpoint-specific pricing takes precedence over the model's base card. An unpriced override never falls back to a base price. This version qualifies native OpenAI-compatible chat formats; transformed native formats, request fees, modality pricing and unsupported modifiers are rejected.

Pins retain the model/provider/upstream identity, endpoint, pricing reference, effective date, source, catalog observation time and card SHA-256. Inputs are copied before use. The application owns the catalog's provenance and freshness; a saved eligibility flag is not current authorization. The server continues to enforce the proxy key's policies and budget.

Reservations use serialized request bytes plus the card's token overhead, capped by the declared input limits, and the requested output limit. They use the maximum input/cache and output rates across all declared service tiers and long-context cards. This intentionally permits an automatic tier selection without guessing its price. It can reserve more than the eventual estimate.

Estimates select the **reported** service tier and use total input tokens, including cached tokens, for the strict long-context threshold. They account for uncached input, cache reads, generic cache writes and output, then round the combined integer calculation once to microUSD. The output count includes reasoning tokens; reasoning is not charged a second time. OpenAI dated model identifiers are accepted only for the selected upstream name; other provider identities must match exactly.

Missing or unknown tier information on a tiered card, unknown served identities, inconsistent token counts, unqualified cache writes, nonzero media/prediction usage, unknown usage fields and 12-hour cache writes fail estimation. A card advertising a cache-write rate requires an explicit write count. The worker-group adapter retains the reservation and blocks further calls after such failures.

For Mistral chat responses, the transport preserves `usage.service_tier` as the served tier. Conflicting top-level and nested values are rejected. A reported `standard` tier uses the flat standard tariff when no tier cards are declared; `priority` requires a matching priced card. Other providers do not inherit this nested-field exception. See [Mistral's response schema](https://docs.mistral.ai/api/endpoint/chat).

Updating the parser does not release existing unknown reservations or replay their requests. Retained responses can be evaluated offline against the pinned catalog; any later accounting reconciliation must preserve the original ledger and receipt identity.

These values have `costBasis: 'gateway_client_estimate'`. They estimate published token tariffs; they do not reproduce policy-fixed charges, invoices or asynchronous server settlement. Request limits and a conservative estimate do not replace server budget enforcement.

Tests cover tier aliases, long-context boundaries, endpoint overrides, integer rounding, rejection cases, bundled model cards and worker-group accounting. Offline replay can qualify the calculations against retained responses; live gateway and billing qualification are separate checks.

## Native Anthropic Messages pricing

`createGatewayMessagesPricing` from `scripts/fusion-gateway-messages-pricing.mjs`
provides the same `quote`, `estimate`, `pins` and `costBasis` interface for one to
eight selected Anthropic models. It requires an eligible native
`/v1/native/anthropic/v1/messages` offer, a matching Messages protocol and a
catalog card with qualified Anthropic modifiers. Endpoint overrides remain
binding. This helper does not send requests or enable native Messages in the CLI.

Quotes require `requestFormat: 'anthropic.messages'` and
`requestMode: 'standard-global'`, plus serialized native `requestBytes`, `model`
and `maxCompletionTokens`. Callers must enforce that mode when preparing the
request. Reservations cover the full catalog input limit at the maximum input/cache-write
rate across ordinary and long-context pricing, regardless of serialized request
size. Native content can expand beyond its wire size (for example, URL-referenced
media). A byte-based discount needs a separately qualified text-only transport. Fast, regional and priority requests are outside this
contract, even if the catalog lists their multipliers.

Pass the original native `usage` object to `estimate`, along with the requested
`model`, exact served `reportedModel` and `metadata.provider: 'anthropic'`.
Usage must explicitly report `service_tier: 'standard'` and
`inference_geo: 'global'`; an optional `speed` must be `standard`. Missing mode
information retains the worker reservation rather than guessing a tariff.
Uncached input, cache reads and cache creations are separate buckets. Their sum
selects the strict long-context threshold and validates input limits. Cache
creations require consistent 5-minute/1-hour counts and a price for every positive
bucket. The combined integer cost is rounded once. Unknown usage fields,
iterations, positive server-tool usage and an unrecognized served model remain
unpriced. Output tokens already include thinking; no separate thinking charge
is added.

These are published-tariff client estimates, not invoice or server-settlement
receipts. The current helper is covered by offline contract tests; native
transport and mixed-provider live qualification remain separate work.
See [Anthropic's cache usage definitions](https://platform.claude.com/docs/en/build-with-claude/prompt-caching#tracking-cache-performance).
