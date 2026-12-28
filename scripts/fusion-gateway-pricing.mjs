import { createHash } from 'node:crypto';
import providerSnapshot from '../worker/generated/provider-snapshot.json' with { type: 'json' };

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const token = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,256}$/.test(value);
const rateKeys = ['inputMicrosPerMillion', 'outputMicrosPerMillion', 'cachedInputMicrosPerMillion',
  'cacheWriteInputMicrosPerMillion', 'cacheWrite5mInputMicrosPerMillion', 'cacheWrite1hInputMicrosPerMillion'];
const timingKeys = ['queue_time', 'prompt_time', 'completion_time', 'total_time'];
const priceKeys = [...rateKeys, 'effectiveAt', 'checkedAt', 'source', 'maxInputTokens', 'maxRequestInputTokens',
  'defaultMaxOutputTokens', 'inputTokenOverhead', 'longContext', 'serviceTiers', 'unpricedCosts', 'settlementBasis', 'autoServiceTier'];
const fail = code => { throw new Error(code); };
const knownKeys = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

function rates(card) {
  if (!object(card) || !rateKeys.every((key, i) => i < 2 ? count(card[key]) : card[key] === null || count(card[key]))) {
    fail('gateway_pricing_invalid');
  }
  return card;
}

function longContext(card) {
  if (card === null) return;
  if (!knownKeys(card, [...rateKeys, 'thresholdInputTokens']) || !count(card.thresholdInputTokens)
    || card.thresholdInputTokens === 0) fail('gateway_pricing_invalid');
  rates(card);
}

function validatePricing(price) {
  if (!knownKeys(price, priceKeys) || typeof price.effectiveAt !== 'string' || !Number.isFinite(Date.parse(price.effectiveAt))
    || price.checkedAt !== undefined && !date(price.checkedAt)
    || typeof price.source !== 'string' || !/^https:\/\//.test(price.source)
    || !count(price.maxInputTokens) || !price.maxInputTokens || !count(price.defaultMaxOutputTokens)
    || !price.defaultMaxOutputTokens || !count(price.inputTokenOverhead)
    || price.maxRequestInputTokens !== null && (!count(price.maxRequestInputTokens) || !price.maxRequestInputTokens)
    || price.unpricedCosts !== undefined && (!Array.isArray(price.unpricedCosts) || price.unpricedCosts.length)
    || price.settlementBasis !== undefined && price.settlementBasis !== 'published_upper_bound'
    || price.autoServiceTier !== undefined && (price.autoServiceTier !== 'unpriced' || !price.serviceTiers?.length)) {
    fail('gateway_pricing_unsupported');
  }
  rates(price); longContext(price.longContext);
  if (price.serviceTiers === undefined) return;
  if (!Array.isArray(price.serviceTiers)) fail('gateway_pricing_invalid');
  const labels = new Set();
  for (const card of price.serviceTiers) {
    if (!knownKeys(card, [...rateKeys, 'id', 'aliases', 'explicitOnly', 'maxInputTokens', 'longContext']) || !token(card.id)
      || card.explicitOnly !== undefined && (card.explicitOnly !== true || card.id !== 'ultrafast')
      || !Array.isArray(card.aliases) || card.aliases.some(alias => !token(alias))
      || card.maxInputTokens !== null && (!count(card.maxInputTokens) || !card.maxInputTokens)) fail('gateway_pricing_invalid');
    for (const label of [card.id, ...card.aliases]) {
      if (label === 'auto' || labels.has(label)) fail('gateway_pricing_ambiguous_tier');
      labels.add(label);
    }
    rates(card); longContext(card.longContext);
  }
}

// Integer arithmetic keeps token-rate products exact, including above 2^53.
function cost(parts) {
  const sum = parts.reduce((total, [tokens, rate]) => total + BigInt(tokens) * BigInt(rate), 0n);
  const rounded = (sum + 999999n) / 1000000n;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) fail('gateway_pricing_overflow');
  return Number(rounded);
}

