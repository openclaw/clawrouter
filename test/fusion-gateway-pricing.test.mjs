import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createGatewayCatalogPricing } from '../scripts/fusion-gateway-pricing.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { createGatewayWorkerInvoker } from '../scripts/fusion-gateway-workers.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';

const base = (multiplier = 1) => ({ inputMicrosPerMillion: 1000000 * multiplier, outputMicrosPerMillion: 2000000 * multiplier,
  cachedInputMicrosPerMillion: 100000 * multiplier, cacheWriteInputMicrosPerMillion: 1250000 * multiplier,
  cacheWrite5mInputMicrosPerMillion: null, cacheWrite1hInputMicrosPerMillion: null });
const long = (multiplier = 1) => ({ ...base(3 * multiplier), outputMicrosPerMillion: 4000000 * multiplier, thresholdInputTokens: 100 });
const pricing = () => ({ ...base(), effectiveAt: '2026-10-18', source: 'https://provider.example/pricing', maxInputTokens: 1000,
  maxRequestInputTokens: null, defaultMaxOutputTokens: 200, inputTokenOverhead: 10, longContext: long(),
  serviceTiers: [{ ...base(), id: 'default', aliases: [], maxInputTokens: null, longContext: long() },
    { ...base(2), id: 'priority', aliases: ['fast'], maxInputTokens: null, longContext: long(2) }] });
const catalog = () => ({ version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z',
  scope: { authType: 'proxy_key' }, providers: [{ id: 'example', allowed: true, executable: true,
    models: [{ id: 'example/model', upstream: 'model', pricing_ref: 'model-v1', pricing: pricing() }],
    routes: [{ endpoint: 'chat', methods: ['POST'], requestFormat: 'openai.chat_completions', responseFormat: 'openai.chat_completions' }],
    offers: [{ modelId: 'example/model', endpoint: 'chat', route: '/v1/chat/completions', routeKind: 'unified', transport: 'http', eligible: true }] }] });
const pin = value => createGatewayCatalogPricing({ catalog: value ?? catalog(), models: ['example/model'] });
const receipt = (input = 80, output = 20, cached = 10, write = 4) => ({ model: 'example/model', reportedModel: 'model', serviceTier: 'default',
  metadata: { provider: 'example' }, usage: { prompt_tokens: input, completion_tokens: output, total_tokens: input + output,
    prompt_tokens_details: { cached_tokens: cached, cache_write_tokens: write }, completion_tokens_details: { reasoning_tokens: 5 } } });

