import assert from 'node:assert/strict';
import test from 'node:test';
import { createGatewayWorkerInvoker } from '../scripts/fusion-gateway-workers.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';
import { createGatewayMessagesPricing } from '../scripts/fusion-gateway-messages-pricing.mjs';

const rates = (factor = 1) => ({ inputMicrosPerMillion: 1000000 * factor, outputMicrosPerMillion: 2000000 * factor,
  cachedInputMicrosPerMillion: 100000 * factor, cacheWriteInputMicrosPerMillion: null,
  cacheWrite5mInputMicrosPerMillion: 1250000 * factor, cacheWrite1hInputMicrosPerMillion: 2000000 * factor });
const pricing = () => ({ ...rates(), effectiveAt: '2026-10-07', source: 'https://provider.example/pricing', maxInputTokens: 1000,
  maxRequestInputTokens: null, defaultMaxOutputTokens: 200, inputTokenOverhead: 10,
  longContext: { ...rates(3), thresholdInputTokens: 100 },
  anthropicModifiers: { checkedAt: '2026-10-22', sources: ['https://provider.example/modifiers'],
    fastMultiplier: 6, usMultiplier: 1.1, serviceTiers: ['standard', 'priority'] } });
const catalog = () => ({ version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z', scope: { authType: 'proxy_key' },
  providers: [{ id: 'anthropic', allowed: true, executable: true,
    models: [{ id: 'anthropic/model', upstream: 'model', pricing_ref: 'model-v1', pricing: pricing() }],
    offers: [{ modelId: 'anthropic/model', eligible: true, route: '/v1/native/anthropic/v1/messages', routeKind: 'native', transport: 'http', endpoint: 'messages' }],
    routes: [{ endpoint: 'messages', methods: ['POST'], requestFormat: 'anthropic.messages', responseFormat: 'anthropic.messages' }] }] });
const pin = (source = catalog()) => createGatewayMessagesPricing({ catalog: source, models: ['anthropic/model'] });
const receipt = () => ({ model: 'anthropic/model', reportedModel: 'model', metadata: { provider: 'anthropic' },
  usage: { input_tokens: 50, output_tokens: 20, cache_read_input_tokens: 10, cache_creation_input_tokens: 20,
    cache_creation: { ephemeral_5m_input_tokens: 12, ephemeral_1h_input_tokens: 8 }, service_tier: 'standard', inference_geo: 'global' } });
const request = () => ({ model: 'anthropic/model', requestBytes: 200, maxCompletionTokens: 30,
  requestFormat: 'anthropic.messages', requestMode: 'standard-global' });

test('native cache buckets are disjoint, rounded once and pinned to an immutable snapshot', () => {
  const source = catalog(), estimator = pin(source);
  source.providers[0].models[0].pricing.inputMicrosPerMillion = 0;
  assert.equal(estimator.estimate(receipt()), 122);
  assert.equal(estimator.costBasis, 'gateway_client_estimate');
  assert.equal(estimator.pins[0].route, '/v1/native/anthropic/v1/messages');
  assert.match(estimator.pins[0].sha256, /^[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(estimator.pins) && Object.isFrozen(estimator.pins[0]));
});

test('long context uses all input buckets and a strict threshold', () => {
  const estimator = pin(), used = receipt();
  used.usage.input_tokens = 70;
  assert.equal(estimator.estimate(used), 142);
  used.usage.input_tokens++;
  assert.equal(estimator.estimate(used), 429);
});

test('quotes cover every input cache bucket across context rates', () => {
  const estimator = pin();
  assert.equal(estimator.quote(request()), 6180);
  for (const input of [0, 100, 101, 1000]) {
    for (const bucket of ['input_tokens', 'cache_read_input_tokens', 'five', 'hour']) {
      const used = receipt();
      Object.assign(used.usage, { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0,
        output_tokens: 30, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } });
      if (bucket === 'five' || bucket === 'hour') {
        used.usage.cache_creation_input_tokens = input;
        used.usage.cache_creation[bucket === 'five' ? 'ephemeral_5m_input_tokens' : 'ephemeral_1h_input_tokens'] = input;
      } else used.usage[bucket] = input;
      assert.ok(estimator.estimate(used) <= estimator.quote({ ...request(), requestBytes: 1000 }));
    }
  }
});

test('endpoint overrides are authoritative including an unpriced override', () => {
  const source = catalog(), model = source.providers[0].models[0];
  model.endpointPricing = { messages: { pricing_ref: 'override', pricing: pricing() } };
  model.pricing = null;
  assert.equal(pin(source).pins[0].pricingRef, 'override');
  model.endpointPricing.messages.pricing = null;
  assert.throws(() => pin(source), /pricing_unsupported/);
});

test('catalog binding rejects unavailable, duplicate, transformed and fee-bearing offers', () => {
  for (const mutate of [
    c => { c.providers.push(structuredClone(c.providers[0])); },
    c => { c.providers[0].allowed = false; }, c => { c.providers[0].executable = false; },
    c => { c.providers[0].offers[0].eligible = false; },
    c => { c.providers[0].offers.push({ ...c.providers[0].offers[0] }); },
    c => { c.providers[0].offers[0].routeKind = 'unified'; },
    c => { c.providers[0].offers[0].requestPricing = {}; },
    c => { c.providers[0].routes[0].requestPricing = {}; },
    c => { c.providers[0].routes[0].responseFormat = 'openai.chat_completions'; },
    c => { c.scope.authType = 'access'; },
  ]) { const source = catalog(); mutate(source); assert.throws(() => pin(source), /gateway_messages_/); }
});

