import assert from 'node:assert/strict';
import test from 'node:test';
import { createGatewayWorkerInvoker, drainGatewayWorkers } from '../scripts/fusion-gateway-workers.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';
import { runNativeCascade } from '../scripts/fusion-native-cascade.mjs';
import { composeScopedEdits } from '../scripts/fusion-verified-edit-union.mjs';
import { applyAnchoredEdits } from '../scripts/fusion-anchored-edits.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const request = (id = 'first', model = 'example/cheap', content = 'fix') => ({ id,
  body: { model, messages: [{ role: 'user', content }], max_completion_tokens: 128 } });
const completion = (content = 'answer', tokens = 3) => Response.json({ model: 'upstream', service_tier: 'default',
  choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 2, completion_tokens: tokens, total_tokens: 2 + tokens } },
{ headers: { 'x-clawrouter-request-id': 'req-123', 'x-clawrouter-upstream-provider': 'example' } });
function setup({ fetcher = async () => completion(), persist = async () => {}, trial = 100, campaign = 1000,
  quote = () => 20, estimate = receipt => receipt.usage.total_tokens, pricingTimeoutMs = 30000 } = {}) {
  const ledger = new SpendLedger({ trialBudgetMicros: trial, campaignBudgetMicros: campaign, priorCostMicros: 0 }, persist);
  const transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher });
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId: 'trial', quote, estimate, pricingTimeoutMs });
  return { ledger, transport, invoke };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('persists every reservation before concurrent dispatch, then settles every member', async () => {
  const pending = [], snapshots = [];
  const state = setup({ persist: async () => { snapshots.push(structuredClone(state.ledger.attempts)); },
    fetcher: () => {
      assert.equal(state.ledger.total(), 40);
      assert.equal(snapshots.at(-1).filter(a => a.gateway?.requestSha256).length, 2);
      return new Promise(resolve => { pending.push(resolve); });
    } });
  const running = state.invoke([request(), request('second')]);
  await tick(); assert.equal(pending.length, 2);
  pending[1](completion('second', 4)); pending[0](completion());
  const result = await running;
  assert.equal(result.costMicros, 11);
  assert.equal(result.costBasis, 'gateway_client_estimate');
  assert.equal(state.ledger.total(), 11);
  assert.deepEqual(result.receipts.map(r => r.id), ['first', 'second']);
  assert.equal(result.attempts[0].metadata.routerRequestId, 'req-123');
  assert.equal(state.ledger.blocked, false);
});

test('truncated workers persist output limits and reported reasoning counts', async () => {
  for (const reasoningTokens of [4, 0, undefined]) {
    const state = setup({ fetcher: async () => Response.json({
      model: 'upstream', choices: [{ finish_reason: 'length', message: { role: 'assistant', content: 'partial edit' } }],
      usage: { prompt_tokens: 2, completion_tokens: 4, total_tokens: 6,
        ...(reasoningTokens === undefined ? {} : { completion_tokens_details: { reasoning_tokens: reasoningTokens } }) },
    }) });
    const result = await state.invoke([request()]);
    const expected = { maxCompletionTokens: 128, completionTokens: 4,
      ...(reasoningTokens === undefined ? {} : { reasoningTokens }) };
    assert.deepEqual(result.attempts[0].metadata.truncation, expected);
    assert.deepEqual(state.ledger.attempts[0].gateway.truncation, expected);
    assert.equal(state.ledger.attempts[0].costMicros, 6);
    assert.ok(!JSON.stringify(state.ledger.attempts).includes('partial edit'));
  }

  const completed = setup();
  const result = await completed.invoke([request()]);
  assert.ok(!Object.hasOwn(result.attempts[0].metadata, 'truncation'));
});