test('pins eligible chat pricing and snapshots provenance without retaining caller mutations', () => {
  const source = catalog(), estimator = pin(source);
  source.providers[0].models[0].pricing.serviceTiers[0].inputMicrosPerMillion = 0;
  assert.equal(estimator.estimate(receipt()), 112);
  assert.equal(estimator.costBasis, 'gateway_client_estimate');
  assert.equal(estimator.pins[0].pricingRef, 'model-v1');
  assert.match(estimator.pins[0].sha256, /^[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(estimator.pins) && Object.isFrozen(estimator.pins[0]));
});

test('reserves every declared tier, context and cache rate before the served tier is known', () => {
  const estimator = pin();
  assert.equal(estimator.quote({ model: 'example/model', requestBytes: 200, maxCompletionTokens: 30 }), 1815);
  for (const tier of ['default', 'priority', 'fast']) {
    for (const input of [0, 100, 101, 1000]) {
      const used = receipt(input, 20, Math.min(10, input), 0); used.serviceTier = tier;
      assert.ok(estimator.estimate(used) <= estimator.quote({ model: 'example/model', requestBytes: 1000, maxCompletionTokens: 20 }));
    }
  }
});

test('requires the serialized field and cap to match the selected chat endpoint', () => {
  const source = catalog(), route = source.providers[0].routes[0];
  route.outputTokenLimit = { field: 'max_tokens', minimum: 10, maximum: 30 };
  const estimator = pin(source);
  const handle = { model: 'example/model', requestBytes: 100, maxCompletionTokens: 30, outputTokenField: 'max_tokens' };
  assert.ok(estimator.quote(handle) > 0);
  assert.ok(estimator.quote({ ...handle, maxCompletionTokens: 10 }) > 0);
  for (const changes of [{ maxCompletionTokens: 9 }, { maxCompletionTokens: 31 },
    { outputTokenField: 'max_completion_tokens' }, { outputTokenField: undefined }]) {
    assert.throws(() => estimator.quote({ ...handle, ...changes }), /gateway_pricing_request_unqualified/);
  }
  for (const invalid of [null, { ...route.outputTokenLimit, field: 'max_output_tokens' },
    { ...route.outputTokenLimit, minimum: 0 }, { ...route.outputTokenLimit, maximum: 5 }]) {
    route.outputTokenLimit = invalid;
    assert.throws(() => pin(source), /gateway_catalog_protocol_unqualified/);
  }
});

test('qualifies an old catalog against the same bundled chat endpoint before reservation', () => {
  const source = catalog(), provider = source.providers[0], route = provider.routes[0];
  const model = 'deepseek/deepseek-v4-pro';
  provider.id = 'deepseek';
  Object.assign(provider.models[0], { id: model, upstream: 'deepseek-v4-pro' });
  Object.assign(provider.offers[0], { modelId: model, endpoint: 'chat_completions' });
  route.endpoint = 'chat_completions';
  const price = () => createGatewayCatalogPricing({ catalog: source, models: [model] });
  const legacy = price();
  const handle = { model, requestBytes: 100, maxCompletionTokens: 30, outputTokenField: 'max_completion_tokens' };
  assert.equal(legacy.pins[0].outputTokenLimitSource, 'bundled');
  assert.equal(legacy.pins[0].outputTokenLimit.field, 'max_tokens');
  assert.throws(() => legacy.quote(handle), /gateway_pricing_request_unqualified/);
  assert.ok(legacy.quote({ ...handle, outputTokenField: 'max_tokens' }) > 0);

  route.outputTokenLimit = { field: 'max_completion_tokens', minimum: 2, maximum: 32 };
  assert.equal(price().pins[0].outputTokenLimitSource, 'catalog');
  assert.ok(price().quote(handle) > 0);
  route.outputTokenLimit = null;
  assert.throws(price, /gateway_catalog_protocol_unqualified/);
  delete route.outputTokenLimit;
  provider.offers[0].endpoint = route.endpoint = 'other_chat';
  assert.equal(price().pins[0].outputTokenLimit, undefined);
});

test('uses the reported tier and exact long-context boundary, including cached input', () => {
  const estimator = pin();
  assert.equal(estimator.estimate(receipt(100, 20, 1, 0)), 140);
  assert.equal(estimator.estimate(receipt(101, 20, 1, 0)), 381);
  assert.equal(estimator.estimate({ ...receipt(), serviceTier: 'fast' }), 224);
  assert.throws(() => estimator.estimate({ ...receipt(), serviceTier: null }), /tier_unqualified/);
  assert.throws(() => estimator.estimate({ ...receipt(), serviceTier: 'auto' }), /tier_unqualified/);
});

test('endpoint overrides win without silently falling back when an override is unpriced', () => {
  const source = catalog(), model = source.providers[0].models[0];
  model.endpointPricing = { chat: { pricing_ref: 'chat-v2', pricing: pricing() } };
  model.pricing = null;
  assert.equal(pin(source).pins[0].pricingRef, 'chat-v2');
  model.endpointPricing.chat.pricing = null;
  assert.throws(() => pin(source), /pricing_unsupported/);
});

test('declines missing or ambiguous models, offers, protocols and request fees', () => {
  const mutations = [
    c => { c.providers[0].models = []; },
    c => { c.providers.push(structuredClone(c.providers[0])); },
    c => { c.providers[0].allowed = false; },
    c => { c.providers[0].offers[0].eligible = false; },
    c => { c.providers[0].offers[0].routeKind = 'native'; },
    c => { c.providers[0].offers.push({ ...c.providers[0].offers[0], endpoint: 'other' }); },
    c => { c.providers[0].offers[0].requestPricing = { unit: 'request' }; },
    c => { c.providers[0].routes[0].requestPricing = { unit: 'request' }; },
    c => { c.providers[0].routes[0].requestFormat = 'llm.messages'; },
    c => { c.scope.authType = 'access'; },
  ];
  for (const mutate of mutations) { const source = catalog(); mutate(source); assert.throws(() => pin(source), /gateway_/); }
});

test('rejects unsupported prices, invalid integer rates and ambiguous tier aliases', () => {
  const mutations = [
    p => { p.unit = 'image_token'; }, p => { p.unpricedCosts = ['request_fee']; },
    p => { p.anthropicModifiers = {}; }, p => { p.outputMicrosPerMillion = 0.5; },
    p => { p.serviceTiers[0].aliases = ['priority']; }, p => { p.longContext.thresholdInputTokens = 0; },
    p => { p.serviceTiers[0].cachedInputMicrosPerMillion = undefined; },
  ];
  for (const mutate of mutations) {
    const source = catalog(); mutate(source.providers[0].models[0].pricing);
    assert.throws(() => pin(source), /gateway_pricing_/);
  }
});

test('accepts catalog provenance dates without changing tariff arithmetic', () => {
  const source = catalog();
  source.providers[0].models[0].pricing.checkedAt = '2024-02-29';
  const estimator = pin(source);
  assert.equal(estimator.estimate(receipt()), 112);
  assert.notEqual(estimator.pins[0].sha256, pin().pins[0].sha256);
  source.providers[0].models[0].pricing.checkedAt = '2025-01-01';
  assert.notEqual(estimator.pins[0].sha256, pin(source).pins[0].sha256);
});

test('rejects malformed provenance dates and automatic-tier declarations', () => {
  for (const value of [null, 20260101, '', '2025-02-29', '2026-13-01', '2026-04-31', '2026-01-01T00:00:00Z']) {
    const source = catalog(); source.providers[0].models[0].pricing.checkedAt = value;
    assert.throws(() => pin(source), /pricing_unsupported/);
  }
  for (const value of [null, false, '', 'default', {}]) {
    const source = catalog(); source.providers[0].models[0].pricing.autoServiceTier = value;
    assert.throws(() => pin(source), /pricing_unsupported/);
  }
  for (const value of [undefined, []]) {
    const source = catalog(); Object.assign(source.providers[0].models[0].pricing, { autoServiceTier: 'unpriced', serviceTiers: value });
    assert.throws(() => pin(source), /pricing_unsupported/);
  }
  for (const alias of [false, true]) {
    const source = catalog(), tier = source.providers[0].models[0].pricing.serviceTiers[0];
    if (alias) tier.aliases.push('auto'); else tier.id = 'auto';
    assert.throws(() => pin(source), /pricing_ambiguous_tier/);
  }
});

test('prices bundled Groq and historical Fireworks cards while declining automatic or unknown served tiers', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../worker/generated/provider-snapshot.json', import.meta.url)));
  for (const [providerId, modelId, tiers] of [
    ['groq', 'groq/gpt-oss-20b', ['default', 'on_demand', 'flex']],
    ['fireworks', 'fireworks/gpt-oss-120b', ['default', 'priority']],
  ]) {
    const source = catalog(), provider = snapshot.providers.find(p => p.id === providerId);
    source.providers[0].id = providerId;
    source.providers[0].models = provider.models.filter(model => model.id === modelId);
    source.providers[0].offers[0].modelId = modelId;
    if (providerId === 'fireworks') {
      // Even a stale eligible offer cannot price the current stopped card.
      assert.throws(() => createGatewayCatalogPricing({ catalog: source, models: [modelId] }), /gateway_pricing_missing/);
      source.providers[0].models = [JSON.parse(await readFile(new URL('./fixtures/fusion/fireworks-gpt-oss-120b-pricing-20261103.json', import.meta.url)))];
    }
    const estimator = createGatewayCatalogPricing({ catalog: source, models: [modelId] });
    const used = { ...receipt(100, 20, 10, 0), model: modelId,
      reportedModel: source.providers[0].models[0].upstream, metadata: { provider: providerId } };
    for (const tier of tiers) {
      const amount = estimator.estimate({ ...used, serviceTier: tier });
      assert.ok(amount > 0);
      assert.ok(amount <= estimator.quote({ model: modelId, requestBytes: 1000, maxCompletionTokens: 20 }));
    }
    for (const tier of ['auto', 'unknown', null]) assert.throws(() => estimator.estimate({ ...used, serviceTier: tier }), /tier_unqualified/);
  }
});

