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

These values have `costBasis: 'gateway_client_estimate'`. They estimate published token tariffs; they do not reproduce policy-fixed charges, invoices or asynchronous server settlement. Request limits and a conservative estimate do not replace server budget enforcement.

Tests cover tier aliases, long-context boundaries, endpoint overrides, integer rounding, rejection cases, bundled model cards and worker-group accounting. Offline replay can qualify the calculations against retained responses; live gateway and billing qualification are separate checks.