test('rejects unpriced modifiers, malformed cards and unknown price dimensions', () => {
  for (const mutate of [
    p => { p.imageRate = 1; }, p => { p.outputMicrosPerMillion = 0.5; },
    p => { p.unpricedCosts = ['web_search']; }, p => { p.cacheWriteInputMicrosPerMillion = 1; },
    p => { p.anthropicModifiers.serviceTiers = ['priority']; }, p => { p.anthropicModifiers.usMultiplier = NaN; },
    p => { p.longContext.thresholdInputTokens = 0; }, p => { p.maxInputTokens = 0; },
  ]) { const source = catalog(); mutate(source.providers[0].models[0].pricing); assert.throws(() => pin(source), /pricing_unsupported/); }
});

test('unqualified usage remains unpriced rather than silently assuming standard billing', () => {
  for (const mutate of [
    u => { delete u.service_tier; }, u => { u.service_tier = 'priority'; },
    u => { delete u.inference_geo; }, u => { u.inference_geo = 'us'; }, u => { u.speed = 'fast'; },
    u => { u.input_tokens = -1; }, u => { u.output_tokens = 201; }, u => { u.input_tokens = 1000; },
    u => { delete u.cache_creation; }, u => { u.cache_creation.ephemeral_1h_input_tokens++; },
    u => { u.server_tool_use = { web_search_requests: 1 }; }, u => { u.server_tool_use = { new_tool: 0 }; },
    u => { u.iterations = []; }, u => { u.future_billable_usage = 1; },
  ]) { const used = receipt(); mutate(used.usage); assert.throws(() => pin().estimate(used), /usage_unqualified/); }
  for (const change of [{ reportedModel: 'model-other' }, { metadata: { provider: 'openai' } }]) {
    assert.throws(() => pin().estimate({ ...receipt(), ...change }), /identity_unqualified/);
  }
});

test('zero cache usage is optional but positive cache usage needs a known tariff', () => {
  const used = receipt();
  delete used.usage.cache_creation; delete used.usage.cache_creation_input_tokens; delete used.usage.cache_read_input_tokens;
  used.usage.server_tool_use = { web_search_requests: 0, web_fetch_requests: 0 };
  assert.equal(pin().estimate(used), 90);
  for (const key of ['cachedInputMicrosPerMillion', 'cacheWrite5mInputMicrosPerMillion', 'cacheWrite1hInputMicrosPerMillion']) {
    const source = catalog(); source.providers[0].models[0].pricing[key] = null;
    assert.throws(() => pin(source).estimate(receipt()), /usage_unqualified/);
  }
});

test('request mode and output caps are qualified before reservation', () => {
  for (const change of [{ requestMode: 'priority' }, { requestFormat: 'openai.chat_completions' },
    { maxCompletionTokens: 0 }, { maxCompletionTokens: 201 }, { requestBytes: -1 }]) {
    assert.throws(() => pin().quote({ ...request(), ...change }), /request_unqualified/);
  }
});

test('native receipts settle through the worker ledger and unknown billing retains reservation', async () => {
  const estimator = pin(); let unknown = false, persisted = false;
  const ledger = new SpendLedger({ trialBudgetMicros: 10000, campaignBudgetMicros: 10000, priorCostMicros: 0 }, async () => { persisted = true; });
  const transport = {
    prepare: () => ({ ...request(), requestSha256: 'a'.repeat(64) }),
    send: async () => {
      assert.equal(persisted, true);
      assert.equal(ledger.attempts.at(-1).reservationMicros, 6180);
      const used = receipt();
      used.metadata.httpStatus = 200;
      if (unknown) delete used.usage.inference_geo;
      return used;
    },
  };
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId: 'native', ...estimator });
  assert.equal((await invoke([{ id: 'known', body: {} }])).costMicros, 122);
  unknown = true;
  await assert.rejects(invoke([{ id: 'unknown', body: {} }]), /accounting_failed/);
  assert.equal(ledger.attempts[0].costMicros, 122);
  assert.equal(ledger.attempts[1].costMicros, null);
  assert.equal(ledger.attempts[1].reservationMicros, 6180);
  assert.equal(ledger.blocked, true);
});

test('native token-rate products stay exact beyond floating-point integer precision', () => {
  const source = catalog(), card = source.providers[0].models[0].pricing;
  Object.assign(card, { ...rates(), inputMicrosPerMillion: 9007199254740991, longContext: null });
  const used = receipt();
  Object.assign(used.usage, { input_tokens: 7, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: {} });
  const expected = Number((7n * 9007199254740991n + 999999n) / 1000000n);
  assert.equal(pin(source).estimate(used), expected);
  card.maxInputTokens = Number.MAX_SAFE_INTEGER;
  used.usage.input_tokens = Number.MAX_SAFE_INTEGER;
  assert.throws(() => pin(source).estimate(used), /pricing_overflow/);
});


test('small serialized requests still reserve the full native input limit', () => {
  const estimator = pin();
  const tiny = estimator.quote({ ...request(), requestBytes: 1 });
  assert.equal(tiny, 6180);
  assert.equal(tiny, estimator.quote({ ...request(), requestBytes: 1000000 }));
  const used = receipt();
  used.usage.input_tokens = 970;
  used.usage.output_tokens = 30;
  assert.ok(estimator.estimate(used) <= tiny);
});