test('a rejected group budget sends nothing and releases only its undispatched reservations', async () => {
  let calls = 0;
  const state = setup({ trial: 30, fetcher: async () => { calls++; return completion(); } });
  await assert.rejects(state.invoke([request(), request('second')]), /gateway_group_reservation_failed/);
  assert.equal(calls, 0); assert.equal(state.ledger.total(), 0); assert.equal(state.ledger.blocked, false);
  await state.invoke([request('third')]); assert.equal(calls, 1);
});

test('unknown failed call stays reserved; successful sibling still settles before failure', async () => {
  let resolveSibling, calls = 0;
  const state = setup({ fetcher: async () => {
    calls++;
    if (calls === 1) throw new Error('private URL, prompt and key');
    return new Promise(resolve => { resolveSibling = resolve; });
  } });
  const running = state.invoke([request(), request('second')]);
  let finished = false; void running.catch(() => { finished = true; });
  await tick(); assert.equal(finished, false);
  resolveSibling(completion('private generated code'));
  await assert.rejects(running, error => {
    assert.equal(error.message, 'gateway_group_accounting_failed');
    assert.deepEqual(error.attempts.map(a => a.costMicros), [null, 5]);
    assert.doesNotMatch(JSON.stringify(error), /private|generated|fake-key/); return true;
  });
  assert.equal(state.ledger.total(), 25); assert.equal(state.ledger.blocked, true);
  await assert.rejects(state.invoke([request('third')]), /gateway_group_accounting_blocked/);
  assert.equal(calls, 2);
});

test('pricing failures and over-reservation estimates block future calls without abandoning siblings', async () => {
  for (const bad of [NaN, 50]) {
    const state = setup({ estimate: (_, id) => id === 'first' ? bad : 5 });
    await assert.rejects(state.invoke([request(), request('second')]), /gateway_group_accounting_failed/);
    assert.equal(state.ledger.attempts[1].costMicros, 5);
    assert.equal(state.ledger.blocked, true);
    assert.equal(state.ledger.attempts[0].costMicros, Number.isNaN(bad) ? null : bad);
    assert.equal(state.ledger.attempts[0].gateway.estimateFailure, Number.isNaN(bad) ? 'invalid_estimate' : undefined);
  }
});

test('failed post-dispatch estimates persist bounded diagnostic codes', async () => {
  const opaque = { get message() { throw new Error('private billing details'); } };
  for (const [error, expected] of [
    [new Error('gateway_pricing_usage_unqualified'), 'gateway_pricing_usage_unqualified'],
    [new Error('gateway_pricing_identity_unqualified: private billing details'), 'estimate_failed'],
    [opaque, 'estimate_failed'],
  ]) {
    const state = setup({ estimate: (_, id) => {
      if (id === 'first') throw error;
      return 5;
    } });
    await assert.rejects(state.invoke([request(), request('second')]), failure => {
      assert.equal(failure.message, 'gateway_group_accounting_failed');
      assert.equal(failure.attempts[0].metadata.estimateFailure, expected);
      assert.doesNotMatch(JSON.stringify(failure.attempts), /private billing details/);
      return true;
    });
    assert.equal(state.ledger.attempts[0].gateway.estimateFailure, expected);
    assert.equal(state.ledger.attempts[1].gateway.estimateFailure, undefined);
    assert.deepEqual(state.ledger.attempts.map(a => a.costMicros), [null, 5]);
    assert.equal(state.ledger.total(), 25);
    assert.equal(state.ledger.blocked, true);
  }
});

test('groups sharing a ledger queue behind unknown outcomes, including different invokers', async () => {
  let finish, calls = 0;
  const state = setup({ fetcher: () => { calls++; return new Promise(resolve => { finish = resolve; }); } });
  const other = createGatewayWorkerInvoker({ transport: state.transport, ledger: state.ledger,
    trialId: 'other', quote: () => 20, estimate: () => 5 });
  const first = state.invoke([request()]);
  const second = other([request('queued')]);
  await tick(); assert.equal(calls, 1);
  finish(Response.json({ missing: 'usage' }));
  await assert.rejects(first, /gateway_group_accounting_failed/);
  await assert.rejects(second, /gateway_group_accounting_blocked/);
  assert.equal(calls, 1);
});

