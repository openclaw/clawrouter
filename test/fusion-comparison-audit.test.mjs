import assert from 'node:assert/strict';
import test from 'node:test';
import {auditGatewayComparison, comparisonArtifactDigest} from '../scripts/fusion-comparison-audit.mjs';

const pin = 'a'.repeat(64), requestHash = 'b'.repeat(64);
const price = call => ({costMicros: call.usage.cost, normalizedMicros: call.usage.cost * 2});
function fixture() {
  const protocol = {sha256: pin, pairs: 2, expectedTests: 3, priorCostMicros: 10, campaignBudgetMicros: 100};
  const rows = [], calls = [], attempts = [], verifications = [];
  for (const [pair, arm, cost, elapsedMs] of [[1, 'candidate', 2, 4], [1, 'control', 5, 8], [2, 'candidate', 3, 5], [2, 'control', 7, 9]]) {
    const attemptId = `${pair}-${arm}`, files = [{path: 'a.go', content: `${pair}-${arm}`}];
    rows.push({pair, arm, publicPassed: true, files, elapsedMs, attemptIds: [attemptId]});
    calls.push({pair, arm, attemptId, model: 'example/model', requestSha256: requestHash, httpStatus: 200, usage: {cost}});
    attempts.push({model: 'example/model', reservationMicros: 20, costMicros: cost, httpStatus: 200,
      gateway: {attemptId, attempted: true, requestSha256: requestHash}});
    verifications.push({pair, arm, protocolSha256: pin, artifactSha256: comparisonArtifactDigest(files),
      complete: true, valid: true, passed: true, assertions: 3});
  }
  return {protocol, rows, calls, verifications, ledger: {pin, blocked: false, attempts, spentOrReservedMicros: 27}, price};
}

test('audits exact occurrences independently of response, row and grade order', () => {
  const input = fixture(); input.calls.reverse(); input.rows.reverse(); input.verifications.reverse();
  const before = structuredClone({...input, price: undefined});
  const result = auditGatewayComparison(input);
  assert.equal(result.smokeGatePassed, true); assert.equal(result.fasterPairs, 2);
  assert.deepEqual(result.candidate, {costMicros: 5, normalizedMicros: 10, elapsedMs: 9, fullPassed: 2, calls: 2});
  assert.deepEqual(result.control, {costMicros: 12, normalizedMicros: 24, elapsedMs: 17, fullPassed: 2, calls: 2});
  assert.equal(result.newCostMicros, 17); assert.equal(result.remainingMicros, 73);
  assert.deepEqual({...input, price: undefined}, before);
});

test('rejects crossed occurrences even when request hashes and model names are identical', () => {
  const input = fixture();
  [input.calls[0].attemptId, input.calls[2].attemptId] = [input.calls[2].attemptId, input.calls[0].attemptId];
  assert.throws(() => auditGatewayComparison(input), /comparison_call_mismatch/);
});

for (const [label, change] of [
  ['missing call', x => x.calls.pop()],
  ['duplicate call', x => x.calls.push(structuredClone(x.calls[0]))],
  ['unowned attempt', x => x.rows[0].attemptIds = []],
  ['reused attempt', x => x.rows[1].attemptIds = x.rows[0].attemptIds],
  ['unknown attempt', x => x.rows[0].attemptIds = ['missing']],
  ['duplicate ledger entry', x => x.ledger.attempts.push(structuredClone(x.ledger.attempts[0]))],
  ['missing row', x => x.rows.pop()],
  ['duplicate row', x => x.rows[1] = structuredClone(x.rows[0])],
  ['forged digest', x => x.calls[0].requestSha256 = 'c'.repeat(64)],
  ['wrong model', x => x.calls[0].model = 'example/other'],
  ['wrong status', x => x.calls[0].httpStatus = 400],
]) test(`rejects ${label}`, () => {
  const input = fixture(); change(input); assert.throws(() => auditGatewayComparison(input));
});

