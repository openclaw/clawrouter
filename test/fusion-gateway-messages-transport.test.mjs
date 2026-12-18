import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createGatewayMessagesTransport } from '../scripts/fusion-gateway-messages-transport.mjs';
import { createGatewayMessagesPricing } from '../scripts/fusion-gateway-messages-pricing.mjs';
import { createGatewayWorkerInvoker } from '../scripts/fusion-gateway-workers.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';

const snapshot = JSON.parse(await readFile(new URL('../worker/generated/provider-snapshot.json', import.meta.url)));
const selected = snapshot.providers.find(provider => provider.id === 'anthropic').models.find(model => model.id === 'anthropic/claude-haiku-5-5');
const model = selected.id;
const catalog = () => ({ version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z', scope: { authType: 'proxy_key' },
  providers: [{ id: 'anthropic', allowed: true, executable: true, models: [structuredClone(selected)],
    offers: [{ modelId: model, eligible: true, route: '/v1/native/anthropic/v1/messages', routeKind: 'native', transport: 'http', endpoint: 'messages' }],
    routes: [{ endpoint: 'messages', methods: ['POST'], requestFormat: 'anthropic.messages', responseFormat: 'anthropic.messages' }] }] });
const body = () => ({ model, max_completion_tokens: 512, reasoning_effort: 'medium',
  messages: [{ role: 'system', content: 'instruction' }, { role: 'user', content: 'question' }],
  response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true,
    schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'], additionalProperties: false } } } });
const result = () => ({ type: 'message', role: 'assistant', model: selected.upstream, stop_reason: 'end_turn',
  content: [{ type: 'thinking', thinking: 'private thought', signature: 'fixture' }, { type: 'text', text: '{"answer":"yes"}' }],
  usage: { input_tokens: 20, output_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 }, service_tier: 'standard', inference_geo: 'global' } });
const response = value => Response.json(value, { headers: { 'x-clawrouter-upstream-provider': 'anthropic', 'x-clawrouter-request-id': 'request-fixture' } });
const gateway = options => createGatewayMessagesTransport({ baseUrl: 'https://router.example/v1', apiKey: 'fixture-key', catalog: catalog(), models: [model], ...options });

test('prepares exact native bytes, pins model mapping and preserves original usage', async () => {
  let calls = 0, sent;
  const api = gateway({ fetcher: async (url, options) => {
    calls++; sent = JSON.parse(options.body);
    assert.equal(url, 'https://router.example/v1/native/anthropic/v1/messages');
    assert.equal(options.headers.authorization, 'Bearer fixture-key');
    assert.equal(options.headers['anthropic-version'], '2023-06-01');
    assert.equal(options.redirect, 'error');
    return response(result());
  } });
  const input = body(), handle = api.prepare(input);
  assert.equal(calls, 0); input.messages[1].content = 'mutated';
  assert.ok(Object.isFrozen(handle));
  const received = await api.send(handle);
  assert.equal(sent.messages[0].content, 'question'); assert.equal(sent.model, selected.upstream);
  assert.deepEqual(sent.system, [{ type: 'text', text: 'instruction' }]);
  assert.equal(sent.output_config.effort, 'medium');
  assert.deepEqual(sent.output_config.format, { type: 'json_schema', schema: body().response_format.json_schema.schema });
  assert.equal(sent.max_tokens, 512); assert.equal(sent.stream, false);
  assert.equal(sent.service_tier, 'standard_only'); assert.equal(sent.speed, 'standard'); assert.equal(sent.inference_geo, 'global');
  assert.equal(handle.requestBytes, Buffer.byteLength(JSON.stringify(sent)));
  assert.equal(handle.requestSha256, createHash('sha256').update(JSON.stringify(sent)).digest('hex'));
  assert.equal(received.content, '{"answer":"yes"}'); assert.equal(received.disposition, 'complete');
  assert.deepEqual(received.usage, result().usage); assert.ok(!JSON.stringify(received).includes('private thought'));
  assert.equal(createGatewayMessagesPricing({ catalog: catalog(), models: [model] }).estimate(received), 7);
  await assert.rejects(api.send(handle), /invalid_gateway_prepared_call/);
});

test('rejects unsupported media, roles, options and schema before dispatch', () => {
  let calls = 0;
  const api = gateway({ fetcher: () => { calls++; } });
  for (const mutate of [
    b => { b.messages[1].content = [{ type: 'image', source: { type: 'url', url: 'https://image.example/a.png' } }]; },
    b => { b.messages[0].role = 'developer'; }, b => { b.messages.reverse(); },
    b => { b.messages = [{ role: 'system', content: 'no user' }]; },
    b => { b.messages.push({ role: 'assistant', content: 'prefill' }); },
    b => { b.reasoning_effort = 'xhigh'; }, b => { b.tools = []; }, b => { b.model = 'anthropic/unpinned'; },
    b => { b.response_format = { type: 'json_object' }; }, b => { b.response_format.json_schema.strict = false; },
    b => { b.response_format.json_schema.schema = null; }, b => { b.max_completion_tokens = 128001; },
  ]) { const value = body(); mutate(value); assert.throws(() => api.prepare(value), /gateway_/); }
  assert.equal(calls, 0);
});

test('keeps refused, truncated, paused and unknown content unavailable', async () => {
  for (const [reason, expected] of [['refusal', 'refused'], ['max_tokens', 'truncated'], ['tool_use', 'paused'],
    ['pause_turn', 'paused'], ['model_context_window_exceeded', 'context_limit'], ['new_stop', 'unknown_stop']]) {
    const value = result(); value.stop_reason = reason;
    const api = gateway({ fetcher: async () => response(value) });
    const received = await api.send(api.prepare(body()));
    assert.equal(received.disposition, expected); assert.equal(received.content, null);
  }
  for (const block of [{ type: 'tool_use', name: 'tool' }, { type: 'new_block', text: 'hidden' }, { type: 'text', text: 2 }]) {
    const value = result(); value.content.push(block);
    const api = gateway({ fetcher: async () => response(value) });
    const received = await api.send(api.prepare(body()));
    assert.equal(received.disposition, 'unknown_content'); assert.equal(received.content, null);
  }
});

test('native max-token stops persist output usage in the worker ledger', async () => {
  const value = result(); value.stop_reason = 'max_tokens';
  const api = gateway({ fetcher: async () => response(value) });
  const pricing = createGatewayMessagesPricing({ catalog: catalog(), models: [model] });
  const ledger = new SpendLedger({ trialBudgetMicros: 2000000, campaignBudgetMicros: 2000000, priorCostMicros: 0 }, async () => {});
  const invoke = createGatewayWorkerInvoker({ transport: api, ledger, trialId: 'native', ...pricing });
  await invoke([{ id: 'one', body: body() }]);
  assert.deepEqual(ledger.attempts[0].gateway.truncation, { maxCompletionTokens: 512, completionTokens: 10 });
});

test('preserves unknown billing fields for reservation hold after a delivered response', async () => {
  const value = result(); value.usage.new_billable = 1;
  const api = gateway({ fetcher: async () => response(value) });
  const pricing = createGatewayMessagesPricing({ catalog: catalog(), models: [model] });
  const ledger = new SpendLedger({ trialBudgetMicros: 2000000, campaignBudgetMicros: 2000000, priorCostMicros: 0 }, async () => {});
  const invoke = createGatewayWorkerInvoker({ transport: api, ledger, trialId: 'native', ...pricing });
  await assert.rejects(invoke([{ id: 'one', body: body() }]), /accounting_failed/);
  assert.equal(ledger.blocked, true); assert.equal(ledger.attempts[0].costMicros, null);
  assert.ok(ledger.attempts[0].reservationMicros > 0);
});

test('validates transport limits, payload limits, identities and malformed replies', async () => {
  for (const options of [{ baseUrl: 'http://remote.example' }, { baseUrl: 'https://u:p@router.example' },
    { baseUrl: 'https://router.example/other' }, { apiKey: 'x\nsecret' }, { timeoutMs: 0 }, { maxResponseBytes: 0 }]) {
    assert.throws(() => gateway(options), /invalid_gateway_/);
  }
  assert.throws(() => gateway({ maxRequestBytes: 1 }).prepare(body()), /request_limit/);
  for (const mutate of [r => { r.type = 'other'; }, r => { r.role = 'user'; }, r => { r.usage.input_tokens = -1; }, r => { r.content = null; }]) {
    const value = result(); mutate(value); const api = gateway({ fetcher: async () => response(value) });
    await assert.rejects(api.send(api.prepare(body())), error => error.message === 'gateway_invalid_response' && error.attempted === true);
  }
  const api = gateway({ fetcher: async () => response(result()) });
  await assert.rejects(api.send({}), /prepared_call/);
});

test('bounds responses and sanitizes attempted network and HTTP errors', async () => {
  for (const [fetcher, options, expected] of [
    [async () => { throw new Error('private upstream URL'); }, {}, 'gateway_transport_failed'],
    [async () => new Response('private body', { status: 520 }), {}, 'gateway_http_error'],
    [async () => new Response('{broken'), {}, 'gateway_invalid_json'],
    [async () => response(result()), { maxResponseBytes: 1 }, 'gateway_response_limit'],
  ]) {
    const api = gateway({ fetcher, ...options });
    await assert.rejects(api.send(api.prepare(body())), error => error.message === expected && error.attempted === true
      && !JSON.stringify(error).includes('private'));
  }
});

test('retains only recognized native error types and request fields', async () => {
  for (const [details, expected] of [
    [{type: 'invalid_request_error', param: 'output_config.format.schema.properties.private_name', message: 'private prompt'},
      {providerErrorType: 'invalid_request_error', providerErrorField: 'output_config.format.schema', providerErrorFieldSource: 'param'}],
    [{type: 'invalid_request_error', message: 'body.speed: private prompt value is unsupported'},
      {providerErrorType: 'invalid_request_error', providerErrorField: 'speed', providerErrorFieldSource: 'message-prefix'}],
    [{type: 'invalid_request_error', message: 'Unsupported parameter: "inference_geo" contains private data'},
      {providerErrorType: 'invalid_request_error', providerErrorField: 'inference_geo', providerErrorFieldSource: 'message-prefix'}],
    [{type: 'private_error', param: 'private_field', message: 'private prompt'}, {}],
    [{type: 'invalid_request_error', message: 'Your credit balance is too low. Private account details.'},
      {providerErrorType: 'invalid_request_error', providerErrorHint: 'insufficient-credit'}],
  ]) {
    const api = gateway({fetcher: async () => Response.json({error: details}, {status: 400})});
    await assert.rejects(api.send(api.prepare(body())), error => {
      assert.equal(error.message, 'gateway_http_error'); assert.equal(error.attempted, true);
      assert.deepEqual(error.metadata, {httpStatus: 400, ...expected});
      assert.equal(JSON.stringify(error).includes('private'), false);
      return true;
    });
  }
});

test('missing, oversized and malformed native error bodies keep the HTTP failure', async () => {
  for (const makeResponse of [
    () => new Response(null, {status: 400}),
    () => new Response('{broken', {status: 400}),
    () => Response.json({error: {type: 'invalid_request_error', message: 'x'.repeat(17000)}}, {status: 400}),
  ]) {
    const api = gateway({fetcher: async () => makeResponse()});
    await assert.rejects(api.send(api.prepare(body())), error => error.message === 'gateway_http_error'
      && error.attempted === true && JSON.stringify(error.metadata) === '{"httpStatus":400}');
  }
});

test('native error body timeout does not wait for stream cancellation', async () => {
  let cancelled = false;
  const api = gateway({fetcher: async () => new Response(new ReadableStream({
    pull: () => new Promise(() => {}), cancel() {cancelled = true; return new Promise(() => {});},
  }), {status: 400})});
  await assert.rejects(api.send(api.prepare(body())), error => error.message === 'gateway_http_error'
    && error.metadata.httpStatus === 400 && error.attempted === true);
  assert.equal(cancelled, true);
});

test('caller cancellation during native error diagnostics retains the attempted HTTP status', async () => {
  const controller = new AbortController();
  const api = gateway({fetcher: async () => new Response(new ReadableStream({
    pull() {controller.abort(); return new Promise(() => {});},
  }, {highWaterMark: 0}), {status: 400})});
  await assert.rejects(api.send(api.prepare(body()), {signal: controller.signal}), error =>
    error.message === 'gateway_aborted' && error.attempted === true && error.metadata.httpStatus === 400);
});

test('native HTTP diagnostics do not settle unknown charges as free', async () => {
  const api = gateway({fetcher: async () => Response.json({error: {type: 'invalid_request_error', param: 'speed'}}, {status: 400})});
  const pricing = createGatewayMessagesPricing({catalog: catalog(), models: [model]});
  const ledger = new SpendLedger({trialBudgetMicros: 2000000, campaignBudgetMicros: 2000000, priorCostMicros: 0}, async () => {});
  const invoke = createGatewayWorkerInvoker({transport: api, ledger, trialId: 'native-error', ...pricing});
  await assert.rejects(invoke([{id: 'one', body: body()}]));
  assert.equal(ledger.blocked, true); assert.equal(ledger.attempts[0].costMicros, null);
  assert.ok(ledger.attempts[0].reservationMicros > 0);
  assert.equal(ledger.attempts[0].gateway.providerErrorType, 'invalid_request_error');
  assert.equal(ledger.attempts[0].gateway.providerErrorField, 'speed');
  assert.equal(ledger.attempts[0].gateway.providerErrorFieldSource, 'param');
});

test('distinguishes cancellation before dispatch from timeout after dispatch', async () => {
  let calls = 0;
  const before = gateway({ fetcher: async () => { calls++; return response(result()); } });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(before.send(before.prepare(body()), { signal: controller.signal }), error => error.message === 'gateway_aborted' && error.attempted === false);
  assert.equal(calls, 0);
  const hanging = gateway({ timeoutMs: 5, fetcher: () => { calls++; return new Promise(() => {}); } });
  await assert.rejects(hanging.send(hanging.prepare(body())), error => error.message === 'gateway_timeout' && error.attempted === true);
  assert.equal(calls, 1);
});

test('explicit refusal retains precedence over an unknown content block', async () => {
  const value = result(); value.stop_reason = 'refusal'; value.content.push({ type: 'new_refusal_annotation' });
  const api = gateway({ fetcher: async () => response(value) });
  const received = await api.send(api.prepare(body()));
  assert.equal(received.disposition, 'refused'); assert.equal(received.content, null);
});

test('model getters cannot change the reservation identity after serialization', async () => {
  let reads = 0, sent;
  const input = body();
  Object.defineProperty(input, 'model', { enumerable: true, get() { reads++; return reads === 1 ? model : 'anthropic/unpinned'; } });
  const api = gateway({ fetcher: async (_url, options) => { sent = JSON.parse(options.body); return response(result()); } });
  const prepared = api.prepare(input);
  await api.send(prepared);
  assert.equal(reads, 1); assert.equal(prepared.model, model); assert.equal(sent.model, selected.upstream);
});

test('enforces original constraints locally after sending a compatible wire schema', async () => {
  const input=body();
  input.response_format.json_schema.schema.properties.answer.maxLength=2;
  let sent;
  const api=gateway({fetcher:async(_url,options)=>{sent=JSON.parse(options.body);return response(result());}});
  const receipt=await api.send(api.prepare(input));
  assert.equal(sent.output_config.format.schema.properties.answer.maxLength,undefined);
  assert.equal(receipt.disposition,'invalid_schema'); assert.equal(receipt.content,null);
  assert.deepEqual(receipt.usage,result().usage);
});