test('a missing OpenAI JSON instruction stops the whole group before pricing or reservation', async () => {
  let quotes = 0, sends = 0;
  const state = setup({quote: () => { quotes++; return 20; }, fetcher: async () => { sends++; return completion(); }});
  const review = request('review', 'openai/reviewer', 'Return an object with a cases field.');
  review.body.response_format = {type: 'json_object'};
  await assert.rejects(state.invoke([request(), review]), /gateway_group_preflight_failed/);
  assert.equal(quotes, 0);
  assert.equal(sends, 0);
  assert.deepEqual(state.ledger.attempts, []);
  assert.equal(state.ledger.blocked, false);
});

test('request and quote failures happen before any reservation or dispatch', async () => {
  for (const requests of [[], [request(), request()], [request('bad id')], [request('first', 'clawrouter/fusion')]]) {
    const state = setup({ fetcher: () => assert.fail('no dispatch') });
    await assert.rejects(state.invoke(requests), /gateway_group_preflight_failed/);
    assert.equal(state.ledger.attempts.length, 0);
  }
  const state = setup({ quote: (_, id) => id === 'second' ? NaN : 20 });
  await assert.rejects(state.invoke([request(), request('second')]), /gateway_group_preflight_failed/);
  assert.equal(state.ledger.attempts.length, 0);
});

test('pre-abort and cancellation during reservation never dispatch or invent a billed call', async () => {
  const controller = new AbortController(); controller.abort('private reason');
  const state = setup({ fetcher: () => assert.fail('no dispatch') });
  await assert.rejects(state.invoke([request()], { signal: controller.signal }), /gateway_group_aborted/);
  assert.equal(state.ledger.attempts.length, 0);
  const during = new AbortController();
  const reserved = setup({ fetcher: () => assert.fail('no dispatch'), persist: async () => during.abort() });
  await assert.rejects(reserved.invoke([request(), request('second')], { signal: during.signal }), /gateway_group_reservation_failed/);
  assert.equal(reserved.ledger.total(), 0);
});

test('persistence failure blocks dispatch and cannot be mistaken for a successful rollback', async () => {
  const state = setup({ persist: async () => { throw new Error('private disk path'); }, fetcher: () => assert.fail('no dispatch') });
  await assert.rejects(state.invoke([request()]), error => error.message === 'gateway_group_accounting_failed'
    && !JSON.stringify(error).includes('private'));
  assert.equal(state.ledger.blocked, true);
});

test('abort after all reservations settles explicitly unattempted calls at zero', async () => {
  const controller = new AbortController();
  let persists = 0;
  const state = setup({ fetcher: () => assert.fail('no dispatch'), persist: async () => {
    if (++persists === 3) controller.abort();
  } });
  await assert.rejects(state.invoke([request(), request('second')], { signal: controller.signal }), /gateway_group_failed/);
  assert.deepEqual(state.ledger.attempts.map(a => a.costMicros), [0, 0]);
  assert.equal(state.ledger.blocked, false);
});

test('a synchronous send failure is joined and cannot abandon a started sibling', async () => {
  const state = setup();
  const invoke = createGatewayWorkerInvoker({
    ledger: state.ledger, trialId: 'sync-failure', quote: () => 20, estimate: () => 5,
    transport: { prepare: state.transport.prepare, send: handle => {
      if (handle.model === 'example/fail') throw new Error('private failure');
      return state.transport.send(handle);
    } },
  });
  await assert.rejects(invoke([request('first', 'example/fail'), request('second')]), /gateway_group_accounting_failed/);
  assert.deepEqual(state.ledger.attempts.map(a => a.costMicros), [null, 5]);
});

