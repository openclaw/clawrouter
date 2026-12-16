import { createHash } from 'node:crypto';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const count = value => Number.isSafeInteger(value) && value >= 0;
const token = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,256}$/.test(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const fail = code => { throw new Error(`gateway_messages_${code}`); };
const rateKeys = ['inputMicrosPerMillion', 'outputMicrosPerMillion', 'cachedInputMicrosPerMillion',
  'cacheWriteInputMicrosPerMillion', 'cacheWrite5mInputMicrosPerMillion', 'cacheWrite1hInputMicrosPerMillion'];
const route = '/v1/native/anthropic/v1/messages';
const mode = 'standard-global';

function rates(card) {
  if (!object(card) || !rateKeys.every((key, index) => index < 2 ? count(card[key]) : card[key] === null || count(card[key]))
    || card.cacheWriteInputMicrosPerMillion !== null) fail('pricing_unsupported');
}

function validate(price) {
  if (!keys(price, [...rateKeys, 'effectiveAt', 'source', 'maxInputTokens', 'maxRequestInputTokens',
    'defaultMaxOutputTokens', 'inputTokenOverhead', 'longContext', 'anthropicModifiers', 'unpricedCosts', 'settlementBasis'])
    || !Number.isFinite(Date.parse(price.effectiveAt)) || typeof price.source !== 'string' || !/^https:\/\//.test(price.source)
    || !count(price.maxInputTokens) || !price.maxInputTokens || !count(price.defaultMaxOutputTokens) || !price.defaultMaxOutputTokens
    || !count(price.inputTokenOverhead) || price.maxRequestInputTokens !== null && (!count(price.maxRequestInputTokens) || !price.maxRequestInputTokens)
    || price.unpricedCosts !== undefined && (!Array.isArray(price.unpricedCosts) || price.unpricedCosts.length)
    || price.settlementBasis !== undefined && price.settlementBasis !== 'published_upper_bound') fail('pricing_unsupported');
  rates(price);
  if (price.longContext !== null) {
    if (!keys(price.longContext, [...rateKeys, 'thresholdInputTokens']) || !count(price.longContext.thresholdInputTokens)
      || !price.longContext.thresholdInputTokens) fail('pricing_unsupported');
    rates(price.longContext);
  }
  const modifiers = price.anthropicModifiers;
  if (!keys(modifiers, ['checkedAt', 'sources', 'fastMultiplier', 'usMultiplier', 'serviceTiers'])
    || !Number.isFinite(Date.parse(modifiers.checkedAt)) || !Array.isArray(modifiers.sources) || !modifiers.sources.length
    || modifiers.sources.some(source => typeof source !== 'string' || !/^https:\/\//.test(source))
    || modifiers.fastMultiplier !== null && (!Number.isFinite(modifiers.fastMultiplier) || modifiers.fastMultiplier < 1)
    || modifiers.usMultiplier !== null && (!Number.isFinite(modifiers.usMultiplier) || modifiers.usMultiplier < 1)
    || !Array.isArray(modifiers.serviceTiers) || !modifiers.serviceTiers.includes('standard')
    || modifiers.serviceTiers.some(tier => !token(tier))) fail('pricing_unsupported');
}

function cost(parts) {
  const sum = parts.reduce((total, [tokens, rate]) => total + BigInt(tokens) * BigInt(rate), 0n);
  const rounded = (sum + 999999n) / 1000000n;
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) fail('pricing_overflow');
  return Number(rounded);
}

function usageCounts(usage) {
  if (!keys(usage, ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens',
    'cache_creation', 'service_tier', 'inference_geo', 'speed', 'server_tool_use'])
    || !count(usage.input_tokens) || !count(usage.output_tokens)
    || usage.service_tier !== 'standard' || usage.inference_geo !== 'global'
    || usage.speed !== undefined && usage.speed !== 'standard') fail('usage_unqualified');
  const read = usage.cache_read_input_tokens ?? 0, write = usage.cache_creation_input_tokens ?? 0;
  const creation = usage.cache_creation ?? {};
  if (!count(read) || !count(write) || !keys(creation, ['ephemeral_5m_input_tokens', 'ephemeral_1h_input_tokens'])) fail('usage_unqualified');
  const five = creation.ephemeral_5m_input_tokens ?? 0, hour = creation.ephemeral_1h_input_tokens ?? 0;
  const total = usage.input_tokens + read + write;
  if (!count(five) || !count(hour) || five + hour !== write || !count(total)) fail('usage_unqualified');
  if (usage.server_tool_use !== undefined && (!keys(usage.server_tool_use, ['web_search_requests', 'web_fetch_requests'])
    || Object.values(usage.server_tool_use).some(value => value !== 0))) fail('usage_unqualified');
  return { input: usage.input_tokens, output: usage.output_tokens, read, five, hour, total };
}