test('never prices an unknown served identity or exceeds a tier context limit', () => {
  const source = catalog(); source.providers[0].models[0].pricing.serviceTiers[1].maxInputTokens = 50;
  const estimator = pin(source);
  for (const value of [{ ...receipt(), reportedModel: 'other' }, { ...receipt(), metadata: { provider: 'other' } },
    { ...receipt(), serviceTier: 'fast' }]) assert.throws(() => estimator.estimate(value), /unqualified/);
  assert.throws(() => estimator.quote({ model: 'example/model', requestBytes: 200, maxCompletionTokens: 201 }), /request_unqualified/);
});

test('requires cache-write evidence and rejects unsupported usage rather than making it free', () => {
  const estimator = pin();
  const mutations = [
    r => { delete r.usage.prompt_tokens_details.cache_write_tokens; },
    r => { r.usage.prompt_tokens_details.audio_tokens = 1; },
    r => { r.usage.completion_tokens_details.accepted_prediction_tokens = 1; },
    r => { r.usage.prompt_tokens_details.cache_write_tokens_details = { ttl_12h_tokens: 4, ttl_30m_tokens: 0 }; },
    r => { r.usage.prompt_tokens_details.cache_write_tokens_details = { ttl_30m_tokens: 3 }; },
    r => { r.usage.prompt_tokens_details.cached_tokens = 80; },
    r => { r.usage.total_tokens = 0; }, r => { r.usage.cost = 0.01; },
  ];
  for (const mutate of mutations) { const used = receipt(); mutate(used); assert.throws(() => estimator.estimate(used), /usage_unqualified/); }
  const valid = receipt(); valid.usage.prompt_tokens_details.cache_write_tokens_details = { ttl_12h_tokens: 0, ttl_30m_tokens: 4 };
  assert.equal(estimator.estimate(valid), 112);
});