test('binds full verification to the selected artifact, not just its test count', () => {
  for (const change of [x => x.rows[0].files[0].content = 'different',
    x => x.verifications[0].artifactSha256 = x.verifications[1].artifactSha256]) {
    const input = fixture(); change(input);
    assert.throws(() => auditGatewayComparison(input), /comparison_verification_artifact_mismatch/);
  }
});

for (const [field, value] of [['complete', false], ['valid', false], ['assertions', 2], ['passed', 'yes'],
  ['skipped', 1], ['cancelled', 1], ['todo', 1], ['protocolSha256', 'c'.repeat(64)]]) {
  test(`rejects incomplete or mismatched verification ${field}`, () => {
    const input = fixture(); input.verifications[0][field] = value;
    assert.throws(() => auditGatewayComparison(input), /incomplete_comparison_verification/);
  });
}

test('requires exactly one full verification for each publicly passing selection', () => {
  const input = fixture(); input.verifications.pop();
  assert.throws(() => auditGatewayComparison(input), /missing_comparison_verification/);
  input.verifications = [...fixture().verifications, fixture().verifications[0]];
  assert.throws(() => auditGatewayComparison(input), /invalid_comparison_verifications/);
});

test('retains costs for public and full failures without manufacturing a pass', () => {
  for (const publicFailure of [true, false]) {
    const input = fixture();
    if (publicFailure) {
      input.rows[0].publicPassed = false; input.rows[0].files = null; input.verifications.shift();
    } else input.verifications[0].passed = false;
    const result = auditGatewayComparison(input);
    assert.equal(result.smokeGatePassed, false); assert.equal(result.candidate.fullPassed, 1);
    assert.equal(result.candidate.costMicros, 5); assert.equal(result.rows[0].passed, false);
  }
});

test('distinguishes known undispatched reservations from missing call receipts', () => {
  const input = fixture();
  input.ledger.attempts.push({model: 'example/model', reservationMicros: 20, costMicros: 0, httpStatus: null,
    gateway: {attemptId: 'not-sent', attempted: false, requestSha256: requestHash}});
  input.rows[0].attemptIds.push('not-sent');
  assert.equal(auditGatewayComparison(input).candidate.calls, 2);
  input.ledger.attempts.at(-1).gateway.attempted = true;
  assert.throws(() => auditGatewayComparison(input), /invalid_comparison_attempt_status/);
});

for (const [label, change] of [
  ['blocked ledger', x => x.ledger.blocked = true],
  ['unknown charge', x => x.ledger.attempts[0].costMicros = null],
  ['overspent reservation', x => x.ledger.attempts[0].reservationMicros = 1],
  ['unidentified legacy attempt', x => delete x.ledger.attempts[0].gateway.attemptId],
  ['unknown dispatch state', x => delete x.ledger.attempts[0].gateway.attempted],
  ['wrong ledger pin', x => x.ledger.pin = 'c'.repeat(64)],
  ['wrong total', x => x.ledger.spentOrReservedMicros++],
  ['exhausted campaign', x => x.protocol.campaignBudgetMicros = 20],
  ['nonfinite time', x => x.rows[0].elapsedMs = Infinity],
  ['negative cost', x => x.ledger.attempts[0].costMicros = -1],
]) test(`rejects ${label}`, () => {
  const input = fixture(); change(input); assert.throws(() => auditGatewayComparison(input));
});

test('validates claimed row metrics instead of copying them', () => {
  for (const [field, value] of [['costMicros', 0], ['normalizedMicros', 0], ['calls', 2], ['passed', false]]) {
    const input = fixture(); input.rows[0][field] = value;
    assert.throws(() => auditGatewayComparison(input), /comparison_row_mismatch/);
  }
});

test('keeps zero-priced dispatched calls distinct and accepts zero-cost estimates', () => {
  const input = fixture();
  input.calls[0].usage.cost = 0; input.ledger.attempts[0].costMicros = 0; input.ledger.spentOrReservedMicros -= 2;
  assert.equal(auditGatewayComparison(input).candidate.calls, 2);
});

