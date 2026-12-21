import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runDirectReviewWorkflow } from '../scripts/fusion-verified-workflow.mjs';

const good = { runtimePassed: true, compilerPassed: true };
const bad = { runtimePassed: false, compilerPassed: true, feedback: 'regression' };
const initial = { files: ['original'] };
const model = 'provider/editor';

function fixture(outputs = [], verdicts = {}) {
  const requests = [], receipts = [], checks = [];
  return { model, artifact: initial, requests, receipts, checks,
    invoke: async request => { requests.push(request); return outputs[requests.length - 1]; },
    verify: async request => { checks.push(request); return verdicts[request.stage] ?? good; },
    onStep: step => receipts.push(step) };
}

test('a passing direct edit stops after one call and includes initial cost', async () => {
  const artifact = { files: ['fixed'] }, f = fixture([{ artifact, costMicros: 7 }]);
  const result = await runDirectReviewWorkflow({ ...f, initialCostMicros: 3 });
  assert.deepEqual(result.artifact, artifact); assert.equal(result.publicPassed, true);
  assert.equal(result.costMicros, 10); assert.equal(result.followupRequested, false);
  assert.deepEqual(f.requests.map(r => r.stage), ['direct-review']);
  assert.deepEqual(f.checks.map(r => r.stage), ['initial', 'direct-review']);
  assert.equal(f.receipts.length, 1);
});

test('one follow-up and one repair per pass bound calls even when checks keep failing', async () => {
  const outputs = Array.from({ length: 4 }, (_, i) => ({ artifact: { version: i }, costMicros: i + 1 }));
  const verdicts = Object.fromEntries(['direct-review', 'direct-repair', 'followup-review', 'followup-repair'].map(s => [s, bad]));
  const f = fixture(outputs, verdicts); let decisions = 0;
  const result = await runDirectReviewWorkflow({ ...f, shouldReview: ({ artifact, inputArtifact }) => {
    decisions++; assert.deepEqual(artifact, { version: 1 }); assert.deepEqual(inputArtifact, initial); return true;
  } });
  assert.equal(decisions, 1); assert.equal(f.requests.length, 4); assert.equal(result.costMicros, 10);
  assert.equal(result.publicPassed, false); assert.deepEqual(result.artifact, { version: 3 });
  assert.deepEqual(f.requests.map(r => r.stage), ['direct-review', 'direct-repair', 'followup-review', 'followup-repair']);
  assert.deepEqual(f.requests[3].artifact, { version: 2 });
  assert.deepEqual(f.requests[3].feedback, bad);
});

test('rejected artifacts repair against the last usable input but remain rejected at the limit', async () => {
  const f = fixture([{ artifact: null, costMicros: 5, feedback: { rejectedBatch: 'ambiguous' } },
    { artifact: null, costMicros: 7, feedback: 'still rejected' }]);
  const result = await runDirectReviewWorkflow({ ...f, shouldReview: () => assert.fail('null follow-up') });
  assert.deepEqual(f.requests[1].artifact, initial);
  assert.deepEqual(f.requests[1].feedback, { runtimePassed: false, compilerPassed: false,
    feedback: { rejectedBatch: 'ambiguous' } });
  assert.equal(result.artifact, null); assert.equal(result.publicPassed, false);
  assert.equal(result.costMicros, 12); assert.equal(f.checks.length, 1);
});

test('a rejected follow-up never restores the passing first edit', async () => {
  const f = fixture([{ artifact: { version: 1 }, costMicros: 2 }, { artifact: null, costMicros: 3 },
    { artifact: null, costMicros: 4 }]);
  const result = await runDirectReviewWorkflow({ ...f, shouldReview: () => true });
  assert.equal(result.artifact, null); assert.equal(result.costMicros, 9);
  assert.deepEqual(f.requests[2].artifact, { version: 1 });
});

test('missing initial artifacts do not invoke or verify a model', async () => {
  const f = fixture();
  const result = await runDirectReviewWorkflow({ ...f, artifact: null, initialCostMicros: 4 });
  assert.equal(f.requests.length, 0); assert.equal(f.checks.length, 0);
  assert.equal(result.artifact, null); assert.equal(result.costMicros, 4);
});