test('accepts finite provider timing metadata without changing token costs', () => {
  const estimator = pin(), used = receipt();
  Object.assign(used.usage, { queue_time: 0.15, prompt_time: 0.018, completion_time: 0.068, total_time: 0.086 });
  assert.equal(estimator.estimate(used), 112);
  for (const key of ['queue_time', 'prompt_time', 'completion_time', 'total_time']) {
    assert.equal(estimator.estimate({ ...receipt(), usage: { ...receipt().usage, [key]: 0 } }), 112);
    for (const invalid of [-1, NaN, Infinity, null, '0.1', false]) {
      const value = receipt(); value.usage[key] = invalid;
      assert.throws(() => estimator.estimate(value), /usage_unqualified/);
    }
  }
  for (const key of ['elapsed', 'latency', 'total_cost', 'queue_cost']) {
    const value = receipt(); value.usage[key] = 0;
    assert.throws(() => estimator.estimate(value), /usage_unqualified/);
  }
});

test('prices recorded-shaped Groq usage including durations', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../worker/generated/provider-snapshot.json', import.meta.url)));
  const source = catalog(), provider = source.providers[0];
  provider.id = 'groq';
  provider.models = snapshot.providers.find(p => p.id === 'groq').models.filter(m => m.id === 'groq/gpt-oss-20b');
  provider.offers[0].modelId = 'groq/gpt-oss-20b';
  const estimator = createGatewayCatalogPricing({ catalog: source, models: ['groq/gpt-oss-20b'] });
  const used = { model: 'groq/gpt-oss-20b', reportedModel: 'openai/gpt-oss-20b', serviceTier: 'on_demand',
    metadata: { provider: 'groq' }, usage: { queue_time: 0.15773976, prompt_tokens: 278, prompt_time: 0.01869277,
      completion_tokens: 62, completion_time: 0.068450217, total_tokens: 340, total_time: 0.087142987,
      completion_tokens_details: { reasoning_tokens: 22 } } };
  assert.equal(estimator.estimate(used), 40);
});

test('supports explicit flat cards without guessing an unlisted premium tier', () => {
  for (const tiers of [undefined, []]) {
    const source = catalog(); source.providers[0].models[0].pricing.serviceTiers = tiers;
    const estimator = pin(source);
    assert.equal(estimator.estimate({ ...receipt(), serviceTier: null }), 112);
    assert.throws(() => estimator.estimate({ ...receipt(), serviceTier: 'priority' }), /tier_unqualified/);
    assert.ok(estimator.quote({ model: 'example/model', requestBytes: 200, maxCompletionTokens: 30 }) > 0);
  }
});