function usageCounts(usage, provider) {
  if (!knownKeys(usage, ['prompt_tokens', 'completion_tokens', 'total_tokens', 'prompt_tokens_details', 'completion_tokens_details', ...timingKeys,
    ...(provider === 'deepseek' ? ['prompt_cache_hit_tokens', 'prompt_cache_miss_tokens'] : []),
    ...(provider === 'mistral' ? ['service_tier'] : [])])
    || !count(usage.prompt_tokens) || !count(usage.completion_tokens) || !count(usage.total_tokens)
    || usage.total_tokens !== usage.prompt_tokens + usage.completion_tokens
    || timingKeys.some(key => Object.hasOwn(usage, key) && (!Number.isFinite(usage[key]) || usage[key] < 0))) {
    fail('gateway_pricing_usage_unqualified');
  }
  // Provider durations are metadata, not additional billable quantities.
  const input = usage.prompt_tokens_details ?? {}, output = usage.completion_tokens_details ?? {};
  if (!knownKeys(input, ['cached_tokens', 'cache_write_tokens', 'cache_write_tokens_details', 'audio_tokens', 'image_tokens', 'text_tokens'])
    || !knownKeys(output, ['reasoning_tokens', 'audio_tokens', 'image_tokens', 'text_tokens', 'accepted_prediction_tokens', 'rejected_prediction_tokens'])) {
    fail('gateway_pricing_usage_unqualified');
  }
  for (const details of [input, output]) {
    for (const [key, value] of Object.entries(details)) {
      if (key !== 'cache_write_tokens_details' && !count(value)) fail('gateway_pricing_usage_unqualified');
    }
  }
  if ((input.audio_tokens ?? 0) || (input.image_tokens ?? 0) || (output.audio_tokens ?? 0)
    || (output.image_tokens ?? 0) || (output.accepted_prediction_tokens ?? 0) || (output.rejected_prediction_tokens ?? 0)) {
    fail('gateway_pricing_usage_unqualified');
  }
  const cacheAliases = provider === 'deepseek' && (Object.hasOwn(usage, 'prompt_cache_hit_tokens') || Object.hasOwn(usage, 'prompt_cache_miss_tokens'));
  const hit = cacheAliases ? usage.prompt_cache_hit_tokens : undefined, miss = cacheAliases ? usage.prompt_cache_miss_tokens : undefined;
  const reportedCached = input.cached_tokens;
  if (cacheAliases && (!count(hit) || !count(miss) || hit + miss !== usage.prompt_tokens
    || reportedCached !== undefined && reportedCached !== hit)) fail('gateway_pricing_usage_unqualified');
  const cached = cacheAliases ? hit : reportedCached ?? 0, write = input.cache_write_tokens ?? 0;
  if (cached + write > usage.prompt_tokens || (output.reasoning_tokens ?? 0) > usage.completion_tokens
    || (input.text_tokens ?? 0) > usage.prompt_tokens || (output.text_tokens ?? 0) > usage.completion_tokens) {
    fail('gateway_pricing_usage_unqualified');
  }
  const ttl = input.cache_write_tokens_details;
  if (ttl !== undefined && (!knownKeys(ttl, ['ttl_12h_tokens', 'ttl_30m_tokens'])
    || Object.values(ttl).some(value => !count(value)) || (ttl.ttl_12h_tokens ?? 0)
    || (ttl.ttl_30m_tokens ?? 0) !== input.cache_write_tokens)) fail('gateway_pricing_usage_unqualified');
  return { input: usage.prompt_tokens, output: usage.completion_tokens, cached, write,
    writesReported: input.cache_write_tokens !== undefined };
}

// Older catalogs omit the endpoint's wire limit. Only the wire contract can
// come from the bundled endpoint; eligibility and pricing still come from the caller.
function bundledOutputTokenLimit(providerId, endpointId) {
  const provider = providerSnapshot.providers.find(item => item.id === providerId);
  const endpoint = provider?.endpoints.find(item => item.id === endpointId);
  if (endpoint?.request_format === 'openai.chat_completions'
    && endpoint.response_format === 'openai.chat_completions' && endpoint.methods.includes('POST')) {
    return endpoint.outputTokenLimit;
  }
}

/** Pin selected, eligible ordinary chat offers from a caller-supplied catalog.
 * These are published-tariff client estimates, never server settlement receipts. */