test('price callbacks cannot change future call bindings and errors are redacted', () => {
  const input = fixture();
  input.price = call => { input.calls[1].attemptId = 'corrupted'; return price(call); };
  assert.equal(auditGatewayComparison(input).smokeGatePassed, true);
  for (const callback of [() => { throw Error('private provider text'); },
    () => ({get costMicros() {throw Error('private getter');}}), () => Promise.resolve({costMicros: 1, normalizedMicros: 1})]) {
    const other = fixture(); other.price = callback;
    assert.throws(() => auditGatewayComparison(other), error => error.message === 'invalid_comparison_price');
  }
});

test('rejects integer and timing accumulation overflow', () => {
  const input = fixture(); input.rows[0].elapsedMs = Number.MAX_VALUE; input.rows[2].elapsedMs = Number.MAX_VALUE;
  assert.throws(() => auditGatewayComparison(input), /comparison_time_overflow/);
  const huge = fixture(); huge.protocol.priorCostMicros = Number.MAX_SAFE_INTEGER; huge.protocol.campaignBudgetMicros = Number.MAX_SAFE_INTEGER;
  assert.throws(() => auditGatewayComparison(huge), /comparison_cost_overflow/);
});

test('summaries exclude source, completion, model and error text', () => {
  const input = fixture(); input.rows[0].files[0].content = 'private source';
  input.verifications[0].artifactSha256 = comparisonArtifactDigest(input.rows[0].files);
  input.calls[0].content = 'private completion'; input.calls[0].error = 'private error';
  const encoded = JSON.stringify(auditGatewayComparison(input));
  assert.doesNotMatch(encoded, /private|example\/model|a\.go/);
});

test('artifact digests ignore file ordering but bind names and exact bytes', () => {
  const files = [{path: 'b.go', content: 'é\r\n'}, {path: 'a.go', content: ''}];
  const before = structuredClone(files), value = comparisonArtifactDigest(files);
  assert.equal(value, comparisonArtifactDigest([...files].reverse())); assert.deepEqual(files, before);
  assert.notEqual(value, comparisonArtifactDigest([{...files[0], content: 'é\n'}, files[1]]));
  assert.notEqual(value, comparisonArtifactDigest([{...files[0], path: 'c.go'}, files[1]]));
  for (const bad of [[], [{path: '../a', content: ''}], [{path: '/a', content: ''}], [files[0], files[0]], [{path: 'a', content: 'x'.repeat(2097153)}]]) {
    assert.throws(() => comparisonArtifactDigest(bad));
  }
});

test('consumes an invalid asynchronous price rejection without exposing its error', async () => {
  const input = fixture(); input.price = async () => {throw Error('private pricing failure');};
  assert.throws(() => auditGatewayComparison(input), error => error.message === 'invalid_comparison_price');
  await new Promise(resolve => setImmediate(resolve));
});