export function createGatewayMessagesPricing({ catalog, models }) {
  let snapshot;
  try { snapshot = structuredClone(catalog); } catch { fail('catalog_invalid'); }
  if (snapshot?.version !== 'clawrouter.client-catalog.v1' || !Number.isFinite(Date.parse(snapshot.observedAt))
    || snapshot.scope?.authType !== 'proxy_key' || !Array.isArray(snapshot.providers)
    || snapshot.providers.some(provider => !object(provider) || !Array.isArray(provider.models) || provider.models.some(model => !object(model)))
    || !Array.isArray(models) || !models.length || models.length > 8 || models.some(model => !token(model))
    || new Set(models).size !== models.length) fail('catalog_invalid');
  const selected = new Map();
  for (const id of models) {
    const matches = snapshot.providers.flatMap(provider => provider.models.filter(model => model.id === id).map(model => ({ provider, model })));
    if (matches.length !== 1) fail('catalog_model_ambiguous');
    const { provider, model } = matches[0];
    if (provider.id !== 'anthropic' || provider.allowed !== true || provider.executable !== true
      || !id.startsWith('anthropic/') || !token(model.upstream)) fail('catalog_model_unavailable');
    if (!Array.isArray(provider.offers) || !Array.isArray(provider.routes)) fail('catalog_offer_unqualified');
    const offers = provider.offers.filter(offer => offer?.modelId === id && offer.eligible === true && offer.route === route
      && offer.routeKind === 'native' && offer.transport === 'http');
    if (offers.length !== 1 || offers[0].endpoint !== 'messages' || offers[0].requestPricing != null) fail('catalog_offer_unqualified');
    const routes = provider.routes.filter(value => value?.endpoint === 'messages');
    if (routes.length !== 1 || routes[0].requestFormat !== 'anthropic.messages' || routes[0].responseFormat !== 'anthropic.messages'
      || !Array.isArray(routes[0].methods) || !routes[0].methods.includes('POST') || routes[0].requestPricing != null) fail('catalog_protocol_unqualified');
    const card = Object.hasOwn(model.endpointPricing ?? {}, 'messages') ? model.endpointPricing.messages : model;
    if (!token(card?.pricing_ref)) fail('pricing_missing');
    validate(card.pricing);
    const price = card.pricing;
    const pin = Object.freeze({ model: id, provider: provider.id, upstream: model.upstream, endpoint: 'messages', route,
      requestFormat: 'anthropic.messages', requestMode: mode, pricingRef: card.pricing_ref, effectiveAt: price.effectiveAt,
      source: price.source, catalogObservedAt: snapshot.observedAt, sha256: createHash('sha256').update(JSON.stringify(card)).digest('hex') });
    selected.set(id, { price, pin });
  }
  const entry = model => selected.get(model) ?? fail('model_unpinned');
  const limit = price => Math.min(price.maxInputTokens, price.maxRequestInputTokens ?? price.maxInputTokens);
  const quote = handle => {
    const { price } = entry(handle?.model);
    if (handle.requestFormat !== 'anthropic.messages' || handle.requestMode !== mode || !count(handle.requestBytes)
      || !count(handle.maxCompletionTokens) || !handle.maxCompletionTokens || handle.maxCompletionTokens > price.defaultMaxOutputTokens) fail('request_unqualified');
    const input = limit(price);
    const cards = [price, ...(price.longContext ? [price.longContext] : [])];
    const maxInput = Math.max(...cards.flatMap(card => rateKeys.filter(key => key !== 'outputMicrosPerMillion').map(key => card[key] ?? card.inputMicrosPerMillion)));
    return cost([[input, maxInput], [handle.maxCompletionTokens, Math.max(...cards.map(card => card.outputMicrosPerMillion))]]);
  };
  const estimate = receipt => {
    const { price, pin } = entry(receipt?.model);
    if (receipt.metadata?.provider !== 'anthropic' || receipt.reportedModel !== pin.upstream) fail('identity_unqualified');
    const used = usageCounts(receipt.usage);
    if (used.total > limit(price) || used.output > price.defaultMaxOutputTokens) fail('usage_unqualified');
    const card = price.longContext && used.total > price.longContext.thresholdInputTokens ? price.longContext : price;
    if (used.read && card.cachedInputMicrosPerMillion === null || used.five && card.cacheWrite5mInputMicrosPerMillion === null
      || used.hour && card.cacheWrite1hInputMicrosPerMillion === null) fail('usage_unqualified');
    return cost([[used.input, card.inputMicrosPerMillion], [used.output, card.outputMicrosPerMillion],
      [used.read, card.cachedInputMicrosPerMillion ?? 0], [used.five, card.cacheWrite5mInputMicrosPerMillion ?? 0],
      [used.hour, card.cacheWrite1hInputMicrosPerMillion ?? 0]]);
  };
  return Object.freeze({ quote, estimate, pins: Object.freeze([...selected.values()].map(value => value.pin)), costBasis: 'gateway_client_estimate' });
}
