import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';

const request = () => ({ model: 'example/worker', messages: [{ role: 'user', content: 'fix the function' }], max_completion_tokens: 4096 });
const payload = () => ({ model: 'worker-v1', choices: [{ message: { role: 'assistant', content: '{"edits":[]}' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30,
    prompt_tokens_details: { cached_tokens: 5 }, completion_tokens_details: { reasoning_tokens: 3 } } });
const response = (body = payload(), options) => Response.json(body, options);
const client = (options = {}) => createGatewayTransport({ baseUrl: 'https://router.example/v1', apiKey: 'test-key', ...options });

test('OpenAI JSON-object requests need a JSON mention in message content before sending', () => {
  const transport = client();
  const body = { ...request(), model: 'openai/example-json', response_format: {type: 'json_object'} };
  assert.throws(() => transport.prepare(body), /gateway_json_object_instruction_missing/);
  for (const role of ['system', 'developer', 'user', 'assistant']) {
    assert.doesNotThrow(() => transport.prepare({...body, messages: [...body.messages, {role, content: 'Return Json.'}]}));
  }
  assert.doesNotThrow(() => transport.prepare({...body, model: 'example/worker'}));
  assert.doesNotThrow(() => transport.prepare({...body, response_format: {type: 'json_schema'}}));
});

test('checks DeepSeek JSON object instructions before creating a priced request', () => {
  const transport = client();
  const body = { ...request(), model: 'deepseek/deepseek-v4-pro', response_format: { type: 'json_object' } };
  assert.throws(() => transport.prepare(body), /gateway_json_object_instruction_missing/);
  const messages = [{ role: 'system', content: 'Return a JSON object containing the calculated total.' }];
  assert.doesNotThrow(() => transport.prepare({ ...body, messages }));
  assert.doesNotThrow(() => transport.prepare({ ...body, response_format: { type: 'text' } }));
});

test('prepares immutable snapshots without dispatch; sends ordinary gateway chat once', async () => {
  const calls = [];
  const transport = client({ fetcher: async (...args) => { calls.push(args); return response(undefined, {
    headers: { 'x-clawrouter-request-id': 'router-123', 'x-clawrouter-upstream-provider': 'example',
      'x-request-id': 'untrusted-upstream', 'x-secret': 'never-return' },
  }); } });
  const body = request(), prepared = transport.prepare(body);
  assert.equal(calls.length, 0);
  body.messages[0].content = 'changed'; body.model = 'clawrouter/fusion';
  assert.ok(Object.isFrozen(prepared));
  const result = await transport.send(prepared);
  const [url, options] = calls[0], sent = JSON.parse(options.body);
  assert.equal(url, 'https://router.example/v1/chat/completions');
  assert.deepEqual(sent, { ...request(), stream: false });
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.authorization, 'Bearer test-key');
  assert.equal(prepared.requestBytes, Buffer.byteLength(options.body));
  assert.match(prepared.requestSha256, /^[a-f0-9]{64}$/);
  assert.equal(result.content, '{"edits":[]}');
  assert.equal(result.model, 'example/worker');
  assert.equal(result.reportedModel, 'worker-v1');
  assert.deepEqual(result.usage, payload().usage);
  assert.deepEqual(result.metadata, { httpStatus: 200, routerRequestId: 'router-123', provider: 'example' });
  await assert.rejects(transport.send(prepared), /invalid_gateway_prepared_call/);
  assert.equal(calls.length, 1);
});

test('rejects recursive fusion, tools, multimodal input, streaming and invalid options before dispatch', () => {
  const transport = client({ fetcher: () => assert.fail('no dispatch') });
  for (const changes of [{ model: 'clawrouter/fusion' }, { model: 'worker' }, { stream: true }, { tools: [] }, { n: 2 },
    { max_completion_tokens: 0 }, { max_completion_tokens: Infinity }, { reasoning_effort: 'turbo' },
    { messages: [{ role: 'tool', content: 'result' }] }, { messages: [{ role: 'user', content: [] }] },
    { response_format: { type: 'other' } }]) assert.throws(() => transport.prepare({ ...request(), ...changes }), /invalid_gateway_request/);
  const cyclic = request(); cyclic.response_format = cyclic;
  assert.throws(() => transport.prepare(cyclic), /invalid_gateway_request/);
  assert.throws(() => transport.prepare({ ...request(), response_format: { type: 'json_schema', toJSON() { return {}; } } }), /invalid_gateway_request/);
  assert.throws(() => client({ maxRequestBytes: 20 }).prepare(request()), /gateway_request_limit/);
});

test('admits explicit HTTPS or loopback URL only, without credentials or ambiguous suffixes', () => {
  for (const baseUrl of ['garbage', 'http://router.example', 'https://user:pass@router.example', 'https://router.example/other',
    'https://router.example/v1?token=secret', 'https://router.example/#hash']) assert.throws(() => client({ baseUrl }), /invalid_gateway_url/);
  for (const baseUrl of ['https://router.example', 'https://router.example/v1/', 'http://127.0.0.1:8080/v1', 'http://[::1]:8080']) {
    assert.doesNotThrow(() => client({ baseUrl }));
  }
  for (const changes of [{ apiKey: '' }, { apiKey: 'key\nsecret' }, { timeoutMs: 0 }, { maxResponseBytes: 0 }]) assert.throws(() => client(changes));
});

test('only the transport that prepared a handle can send it', async () => {
  const first = client(), second = client({ fetcher: () => assert.fail('no dispatch') });
  await assert.rejects(second.send(first.prepare(request())), /invalid_gateway_prepared_call/);
});

test('retains usable usage but withholds incomplete, refused and tool output', async () => {
  for (const [finish, changes, disposition] of [['length', {}, 'truncated'], ['content_filter', {}, 'refused'],
    ['stop', { refusal: 'cannot answer' }, 'refused'], ['stop', { tool_calls: [] }, 'paused'],
    ['stop', { content: '' }, 'empty'], ['mystery', {}, 'unknown_stop']]) {
    const body = payload(); body.choices[0].finish_reason = finish; Object.assign(body.choices[0].message, changes);
    const transport = client({ fetcher: async () => response(body) });
    const result = await transport.send(transport.prepare(request()));
    assert.equal(result.content, null); assert.equal(result.disposition, disposition);
    assert.equal(result.usage.total_tokens, 30);
  }
});

test('missing or inconsistent usage cannot become a zero-cost result', async () => {
  for (const usage of [undefined, {}, { prompt_tokens: 20, completion_tokens: -1, total_tokens: 19 },
    { prompt_tokens: 20, completion_tokens: 10, total_tokens: 31 },
    { ...payload().usage, prompt_tokens_details: { cached_tokens: 21 } },
    { ...payload().usage, completion_tokens_details: { reasoning_tokens: 11 } },
    { ...payload().usage, prompt_tokens_details: null }]) {
    const transport = client({ fetcher: async () => response({ ...payload(), usage }) });
    await assert.rejects(transport.send(transport.prepare(request())), error => {
      assert.equal(error.message, 'gateway_invalid_usage'); assert.equal(error.attempted, true); return true;
    });
  }
});

test('malformed response identity or choices is rejected even with valid usage', async () => {
  for (const fields of [{ model: null }, { choices: [] }, { choices: [payload().choices[0], payload().choices[0]] },
    { choices: [{ message: { role: 'user', content: 'bad' }, finish_reason: 'stop' }] }]) {
    const transport = client({ fetcher: async () => response({ ...payload(), ...fields }) });
    await assert.rejects(transport.send(transport.prepare(request())), /gateway_invalid_response/);
  }
});

test('preserves qualified nested cache-write counts without inventing their tariff', async () => {
  for (const details of [
    { cached_tokens: 7033, cache_write_tokens: 0, cache_write_tokens_details: { ttl_12h_tokens: 0, ttl_30m_tokens: 0 } },
    { cached_tokens: 3, cache_write_tokens: 10, cache_write_tokens_details: { ttl_12h_tokens: 4, ttl_30m_tokens: 6 } },
  ]) {
    const usage = { prompt_tokens: 7036, completion_tokens: 1465, total_tokens: 8501,
      prompt_tokens_details: details, completion_tokens_details: { reasoning_tokens: 1399 } };
    const transport = client({ fetcher: async () => response({ ...payload(), usage }) });
    const receipt = await transport.send(transport.prepare(request()));
    assert.deepEqual(receipt.usage, usage);
  }
});

test('rejects inconsistent, overlapping and unrecognized nested cache-write counts', async () => {
  for (const details of [
    { cache_write_tokens: 10, cache_write_tokens_details: { ttl_12h_tokens: 4, ttl_30m_tokens: 5 } },
    { cache_write_tokens_details: { ttl_12h_tokens: 0, ttl_30m_tokens: 0 } },
    { cache_write_tokens: 1, cache_write_tokens_details: { ttl_12h_tokens: -1, ttl_30m_tokens: 2 } },
    { cache_write_tokens: 1, cache_write_tokens_details: { ttl_1h_tokens: 1 } },
    { cache_write_tokens: 1, cache_write_tokens_details: { ttl_30m_tokens: '1' } },
    { cached_tokens: 20, cache_write_tokens: 1, cache_write_tokens_details: { ttl_30m_tokens: 1 } },
    { cache_write_tokens: 0, cache_write_tokens_details: [] },
  ]) {
    const transport = client({ fetcher: async () => response({ ...payload(),
      usage: { ...payload().usage, prompt_tokens_details: details } }) });
    await assert.rejects(transport.send(transport.prepare(request())), /gateway_invalid_usage/);
  }
});

test('HTTP and network errors are redacted and never retried', async () => {
  let calls = 0;
  const transport = client({ fetcher: async () => { calls++; return new Response('private prompt and key', {
    status: 429, headers: { 'x-clawrouter-request-id': 'bad value secret', 'x-clawrouter-upstream-provider': 'example' },
  }); } });
  await assert.rejects(transport.send(transport.prepare(request())), error => {
    assert.equal(error.message, 'gateway_http_error'); assert.equal(error.attempted, true);
    assert.deepEqual(error.metadata, { httpStatus: 429, provider: 'example' });
    assert.equal(error.cause, undefined); assert.doesNotMatch(JSON.stringify(error), /private|secret|test-key/); return true;
  });
  assert.equal(calls, 1);
  const network = client({ fetcher: async () => { throw new Error('secret URL and key'); } });
  await assert.rejects(network.send(network.prepare(request())), error => error.message === 'gateway_transport_failed' && error.cause === undefined);
});

test('caps actual streamed bytes and declared length, cancelling unfinished bodies', async () => {
  for (const declared of [false, true]) {
    let cancelled = false;
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('x'.repeat(100))); },
      cancel() { cancelled = true; } });
    const transport = client({ maxResponseBytes: 50, fetcher: async () => new Response(stream,
      { headers: declared ? { 'content-length': '100' } : {} }) });
    await assert.rejects(transport.send(transport.prepare(request())), /gateway_response_limit/);
    assert.equal(cancelled, true);
  }
});