test('audits receipts and IDs produced by the real worker adapter without network access', async () => {
  const {createGatewayWorkerInvoker} = await import('../scripts/fusion-gateway-workers.mjs');
  const {createGatewayTransport} = await import('../scripts/fusion-gateway-transport.mjs');
  const {SpendLedger} = await import('../scripts/fusion-agent-benchmark.mjs');
  const ledger = new SpendLedger({trialBudgetMicros: 1000, campaignBudgetMicros: 1000, priorCostMicros: 5}, async () => {});
  const rows = [], calls = [], verifications = [];
  let active;
  const base = createGatewayTransport({baseUrl: 'https://gateway.example', apiKey: 'test-key', fetcher: async (_, options) => {
    const body = JSON.parse(options.body), tokens = body.model === 'example/cheap' ? 1 : 4;
    return Response.json({model: 'upstream', choices: [{message: {role: 'assistant', content: 'fixed'}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 1, completion_tokens: tokens, total_tokens: 1 + tokens}});
  }});
  const transport = {prepare: base.prepare, async send(handle, options) {
    const receipt = await base.send(handle, options);
    calls.push({...active, attemptId: options.attemptId, model: handle.model, requestSha256: handle.requestSha256,
      httpStatus: receipt.metadata.httpStatus, usage: {cost: receipt.usage.total_tokens}});
    return receipt;
  }};
  const invoke = createGatewayWorkerInvoker({transport, ledger, trialId: 'comparison', quote: () => 20,
    estimate: receipt => receipt.usage.total_tokens});
  for (const pair of [1, 2]) for (const arm of pair === 1 ? ['candidate', 'control'] : ['control', 'candidate']) {
    active = {pair, arm};
    const group = await invoke([{id: 'worker', body: {model: arm === 'candidate' ? 'example/cheap' : 'example/strong',
      messages: [{role: 'user', content: 'fix'}], max_completion_tokens: 16}}]);
    const files = [{path: 'a.go', content: group.receipts[0].receipt.content}];
    rows.push({...active, publicPassed: true, files, attemptIds: group.receipts.map(row => row.attemptId), elapsedMs: arm === 'candidate' ? 4 : 8});
    verifications.push({...active, protocolSha256: pin, artifactSha256: comparisonArtifactDigest(files),
      complete: true, valid: true, passed: true, assertions: 3});
  }
  const result = auditGatewayComparison({protocol: {sha256: pin, pairs: 2, expectedTests: 3, priorCostMicros: 5, campaignBudgetMicros: 1000},
    rows, calls, verifications, ledger: {pin, blocked: ledger.blocked, attempts: ledger.attempts, spentOrReservedMicros: 5 + ledger.total()}, price});
  assert.equal(result.smokeGatePassed, true); assert.equal(result.newCostMicros, 14);
  assert.equal(new Set(calls.map(call => call.attemptId)).size, 4);
});

test('captures the reported ledger total before a pricing callback can alter it', () => {
  const input = fixture(); input.ledger.spentOrReservedMicros = 0;
  input.price = call => {input.ledger.spentOrReservedMicros = 27; return price(call);};
  assert.throws(() => auditGatewayComparison(input), /comparison_budget_mismatch/);
});

test('a failed undispatched row has no synthetic call or verification', () => {
  const input = fixture(); input.rows[0].publicPassed = false; input.rows[0].files = null;
  input.verifications.shift(); input.calls.shift();
  Object.assign(input.ledger.attempts[0], {costMicros: 0, httpStatus: null});
  input.ledger.attempts[0].gateway.attempted = false; input.ledger.spentOrReservedMicros -= 2;
  const result = auditGatewayComparison(input);
  assert.equal(result.rows[0].calls, 0); assert.equal(result.rows[0].passed, false); assert.equal(result.smokeGatePassed, false);
});

for (const [label, change] of [['too few pairs', x => x.protocol.pairs = 1],
  ['zero full-test count', x => x.protocol.expectedTests = 0],
  ['invalid protocol hash', x => x.protocol.sha256 = 'wrong'],
  ['negative previous spend', x => x.protocol.priorCostMicros = -1],
  ['informational response status', x => x.ledger.attempts[0].httpStatus = 100]]) {
  test(`rejects ${label}`, () => {
    const input = fixture(); change(input); assert.throws(() => auditGatewayComparison(input));
  });
}

test('aggregate speed improvement cannot hide one slower pair', () => {
  const input = fixture(); input.rows[2].elapsedMs = 10;
  const result = auditGatewayComparison(input);
  assert.ok(result.candidate.elapsedMs < result.control.elapsedMs);
  assert.equal(result.fasterPairs, 1); assert.equal(result.smokeGatePassed, false);
});

test('an actual-price saving cannot replace the cache-neutral cost gate', () => {
  const input = fixture(); input.price = call => ({costMicros: call.usage.cost,
    normalizedMicros: call.arm === 'candidate' ? 100 : 1});
  const result = auditGatewayComparison(input);
  assert.ok(result.candidate.costMicros < result.control.costMicros);
  assert.equal(result.smokeGatePassed, false);
});