export function createGatewayCatalogPricing({ catalog, models }) {
  let snapshot;
  try { snapshot = structuredClone(catalog); } catch { fail('gateway_catalog_invalid'); }
  if (snapshot?.version !== 'clawrouter.client-catalog.v1' || typeof snapshot.observedAt !== 'string'
    || !Number.isFinite(Date.parse(snapshot.observedAt))
    || snapshot.scope?.authType !== 'proxy_key' || !Array.isArray(snapshot.providers)
    || snapshot.providers.some(provider => !object(provider) || !Array.isArray(provider.models)
      || provider.models.some(model => !object(model)))
    || !Array.isArray(models) || !models.length || models.length > 8 || models.some(model => !token(model))
    || new Set(models).size !== models.length) fail('gateway_catalog_invalid');
  const selected = new Map();
  for (const id of models) {
    const matches = snapshot.providers.flatMap(provider => (provider.models ?? []).filter(model => model.id === id)
      .map(model => ({ provider, model })));
    if (matches.length !== 1) fail('gateway_catalog_model_ambiguous');
    const { provider, model } = matches[0];
    if (provider.allowed !== true || provider.executable !== true || !token(provider.id) || provider.id === 'clawrouter'
      || !id.startsWith(provider.id + '/') || !token(model.upstream)) fail('gateway_catalog_model_unavailable');
    if (!Array.isArray(provider.offers) || !Array.isArray(provider.routes)) fail('gateway_catalog_offer_unqualified');
    const offers = provider.offers.filter(offer => offer?.modelId === id && offer.eligible === true
      && offer.route === '/v1/chat/completions' && offer.transport === 'http' && offer.routeKind === 'unified');
    const endpoints = [...new Set(offers.map(offer => offer.endpoint))];
    if (endpoints.length !== 1 || !token(endpoints[0]) || offers.some(offer => offer.requestPricing != null)) {
      fail('gateway_catalog_offer_unqualified');
    }
    const routes = provider.routes.filter(route => route?.endpoint === endpoints[0]);
    if (routes.length !== 1 || routes[0].requestFormat !== 'openai.chat_completions'
      || routes[0].responseFormat !== 'openai.chat_completions' || !Array.isArray(routes[0].methods)
      || !routes[0].methods.includes('POST') || routes[0].requestPricing != null) {
      fail('gateway_catalog_protocol_unqualified');
    }
    const declaredLimit = routes[0].outputTokenLimit;
    const limit = declaredLimit === undefined ? bundledOutputTokenLimit(provider.id, endpoints[0]) : declaredLimit;
    if (limit !== undefined && (!object(limit) || !['max_tokens', 'max_completion_tokens'].includes(limit.field)
      || !Number.isSafeInteger(limit.minimum) || limit.minimum < 1
      || !Number.isSafeInteger(limit.maximum) || limit.maximum < limit.minimum)) {
      fail('gateway_catalog_protocol_unqualified');
    }
    const card = Object.hasOwn(model.endpointPricing ?? {}, endpoints[0]) ? model.endpointPricing[endpoints[0]] : model;
    if (!token(card?.pricing_ref)) fail('gateway_pricing_missing');
    validatePricing(card.pricing);
    let price = card.pricing;
    if (card === model && model.explicitServiceTierPricing !== undefined) {
      const extra = model.explicitServiceTierPricing;
      if (!Array.isArray(extra) || !extra.length || !price.serviceTiers?.length || extra.some(tier => tier?.explicitOnly !== true)) fail('gateway_pricing_invalid');
      price = { ...price, serviceTiers: [...price.serviceTiers, ...extra] };
      validatePricing(price);
    }
    const pin = Object.freeze({ model: id, provider: provider.id, upstream: model.upstream, endpoint: endpoints[0],
      ...(limit ? { outputTokenLimit: Object.freeze({ field: limit.field, minimum: limit.minimum, maximum: limit.maximum }),
        outputTokenLimitSource: declaredLimit === undefined ? 'bundled' : 'catalog' } : {}),
      pricingRef: card.pricing_ref, effectiveAt: price.effectiveAt, source: price.source,
      catalogObservedAt: snapshot.observedAt, sha256: createHash('sha256').update(JSON.stringify(card)).digest('hex') });
    selected.set(id, { price, pin, supportedReasoningEfforts: model.supportedReasoningEfforts });
  }
  const entry = model => selected.get(model) ?? fail('gateway_pricing_model_unpinned');
  const quote = handle => {
    const { price, pin, supportedReasoningEfforts } = entry(handle?.model);
    if (handle.reasoningEffort !== undefined && supportedReasoningEfforts !== undefined
      && (!Array.isArray(supportedReasoningEfforts) || !supportedReasoningEfforts.includes(handle.reasoningEffort))) {
      fail('gateway_pricing_reasoning_effort_unqualified');
    }
    const limit = pin.outputTokenLimit;
    if (limit && (handle.outputTokenField !== limit.field || handle.maxCompletionTokens < limit.minimum
      || handle.maxCompletionTokens > limit.maximum)) fail('gateway_pricing_request_unqualified');
    if (!count(handle.requestBytes) || !count(handle.maxCompletionTokens) || !handle.maxCompletionTokens
      || handle.maxCompletionTokens > price.defaultMaxOutputTokens) fail('gateway_pricing_request_unqualified');
    const input = Math.min(price.maxRequestInputTokens ?? price.maxInputTokens,
      price.maxInputTokens, Math.min(Number.MAX_SAFE_INTEGER, handle.requestBytes + price.inputTokenOverhead));
    const cards = (price.serviceTiers?.length ? price.serviceTiers.filter(card => !card.explicitOnly) : [price]).flatMap(card => [card, ...(card.longContext ? [card.longContext] : [])]);
    if (!cards.length) fail('gateway_pricing_invalid');
    const maxInput = Math.max(...cards.flatMap(card => rateKeys.filter(key => key !== 'outputMicrosPerMillion')
      .map(key => card[key] ?? card.inputMicrosPerMillion)));
    const maxOutput = Math.max(...cards.map(card => card.outputMicrosPerMillion));
    return cost([[input, maxInput], [handle.maxCompletionTokens, maxOutput]]);
  };
  const estimate = receipt => {
    const { price, pin } = entry(receipt?.model);
    const reported = receipt.reportedModel;
    const dated = pin.provider === 'openai' && typeof reported === 'string' && reported.startsWith(pin.upstream + '-')
      && /^\d{4}-?\d{2}-?\d{2}$/.test(reported.slice(pin.upstream.length + 1));
    if (receipt.metadata?.provider !== pin.provider || reported !== pin.upstream && !dated) fail('gateway_pricing_identity_unqualified');
    if (pin.provider === 'mistral' && Object.hasOwn(receipt.usage ?? {}, 'service_tier')
      && (!['standard', 'priority'].includes(receipt.usage.service_tier) || receipt.usage.service_tier !== receipt.serviceTier)) {
      fail('gateway_pricing_tier_unqualified');
    }
    const used = usageCounts(receipt.usage, pin.provider);
    if (used.input > Math.min(price.maxRequestInputTokens ?? price.maxInputTokens, price.maxInputTokens)
      || used.output > price.defaultMaxOutputTokens) fail('gateway_pricing_usage_unqualified');
    const hasTiers = Boolean(price.serviceTiers?.length);
    const tier = price.serviceTiers?.find(card => card.id === receipt.serviceTier || card.aliases.includes(receipt.serviceTier));
    const flatStandard = pin.provider === 'mistral' && receipt.serviceTier === 'standard';
    if (hasTiers && !tier || !hasTiers && receipt.serviceTier != null && receipt.serviceTier !== 'default' && !flatStandard) {
      fail('gateway_pricing_tier_unqualified');
    }
    const card = tier ?? price;
    if (tier?.maxInputTokens != null && used.input > tier.maxInputTokens) fail('gateway_pricing_tier_unqualified');
    const rate = card.longContext && used.input > card.longContext.thresholdInputTokens ? card.longContext : card;
    if (!used.writesReported && rate.cacheWriteInputMicrosPerMillion != null
      || used.write && rate.cacheWriteInputMicrosPerMillion == null) fail('gateway_pricing_usage_unqualified');
    return cost([[used.input - used.cached - used.write, rate.inputMicrosPerMillion],
      [used.cached, rate.cachedInputMicrosPerMillion ?? rate.inputMicrosPerMillion],
      [used.write, rate.cacheWriteInputMicrosPerMillion ?? rate.inputMicrosPerMillion],
      [used.output, rate.outputMicrosPerMillion]]);
  };
  return Object.freeze({ quote, estimate, pins: Object.freeze([...selected.values()].map(({ pin }) => pin)),
    costBasis: 'gateway_client_estimate' });
}