test('callbacks receive isolated snapshots of the artifact, verdict and initial reference', async () => {
  const produced = { files: ['revision'] }, verdict = { ...good, detail: ['verified'] };
  const f = fixture([{ artifact: produced, costMicros: 1 }], { 'direct-review': verdict });
  const result = await runDirectReviewWorkflow({ ...f, verify: request => {
    request.artifact.files.push('mutated'); return request.stage === 'initial' ? good : verdict;
  }, shouldReview: ({ artifact, verification, inputArtifact }) => {
    artifact.files.push('mutated'); verification.detail.push('mutated'); inputArtifact.files.push('mutated'); return false;
  } });
  assert.deepEqual(result.artifact, produced); assert.deepEqual(result.verification, verdict);
  assert.deepEqual(initial, { files: ['original'] });
  assert.deepEqual(verdict.detail, ['verified']);
});

test('invalid receipts, decisions and observer failures stop without another call', async () => {
  for (const output of [{ costMicros: 1 }, { artifact: undefined, costMicros: 1 },
    { artifact: {}, costMicros: -1 }, { artifact: {}, costMicros: 1.5 }]) {
    const f = fixture([output]);
    await assert.rejects(runDirectReviewWorkflow(f), /invalid_generation_receipt/);
    assert.equal(f.requests.length, 1);
  }
  for (const decision of [null, 0, 'false', {}]) {
    const f = fixture([{ artifact: {}, costMicros: 1 }]);
    await assert.rejects(runDirectReviewWorkflow({ ...f, shouldReview: () => decision }), /invalid_followup_decision/);
    assert.equal(f.requests.length, 1);
  }
  const f = fixture([{ artifact: {}, costMicros: 1 }]);
  await assert.rejects(runDirectReviewWorkflow({ ...f, onStep: () => { throw Error('receipt failed'); } }), /receipt failed/);
  assert.equal(f.requests.length, 1);
});

test('verification cannot rewrite an already accounted provider cost', async () => {
  const generated = { artifact: { files: ['fixed'] }, costMicros: 7 };
  const f = fixture([generated]);
  const result = await runDirectReviewWorkflow({ ...f, initialCostMicros: 3,
    verify: ({ stage }) => { if (stage !== 'initial') generated.costMicros = 999; return good; } });
  assert.equal(result.costMicros, 10);
  assert.equal(result.steps[0].costMicros, 7);
  assert.equal(f.receipts[0].costMicros, 7);
});

test('invalid options, cost overflow and verification failures fail closed', async () => {
  for (const options of [{ model: '' }, { maxRepairAttempts: 2 }, { initialCostMicros: -1 }, { deadlineMs: 0 }]) {
    const f = fixture();
    await assert.rejects(runDirectReviewWorkflow({ ...f, ...options }), /invalid_direct_review_workflow/);
    assert.equal(f.requests.length, 0);
  }
  const overflow = fixture([{ artifact: {}, costMicros: 1 }]);
  await assert.rejects(runDirectReviewWorkflow({ ...overflow, initialCostMicros: Number.MAX_SAFE_INTEGER }), /invalid_generation_receipt/);
  const invalid = fixture([{ artifact: {}, costMicros: 1 }], { 'direct-review': {} });
  await assert.rejects(runDirectReviewWorkflow(invalid), /invalid_verification_receipt/);
  assert.equal(invalid.requests.length, 1);
});

test('abort prevents dispatch, interrupts pending work and does not start a repair', async () => {
  const aborted = new AbortController(); aborted.abort(Error('already stopped'));
  const f = fixture();
  await assert.rejects(runDirectReviewWorkflow({ ...f, signal: aborted.signal }), /already stopped/);
  assert.equal(f.requests.length, 0);
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(runDirectReviewWorkflow({ model, artifact: initial, verify: () => good,
    signal: controller.signal, invoke: ({ signal }) => {
      calls++; assert.equal(signal.aborted, false); queueMicrotask(() => controller.abort(Error('stopped')));
      return new Promise(() => {});
    } }), /stopped/);
  assert.equal(calls, 1);
});