test('invalid JSON and UTF-8 are redacted', async () => {
  for (const body of ['{"secret": broken', new Uint8Array([255, 254])]) {
    const transport = client({ fetcher: async () => new Response(body) });
    await assert.rejects(transport.send(transport.prepare(request())), /gateway_invalid_json/);
  }
});

test('preserves the reported service tier without inventing a default or tariff', async () => {
  for (const tier of [undefined, null, 'priority']) {
    const transport = client({ fetcher: async () => response({ ...payload(), service_tier: tier }) });
    const receipt = await transport.send(transport.prepare(request()));
    assert.equal(receipt.serviceTier, tier ?? null);
  }
});

test('cancels a late response when a custom fetcher ignores the deadline', async () => {
  let resolveFetch, cancelled = false;
  const transport = client({ timeoutMs: 10, fetcher: () => new Promise(resolve => { resolveFetch = resolve; }) });
  await assert.rejects(transport.send(transport.prepare(request())), /gateway_timeout/);
  resolveFetch(new Response(new ReadableStream({ cancel() { cancelled = true; } })));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
});

test('pre-abort avoids dispatch; in-flight abort and stalled body obey the deadline', async () => {
  const controller = new AbortController(); controller.abort(new Error('private reason'));
  const transport = client({ fetcher: () => assert.fail('no dispatch') });
  await assert.rejects(transport.send(transport.prepare(request()), { signal: controller.signal }), error => {
    assert.equal(error.message, 'gateway_aborted'); assert.equal(error.attempted, false); return true;
  });
  const during = new AbortController();
  const pending = client({ fetcher: () => { during.abort('secret'); return new Promise(() => {}); } });
  await assert.rejects(pending.send(pending.prepare(request()), { signal: during.signal }), /gateway_aborted/);
  let cancelled = false;
  const stalled = client({ timeoutMs: 10, fetcher: async () => new Response(new ReadableStream({ cancel() { cancelled = true; } })) });
  await assert.rejects(stalled.send(stalled.prepare(request())), /gateway_timeout/);
  assert.equal(cancelled, true);
});