test('rounds a combined integer sum exactly even when intermediate products exceed 2^53', () => {
  const source = catalog(), price = source.providers[0].models[0].pricing;
  Object.assign(price, { inputMicrosPerMillion: 123456789, outputMicrosPerMillion: 987654321,
    maxInputTokens: 100000000, serviceTiers: undefined, longContext: null });
  const used = receipt(99999999, 20, 0, 0);
  assert.equal(pin(source).estimate(used), Number((99999999n * 123456789n + 20n * 987654321n + 999999n) / 1000000n));
});

test('rejects costs that cannot be represented as safe microUSD integers', () => {
  const source = catalog(), price = source.providers[0].models[0].pricing;
  Object.assign(price, { inputMicrosPerMillion: Number.MAX_SAFE_INTEGER,
    maxInputTokens: Number.MAX_SAFE_INTEGER, serviceTiers: undefined, longContext: null });
  assert.throws(() => pin(source).estimate(receipt(Number.MAX_SAFE_INTEGER - 1000, 20, 0, 0)), /pricing_overflow/);
});

test('prices the bundled Luna and Sol cards against recorded-shaped usage', async () => {
  const snapshot = JSON.parse(await readFile(new URL('../worker/generated/provider-snapshot.json', import.meta.url)));
  const source = catalog(), provider = snapshot.providers.find(p => p.id === 'openai');
  source.providers[0].id = 'openai';
  source.providers[0].models = provider.models.filter(model => ['openai/gpt-6-luna', 'openai/gpt-6.1-sol'].includes(model.id));
  source.providers[0].offers = source.providers[0].models.map(model => ({ ...source.providers[0].offers[0], modelId: model.id }));
  const estimator = createGatewayCatalogPricing({ catalog: source, models: source.providers[0].models.map(model => model.id) });
  const usage = { prompt_tokens: 7036, completion_tokens: 1465, total_tokens: 8501,
    prompt_tokens_details: { cached_tokens: 7033, cache_write_tokens: 0,
      cache_write_tokens_details: { ttl_12h_tokens: 0, ttl_30m_tokens: 0 } }, completion_tokens_details: { reasoning_tokens: 1399 } };
  assert.equal(estimator.estimate({ model: 'openai/gpt-6-luna', reportedModel: 'gpt-6-luna-2026-09-25',
    serviceTier: 'default', usage, metadata: { provider: 'openai' } }), 804);
  assert.ok(estimator.quote({ model: 'openai/gpt-6.1-sol', requestBytes: 15000, maxCompletionTokens: 8192 }) > 804);
});

for (const unrecognized of ['unlisted', 'auto']) test(`holds an unrecognized served tier in group accounting: ${unrecognized}`, async () => {
  const source = catalog(); source.providers[0].models[0].pricing.autoServiceTier = 'unpriced';
  const estimator = pin(source); let unknown = false;
  const gateway = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: async () => {
    const used = receipt(); used.usage.queue_time = 0.1;
    return Response.json({ model: 'model', service_tier: unknown ? unrecognized : 'default',
      usage: used.usage, choices: [{ message: { role: 'assistant', content: 'answer' }, finish_reason: 'stop' }] },
    { headers: { 'x-clawrouter-upstream-provider': 'example' } });
  } });
  const ledger = new SpendLedger({ trialBudgetMicros: 100000, campaignBudgetMicros: 100000, priorCostMicros: 0 }, async () => {});
  const invoke = createGatewayWorkerInvoker({ transport: gateway, ledger, trialId: 'priced', ...estimator });
  const request = id => [{ id, body: { model: 'example/model', messages: [{ role: 'user', content: 'fix' }], max_completion_tokens: 100 } }];
  assert.equal((await invoke(request('first'))).costMicros, 112);
  unknown = true;
  await assert.rejects(invoke(request('second')), /accounting_failed/);
  assert.equal(ledger.attempts[1].costMicros, null);
  assert.equal(ledger.blocked, true);
});

function deepseekPricing() {
  const source = catalog(), provider = source.providers[0];
  provider.id = 'deepseek'; provider.models[0].id = 'deepseek/model'; provider.offers[0].modelId = 'deepseek/model';
  return createGatewayCatalogPricing({catalog: source, models: ['deepseek/model']});
}
function deepseekReceipt() {
  const value = receipt(); value.model = 'deepseek/model'; value.metadata.provider = 'deepseek';
  Object.assign(value.usage, {prompt_cache_hit_tokens: 10, prompt_cache_miss_tokens: 70});
  return value;
}