test('a regressing final edit retains the passing input and accounts for the failed attempt', async () => {
  const f = fixture([{ artifact: { files: ['broken'] }, costMicros: 7 }], { 'direct-review': bad });
  const result = await runDirectReviewWorkflow({ ...f, retainPassingOnRegression: true, maxRepairAttempts: 0, initialCostMicros: 3 });
  assert.deepEqual(result.artifact, initial);
  assert.deepEqual(result.verification, good);
  assert.equal(result.publicPassed, true);
  assert.equal(result.retainedFrom, 'initial');
  assert.equal(result.costMicros, 10);
  assert.deepEqual(result.steps, f.receipts);
  assert.equal(result.steps[0].runtimePassed, false);
  assert.equal(f.requests.length, 1);
});

test('a failed follow-up returns the latest passing edit and charges every attempted repair', async () => {
  const fixed = { files: ['fixed'] };
  const f = fixture([{artifact: fixed, costMicros: 1}, {artifact: initial, costMicros: 2}, {artifact: initial, costMicros: 3}],
    { initial: bad, 'followup-review': bad, 'followup-repair': bad });
  const result = await runDirectReviewWorkflow({ ...f, shouldReview: () => true, retainPassingOnRegression: true });
  assert.deepEqual(result.artifact, fixed);
  assert.equal(result.retainedFrom, 'direct-review');
  assert.equal(result.costMicros, 6);
  assert.deepEqual(f.requests.map(r => r.stage), ['direct-review', 'followup-review', 'followup-repair']);
  assert.deepEqual(f.requests[2].feedback, bad);
});

test('retention needs a previously passing artifact and an evaluated regression', async () => {
  const candidate = { files: ['changed'] };
  for (const [artifact, verdicts] of [[candidate, { initial: bad, 'direct-review': bad }], [null, {}], [candidate, {}]]) {
    const f = fixture([{ artifact, costMicros: 1 }], verdicts);
    const result = await runDirectReviewWorkflow({ ...f, maxRepairAttempts: 0, retainPassingOnRegression: true });
    assert.deepEqual(result.artifact, artifact);
    assert.equal(result.retainedFrom, null);
  }
  const f = fixture();
  await assert.rejects(runDirectReviewWorkflow({ ...f, retainPassingOnRegression: 1 }), /invalid_direct_review_workflow/);
  assert.equal(f.checks.length, 0);
  assert.equal(f.requests.length, 0);
});

test('pretty-bytes replay keeps the regressing edit out without hiding the successful edit', async () => {
  const url = new URL('../benchmarks/fusion/fixtures/large-writer-critic/locale-results.json', import.meta.url);
  const study = JSON.parse(readFileSync(url, 'utf8'));
  const before = { patches: [study.initial_edit] };
  const observed = [];
  for (const arm of study.arms) {
    const after = { patches: [study.initial_edit, arm.edit] };
    const result = await runDirectReviewWorkflow({
      model: arm.model, artifact: before, retainPassingOnRegression: true, maxRepairAttempts: 0,
      invoke: () => ({ artifact: after, costMicros: 0 }),
      verify: ({artifact}) => {
        const publicCheck = artifact.patches.length === 1 ? study.baseline.public : arm.raw.public;
        return { compilerPassed: publicCheck.executable, runtimePassed: publicCheck.passed === publicCheck.total };
      },
    });
    assert.equal(result.steps.length, 1);
    const retained = result.retainedFrom === 'initial';
    assert.deepEqual(result.artifact, retained ? before : after);
    const selected = retained ? study.baseline : arm.raw;
    observed.push([arm.model.split(':')[0], arm.treatment, retained, selected.upstream.passed, selected.transfer.passed]);
  }
  assert.deepEqual(observed, [
    ['qwen3-coder-next', 'counts_only', false, 19, 96],
    ['qwen3-coder-next', 'counterexample', false, 18, 80],
    ['llama3.3', 'counts_only', true, 18, 80],
    ['llama3.3', 'counterexample', false, 18, 80],
  ]);
});

test('retention rejects shared-backed inputs before verification and shared verification feedback before dispatch', async () => {
  const view = new Uint8Array(new SharedArrayBuffer(2));
  const nested = new Map([[view, 1]]);
  nested.set('self', nested);
  for (const [artifact, verdict] of [[nested, good], [initial, { ...good, feedback: new Set([view]) }]]) {
    const f = fixture([], { initial: verdict });
    await assert.rejects(runDirectReviewWorkflow({ ...f, artifact, retainPassingOnRegression: true }), /shared_review_data/);
    assert.equal(f.requests.length, 0);
    assert.equal(f.checks.length, artifact === nested ? 0 : 1);
  }
});