test('chat HTTP failures retain only recognized error categories and field prefixes', async () => {
  for (const [details, expected] of [
    [{type:'invalid_request_error',param:'response_format.json_schema.schema.properties.private_field',message:'private prompt'},
      {providerErrorType:'invalid_request_error',providerErrorField:'response_format.json_schema',providerErrorFieldSource:'param'}],
    [{type:'invalid_request_error',message:'Unsupported parameter: reasoning_effort contains private data'},
      {providerErrorType:'invalid_request_error',providerErrorField:'reasoning_effort',providerErrorFieldSource:'message-prefix'}],
    [{type:'invalid_request_error',param:'max_completion_tokens',failed_generation:'private output'},
      {providerErrorType:'invalid_request_error',providerErrorField:'max_completion_tokens',providerErrorFieldSource:'param'}],
    [{type:'invalid_request_error',code:'json_validate_failed',message:'private prompt insufficient credits',failed_generation:'private output'},
      {providerErrorType:'invalid_request_error',providerErrorHint:'invalid-structured-output'}],
    [{type:'invalid_request_error',code:'json_validate_failed'},
      {providerErrorType:'invalid_request_error',providerErrorHint:'invalid-structured-output'}],
    [{type:'invalid_request_error',code:'private_code',message:'json_validate_failed: private prompt'},
      {providerErrorType:'invalid_request_error'}],
    [{type:'private_error',param:'private_field',message:'private prompt',failed_generation:'private output'},{}],
  ]) {
    let calls=0;
    const transport=client({fetcher:async()=>{calls++;return response({error:details},{status:400});}});
    await assert.rejects(transport.send(transport.prepare(request())),error=>{
      assert.equal(error.message,'gateway_http_error');assert.equal(error.attempted,true);
      assert.deepEqual(error.metadata,{httpStatus:400,...expected});assert.doesNotMatch(JSON.stringify(error),/private|failed_generation/);return true;
    });
    assert.equal(calls,1);
  }
});