test('estimation receives usage and served tier without completion content', async () => {
  const state = setup({ estimate: receipt => {
    assert.equal(receipt.serviceTier, 'default'); assert.equal(receipt.content, undefined);
    receipt.usage.total_tokens = 999; return 5;
  } });
  const result = await state.invoke([request()]);
  assert.equal(result.receipts[0].receipt.usage.total_tokens, 5);
});

test('aborting a stalled estimator retains its reservation and settles an independent sibling', async () => {
  const controller = new AbortController();
  const state = setup({ estimate: (_, id) => id === 'first' ? new Promise(() => {}) : 5 });
  const pending = state.invoke([request(), request('second')], { signal: controller.signal });
  await tick(); controller.abort();
  await assert.rejects(pending, /gateway_group_accounting_failed/);
  assert.deepEqual(state.ledger.attempts.map(a => a.costMicros), [null, 5]);
  assert.equal(state.ledger.attempts[0].gateway.estimateFailure, 'pricing_aborted');
  assert.equal(state.ledger.blocked, true);
});

test('an estimator deadline prevents an un-signalled callback from blocking the queue forever', async () => {
  const state = setup({ estimate: () => new Promise(() => {}), pricingTimeoutMs: 5 });
  await assert.rejects(state.invoke([request()]), /gateway_group_accounting_failed/);
  assert.equal(state.ledger.total(), 20); assert.equal(state.ledger.blocked, true);
});

test('aborting a stalled quote sends nothing and creates no reservations', async () => {
  const controller = new AbortController();
  const state = setup({ quote: () => new Promise(() => {}), fetcher: () => assert.fail('no dispatch') });
  const pending = state.invoke([request()], { signal: controller.signal });
  await tick(); controller.abort();
  await assert.rejects(pending, /gateway_group_preflight_failed/);
  assert.equal(state.ledger.attempts.length, 0);
});

test('drains group accounting after an enclosing cascade aborts', async () => {
  const controller = new AbortController();
  let started;
  const dispatched = new Promise(resolve => { started = resolve; });
  const state = setup({ fetcher: () => { started(); return new Promise(() => {}); } });
  const cascade = runNativeCascade({ draftModel: 'example/cheap', fallbackModel: 'example/strong',
    expectedTests: 1, signal: controller.signal,
    invokeAndVerify: async ({ model, signal }) => {
      await state.invoke([request('worker', model)], { signal });
      assert.fail('no artifact after abort');
    } });
  await dispatched; controller.abort(new Error('operator cancelled'));
  await assert.rejects(cascade);
  await drainGatewayWorkers(state.ledger);
  assert.equal(state.ledger.total(), 20); assert.equal(state.ledger.blocked, true);
});

for (const failInitial of [false, true]) test(`connects scoped workers to the existing verified cascade, fallback=${failInitial}`, async () => {
  const task = { editPaths: ['first.js', 'second.js'] };
  const originals = task.editPaths.map(path => ({ path, content: 'broken' }));
  const expectedDigests = Object.fromEntries(originals.map(file => [file.path, hash(file.content)]));
  const seen = [];
  const state = setup({ fetcher: async (_, options) => {
    const body = JSON.parse(options.body); seen.push(body);
    const paths = body.model === 'example/strong' ? task.editPaths : failInitial ? [] : [body.messages[0].content];
    const edits = paths.map(path => ({ path, startLine: 1, search: 'broken', replace: 'fixed' }));
    return completion(JSON.stringify(edits));
  } });
  const verify = files => files.every(file => file.content === 'fixed');
  const result = await runNativeCascade({ draftModel: 'example/cheap', fallbackModel: 'example/strong', expectedTests: 2,
    invokeAndVerify: async ({ phase, model, signal }) => {
      const workers = phase === 'initial' ? task.editPaths.map((path, i) => request(`worker-${i}`, model, path))
        : [request('fallback', model, 'original whole task')];
      const group = await state.invoke(workers, { signal });
      let files;
      if (phase === 'initial') {
        const merged = await composeScopedEdits({ task, originals, expectedDigests,
          workers: group.receipts.map((row, i) => ({ id: row.id, path: task.editPaths[i], edits: JSON.parse(row.receipt.content) })), verify });
        files = merged.files;
      } else files = applyAnchoredEdits(task, originals, expectedDigests, JSON.parse(group.receipts[0].receipt.content));
      return { artifact: files, tests: files ? { valid: true, assertions: 2, passed: verify(files) } : null,
        costMicros: group.costMicros };
    } });
  assert.equal(result.passed, true);
  assert.deepEqual(seen.map(body => body.model), failInitial ? ['example/cheap', 'example/cheap', 'example/strong'] : ['example/cheap', 'example/cheap']);
  if (failInitial) assert.equal(seen[2].messages[0].content, 'original whole task');
  assert.equal(state.ledger.total(), failInitial ? 15 : 10);
});