test('DeepSeek cache aliases agree with inclusive prompt totals and never double-count hits', () => {
  const estimator = deepseekPricing(), value = deepseekReceipt(), original = structuredClone(value);
  assert.equal(estimator.estimate(value), pin().estimate(receipt()));
  assert.deepEqual(value, original);
  delete value.usage.prompt_tokens_details.cached_tokens;
  assert.equal(estimator.estimate(value), pin().estimate(receipt()));
  Object.assign(value.usage, {prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 80});
  assert.equal(estimator.estimate(value), pin().estimate(receipt(80, 20, 0, 4)));
});

test('DeepSeek cache aliases reject missing, invalid and conflicting counters', () => {
  const estimator = deepseekPricing();
  for (const change of [
    u => {delete u.prompt_cache_hit_tokens;}, u => {delete u.prompt_cache_miss_tokens;},
    u => {u.prompt_cache_hit_tokens = null;}, u => {u.prompt_cache_hit_tokens = -1;},
    u => {u.prompt_cache_hit_tokens = 1.5;}, u => {u.prompt_cache_hit_tokens = Infinity;},
    u => {u.prompt_cache_miss_tokens = '70';}, u => {u.prompt_cache_miss_tokens = 69;},
    u => {u.prompt_tokens_details.cached_tokens = 9;},
  ]) {
    const value = deepseekReceipt(); change(value.usage);
    assert.throws(() => estimator.estimate(value), /usage_unqualified/);
  }
  const value = receipt(); Object.assign(value.usage, {prompt_cache_hit_tokens: 10, prompt_cache_miss_tokens: 70});
  assert.throws(() => pin().estimate(value), /usage_unqualified/);
});

function mistralCatalog() {
  const source = catalog(), provider = source.providers[0], model = provider.models[0];
  provider.id = 'mistral'; model.id = provider.offers[0].modelId = 'mistral/model';
  model.pricing = { ...pricing(), inputMicrosPerMillion: 150000, outputMicrosPerMillion: 600000,
    cachedInputMicrosPerMillion: null, cacheWriteInputMicrosPerMillion: null,
    maxInputTokens: 262144, defaultMaxOutputTokens: 65536, longContext: null };
  delete model.pricing.serviceTiers;
  return source;
}
function mistralUsage(tier = 'standard') {
  return { prompt_tokens: 15339, completion_tokens: 128, total_tokens: 15467,
    prompt_tokens_details: { cached_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 0 }, service_tier: tier };
}

test('Mistral standard usage settles through transport and group accounting at the flat tariff', async () => {
  const estimator = createGatewayCatalogPricing({ catalog: mistralCatalog(), models: ['mistral/model'] });
  const transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'test-key', fetcher: async () => Response.json({
    model: 'model', usage: mistralUsage(), choices: [{ message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }],
  }, { headers: { 'x-clawrouter-upstream-provider': 'mistral' } }) });
  const ledger = new SpendLedger({ trialBudgetMicros: 100000, campaignBudgetMicros: 100000, priorCostMicros: 0 }, async () => {});
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId: 'mistral-standard', ...estimator });
  const result = await invoke([{ id: 'critic', body: { model: 'mistral/model', messages: [{ role: 'user', content: 'review '.repeat(3000) }], max_completion_tokens: 2048 } }]);
  assert.equal(result.costMicros, 2378);
  assert.equal(ledger.attempts[0].costMicros, 2378);
  assert.equal(ledger.attempts[0].gateway.serviceTier, 'standard');
  assert.equal(ledger.blocked, false);
});

test('Mistral nested tiers cannot hide unsupported or conflicting tariff evidence', () => {
  const estimator = createGatewayCatalogPricing({ catalog: mistralCatalog(), models: ['mistral/model'] });
  const used = { model: 'mistral/model', reportedModel: 'model', metadata: { provider: 'mistral' }, serviceTier: 'standard', usage: mistralUsage() };
  for (const tier of ['priority', 'auto', '', 0, {}, null]) {
    assert.throws(() => estimator.estimate({ ...used, serviceTier: tier, usage: mistralUsage(tier) }), /tier_unqualified/);
  }
  assert.throws(() => estimator.estimate({ ...used, serviceTier: null }), /tier_unqualified/);
  assert.throws(() => estimator.estimate({ ...used, serviceTier: 'priority' }), /tier_unqualified/);
  const ordinary = receipt(); ordinary.usage.service_tier = 'default';
  assert.throws(() => pin().estimate(ordinary), /usage_unqualified/);
});