test('chat diagnostics preserve HTTP failure for absent, malformed and oversized bodies', async () => {
  for(const body of [null,'{broken',JSON.stringify({error:{type:'invalid_request_error',message:'x'.repeat(17000)}})]) {
    const transport=client({fetcher:async()=>new Response(body,{status:400})});
    await assert.rejects(transport.send(transport.prepare(request())),error=>error.message==='gateway_http_error'
      && error.attempted===true && JSON.stringify(error.metadata)==='{"httpStatus":400}');
  }
});

test('chat diagnostic timeout cancels stalled bodies without waiting for cancellation', async () => {
  let cancelled=false;
  const transport=client({fetcher:async()=>new Response(new ReadableStream({
    pull:()=>new Promise(()=>{}),cancel(){cancelled=true;return new Promise(()=>{});},
  }),{status:400})});
  await assert.rejects(transport.send(transport.prepare(request())),error=>error.message==='gateway_http_error'
    && error.attempted===true && error.metadata.httpStatus===400);
  assert.equal(cancelled,true);
});

test('caller cancellation during chat diagnostics preserves attempted HTTP metadata', async () => {
  const controller=new AbortController();
  const transport=client({fetcher:async()=>new Response(new ReadableStream({
    pull(){controller.abort();return new Promise(()=>{});},
  },{highWaterMark:0}),{status:400})});
  await assert.rejects(transport.send(transport.prepare(request()),{signal:controller.signal}),error=>error.message==='gateway_aborted'
    && error.attempted===true && error.metadata.httpStatus===400);
});