test('attempt IDs correlate repeated requests completed in reverse order', async () => {
  const pending = [], dispatched = [], snapshots = [];
  const state = setup({persist: () => snapshots.push(structuredClone(state.ledger.attempts))});
  const transport = {...state.transport, send(handle, options) {
    dispatched.push(options.attemptId);
    const saved = snapshots.at(-1).find(row => row.gateway.attemptId === options.attemptId);
    assert.ok(saved); assert.equal(saved.gateway.requestSha256, handle.requestSha256);
    return new Promise(resolve => pending.push(() => resolve({model: handle.model, reportedModel: 'upstream',
      serviceTier: 'default', usage: {total_tokens: 5}, disposition: 'complete', content: 'fixed', metadata: {httpStatus: 200}})));
  }};
  const invoke = createGatewayWorkerInvoker({transport, ledger: state.ledger, trialId: 'trial', quote: () => 20,
    estimate: () => 5});
  const running = invoke([request('left'), request('right')]);
  await tick(); assert.equal(pending.length, 2); pending[1](); pending[0]();
  const result = await running;
  assert.equal(new Set(dispatched).size, 2);
  assert.equal(state.ledger.attempts[0].gateway.requestSha256, state.ledger.attempts[1].gateway.requestSha256);
  assert.deepEqual(result.receipts.map(row => row.attemptId), dispatched);
  assert.deepEqual(result.attempts.map(row => row.metadata.attemptId), dispatched);
  assert.deepEqual(state.ledger.attempts.map(row => row.gateway.attemptId), dispatched);
});

test('provider metadata cannot overwrite local reservation identity', async () => {
  const state = setup(); let supplied;
  const invoke = createGatewayWorkerInvoker({ledger: state.ledger, trialId: 'trial', quote: () => 20, estimate: () => 5,
    transport: {...state.transport, send: async (handle, options) => {
      supplied = options.attemptId;
      return {model: handle.model, reportedModel: 'upstream', serviceTier: null, usage: {}, content: '',
        metadata: {httpStatus: 200, attempted: false, attemptId: 'foreign', workerId: 'foreign', requestSha256: 'foreign'}};
    }}});
  const result = await invoke([request()]);
  assert.equal(result.receipts[0].attemptId, supplied);
  assert.equal(state.ledger.attempts[0].gateway.attemptId, supplied);
  assert.equal(state.ledger.attempts[0].gateway.workerId, 'first');
  assert.equal(state.ledger.attempts[0].gateway.attempted, true);
  assert.notEqual(state.ledger.attempts[0].gateway.requestSha256, 'foreign');
});