test('Mistral unpriced priority usage retains its reservation and prevents another dispatch', async () => {
  const estimator = createGatewayCatalogPricing({ catalog: mistralCatalog(), models: ['mistral/model'] });
  let calls = 0;
  const transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'test-key', fetcher: async () => {
    calls++;
    return Response.json({ model: 'model', usage: mistralUsage('priority'), choices: [{ message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }] },
      { headers: { 'x-clawrouter-upstream-provider': 'mistral' } });
  } });
  const ledger = new SpendLedger({ trialBudgetMicros: 100000, campaignBudgetMicros: 100000, priorCostMicros: 0 }, async () => {});
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId: 'mistral-priority', ...estimator });
  const request = [{ id: 'critic', body: { model: 'mistral/model', messages: [{ role: 'user', content: 'review '.repeat(3000) }], max_completion_tokens: 2048 } }];
  await assert.rejects(invoke(request), /accounting_failed/);
  const retained = structuredClone(ledger.attempts);
  await assert.rejects(invoke(request));
  assert.equal(calls, 1);
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts[0].costMicros, null);
  assert.deepEqual(ledger.attempts, retained);
});


test('Mistral declared tier cards keep priority pricing distinct from standard', () => {
  const source = mistralCatalog(), price = source.providers[0].models[0].pricing;
  const card = (id, multiplier) => ({ ...base(multiplier), cachedInputMicrosPerMillion: null,
    cacheWriteInputMicrosPerMillion: null, id, aliases: [], maxInputTokens: null, longContext: null });
  price.serviceTiers = [card('standard', 1), card('priority', 2)];
  const estimator = createGatewayCatalogPricing({ catalog: source, models: ['mistral/model'] });
  const used = { model: 'mistral/model', reportedModel: 'model', metadata: { provider: 'mistral' },
    serviceTier: 'standard', usage: mistralUsage() };
  assert.equal(estimator.estimate(used), 15595);
  assert.equal(estimator.estimate({ ...used, serviceTier: 'priority', usage: mistralUsage('priority') }), 31190);
});

test('checks the prepared reasoning effort against its selected model before reserving the group', async () => {
  const source = catalog();
  const model = source.providers[0].models[0];
  model.supportedReasoningEfforts = ['low', 'high'];
  const estimator = pin(source);
  model.supportedReasoningEfforts.push('none');
  let calls = 0;
  const transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fixture',
    fetcher: () => { calls++; throw new Error('unexpected dispatch'); } });
  const body = { model: model.id, messages: [{ role: 'user', content: 'review' }], max_completion_tokens: 30 };
  const unsupported = { ...body, reasoning_effort: 'none' };
  const prepared = transport.prepare(unsupported);
  assert.throws(() => estimator.quote(prepared), /reasoning_effort_unqualified/);
  assert.ok(estimator.quote(transport.prepare(body)) > 0);
  assert.ok(estimator.quote(transport.prepare({ ...body, reasoning_effort: 'low' })) > 0);
  assert.ok(pin(source).quote(prepared) > 0);
  delete model.supportedReasoningEfforts;
  assert.ok(pin(source).quote(prepared) > 0);

  const ledger = new SpendLedger({ trialBudgetMicros: 100000, campaignBudgetMicros: 100000, priorCostMicros: 0 }, async () => {});
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId: 'effort', ...estimator });
  await assert.rejects(invoke([{ id: 'writer', body }, { id: 'critic', body: unsupported }]), /preflight_failed/);
  assert.deepEqual(ledger.attempts, []);
  assert.equal(ledger.blocked, false);
  assert.equal(calls, 0);
});

test('automatic Fusion quotes exclude explicit-only cards but settle the served tier', () => {
  const source = catalog();
  source.providers[0].models[0].pricing.serviceTiers.push({ ...base(6), id: 'ultrafast', aliases: [], explicitOnly: true, maxInputTokens: null, longContext: long(6) });
  const estimator = pin(source);
  assert.equal(estimator.quote({ model: 'example/model', requestBytes: 200, maxCompletionTokens: 30 }), 1815);
  assert.equal(estimator.estimate({ ...receipt(), serviceTier: 'ultrafast' }), 672);
});