test('chat diagnostics reach the ledger without making an unknown HTTP charge free', async () => {
  const {SpendLedger}=await import('../scripts/fusion-agent-benchmark.mjs');
  const {createGatewayWorkerInvoker}=await import('../scripts/fusion-gateway-workers.mjs');
  const ledger=new SpendLedger({trialBudgetMicros:100,campaignBudgetMicros:100,priorCostMicros:0},async()=>{});
  const transport=client({fetcher:async()=>response({error:{type:'invalid_request_error',code:'json_validate_failed',param:'response_format',message:'private prompt',failed_generation:'private output'}},{status:400})});
  const invoke=createGatewayWorkerInvoker({transport,ledger,trialId:'chat-error',quote:()=>10,estimate:()=>assert.fail('failed HTTP has no priced usage')});
  await assert.rejects(invoke([{id:'worker',body:request()}]),error=>{
    assert.equal(error.message,'gateway_group_accounting_failed');
    assert.equal(error.attempts[0].metadata.providerErrorField,'response_format');
    assert.equal(error.attempts[0].metadata.providerErrorHint,'invalid-structured-output');
    assert.equal(error.attempts[0].costMicros,null);assert.doesNotMatch(JSON.stringify(error),/private prompt|private output|failed_generation/);return true;
  });
  assert.equal(ledger.total(),10);assert.equal(ledger.blocked,true);assert.equal(ledger.attempts[0].costMicros,null);
  assert.equal(ledger.attempts[0].gateway.providerErrorHint,'invalid-structured-output');
});


test('explicit max_tokens endpoints receive one bounded output field with exact wire accounting', async () => {
  const calls = [];
  const transport = client({outputTokenField: 'max_tokens', fetcher: async (url, options) => {
    calls.push({url, options}); return response();
  }});
  const input = request(), handle = transport.prepare(input);
  input.max_completion_tokens = 99999;
  await transport.send(handle);
  const wire = calls[0].options.body, body = JSON.parse(wire);
  assert.equal(handle.outputTokenField, 'max_tokens');
  assert.equal(body.max_tokens, 4096);
  assert.equal(Object.hasOwn(body, 'max_completion_tokens'), false);
  assert.equal(handle.maxCompletionTokens, 4096);
  assert.equal(handle.requestBytes, Buffer.byteLength(wire));
  assert.equal(handle.requestSha256, createHash('sha256').update(wire).digest('hex'));
  assert.deepEqual(body.messages, request().messages);
  assert.equal(calls.length, 1);
});

test('wire output field selection preserves the neutral input contract and actual byte bound', () => {
  for (const outputTokenField of ['max_output_tokens', '', null, {}, 1]) {
    assert.throws(() => client({outputTokenField}), /invalid_gateway_limits/);
  }
  const transport = client({outputTokenField: 'max_tokens'});
  assert.throws(() => transport.prepare({...request(), max_tokens: 10}), /invalid_gateway_request/);
  assert.throws(() => transport.prepare({...request(), max_completion_tokens: -1}), /invalid_gateway_request/);
  const bytes = transport.prepare(request()).requestBytes;
  assert.doesNotThrow(() => client({outputTokenField: 'max_tokens', maxRequestBytes: bytes}).prepare(request()));
  assert.throws(() => client({outputTokenField: 'max_tokens', maxRequestBytes: bytes - 1}).prepare(request()), /gateway_request_limit/);
});

test('Mistral preserves a nested served tier and rejects conflicting tier reports', async () => {
  for (const tier of ['standard', 'priority']) {
    const body = payload(); body.usage.service_tier = tier;
    const transport = client({ fetcher: async () => response(body) });
    const result = await transport.send(transport.prepare({ ...request(), model: 'mistral/model' }));
    assert.equal(result.serviceTier, tier);
    assert.equal(result.usage.service_tier, tier);
  }
  for (const tier of [false, 1, {}, '', 'invalid tier']) {
    const body = payload(); body.usage.service_tier = tier;
    const transport = client({ fetcher: async () => response(body) });
    await assert.rejects(transport.send(transport.prepare({ ...request(), model: 'mistral/model' })), /gateway_invalid_response/);
  }
  const body = { ...payload(), service_tier: 'priority' }; body.usage.service_tier = 'standard';
  const transport = client({ fetcher: async () => response(body) });
  await assert.rejects(transport.send(transport.prepare({ ...request(), model: 'mistral/model' })), /gateway_invalid_response/);
});