test('failed adapters retain only finite error diagnostics without settling the charge', async () => {
  const state = setup();
  const invoke = createGatewayWorkerInvoker({ledger: state.ledger, trialId: 'trial', quote: () => 20, estimate: () => 5,
    transport: {...state.transport, send: async () => {
      throw Object.assign(new Error('private error'), {attempted: true, metadata: {httpStatus: 400,
        providerErrorType: 'invalid_request_error', providerErrorField: 'private_field', providerErrorFieldSource: 'param',
        providerErrorHint: 'private_hint', privateBody: 'private prompt'}});
    }}});
  await assert.rejects(invoke([request()]), error => {
    assert.equal(error.attempts[0].metadata.providerErrorType, 'invalid_request_error');
    assert.equal(error.attempts[0].metadata.providerErrorField, undefined);
    assert.doesNotMatch(JSON.stringify(error), /private/);
    return true;
  });
  assert.equal(state.ledger.blocked, true); assert.equal(state.ledger.attempts[0].costMicros, null);
});

test('a broken optional diagnostic getter cannot abandon sibling settlement', async () => {
  const state = setup(); let calls = 0;
  const invoke = createGatewayWorkerInvoker({ledger: state.ledger, trialId: 'trial', quote: () => 20, estimate: () => 5,
    transport: {...state.transport, send: async (handle, options) => {
      if (++calls > 1) return state.transport.send(handle, options);
      const metadata = {httpStatus: 400};
      Object.defineProperty(metadata, 'providerErrorType', {get() {throw Error('private getter');}});
      throw Object.assign(new Error('private error'), {attempted: true, metadata});
    }}});
  await assert.rejects(invoke([request(), request('second')]), error => {
    assert.deepEqual(error.attempts.map(attempt => attempt.costMicros), [null, 5]);
    assert.doesNotMatch(JSON.stringify(error), /private/);
    return true;
  });
  assert.equal(state.ledger.total(), 25);
});

test('diagnostic values are read once before validation and ledger retention', async () => {
  const state = setup(), reads = {};
  const expected = {providerErrorType: 'invalid_request_error', providerErrorField: 'speed',
    providerErrorFieldSource: 'param', providerErrorHint: 'insufficient-credit'};
  const metadata = {httpStatus: 400};
  for (const [key, value] of Object.entries(expected)) Object.defineProperty(metadata, key, {
    get() {reads[key] = (reads[key] ?? 0) + 1; return reads[key] === 1 ? value : 'private';},
  });
  const invoke = createGatewayWorkerInvoker({ledger: state.ledger, trialId: 'trial', quote: () => 20, estimate: () => 5,
    transport: {...state.transport, send: async () => {
      throw Object.assign(new Error('private error'), {attempted: true, metadata});
    }}});
  await assert.rejects(invoke([request()]), error => {
    for (const [key, value] of Object.entries(expected)) {
      assert.equal(error.attempts[0].metadata[key], value);
      assert.equal(reads[key], 1);
    }
    assert.doesNotMatch(JSON.stringify(error), /private/);
    return true;
  });
});

test('fresh IDs preserve old ledger entries and remain distinct across invokers', async () => {
  const state = setup();
  state.ledger.attempts.push({trialId: 'old', model: 'example/cheap', reservationMicros: 20, costMicros: 0, httpStatus: null});
  const old = structuredClone(state.ledger.attempts[0]);
  const first = await state.invoke([request()]);
  const other = createGatewayWorkerInvoker({transport: state.transport, ledger: state.ledger, trialId: 'other', quote: () => 20, estimate: () => 5});
  const second = await other([request()]);
  assert.deepEqual(state.ledger.attempts[0], old);
  assert.notEqual(first.receipts[0].attemptId, second.receipts[0].attemptId);
});

test('rolled-back undispatched reservations retain IDs after persistence fails', async () => {
  let saves = 0;
  const state = setup({persist: () => { if (++saves === 1) throw Error('write failed'); }, fetcher: () => assert.fail('no dispatch')});
  await assert.rejects(state.invoke([request()]), /gateway_group_reservation_failed/);
  const [attempt] = state.ledger.attempts;
  assert.equal(attempt.costMicros, 0); assert.equal(attempt.httpStatus, null);
  assert.equal(attempt.gateway.attempted, false);
  assert.match(attempt.gateway.attemptId, /^[0-9a-f-]{36}$/);
});
