import assert from 'node:assert/strict';
import test from 'node:test';
import { runMentoredWorkflow } from '../scripts/fusion-verified-workflow.mjs';

const good = { runtimePassed: true, compilerPassed: true };
const bad = { runtimePassed: true, compilerPassed: false, feedback: 'undefined name' };
function fixture() {
  const requests = [], steps = [];
  return { models: { mentor: 'provider-a/mentor', worker: 'provider-b/tiny' }, artifact: { code: 'initial' },
    initialCostMicros: 5, requests, steps,
    invoke: async request => {
      requests.push(structuredClone({ ...request, signal: undefined }));
      return request.stage === 'mentor-review' ? { findings: [{ reason: 'missing behavior' }], costMicros: 7 }
        : { artifact: { code: request.stage }, costMicros: 3 };
    },
    verify: async ({ stage }) => stage === 'worker-revision' ? bad : good,
    onStep: step => steps.push(step) };
}

test('mentor and tiny worker preserve feedback, use at most three calls and include initial cost', async () => {
  const f = fixture(), result = await runMentoredWorkflow(f);
  assert.deepEqual(f.requests.map(r => [r.stage, r.model]), [
    ['mentor-review', 'provider-a/mentor'], ['worker-revision', 'provider-b/tiny'], ['worker-repair', 'provider-b/tiny']]);
  assert.deepEqual(f.requests[1].artifact, f.artifact);
  assert.deepEqual(f.requests[1].feedback, good);
  assert.deepEqual(f.requests[2].artifact, { code: 'worker-revision' });
  assert.deepEqual(f.requests[2].feedback, bad);
  assert.deepEqual(f.requests[1].findings, f.requests[2].findings);
  assert.equal(result.costMicros, 18);
  assert.equal(result.publicPassed, true);
  assert.equal(result.reviewStatus, 'findings');
  assert.deepEqual(result.steps, f.steps);
  assert.ok(f.steps.every(s => !('artifact' in s) && !('findings' in s) && !('feedback' in s)));
});

test('empty and rejected reviews remain distinct and never dispatch a worker', async () => {
  for (const findings of [[], null]) {
    const f = fixture();
    f.invoke = async request => { f.requests.push(request); return { findings, costMicros: 7 }; };
    const result = await runMentoredWorkflow(f);
    assert.equal(result.reviewStatus, findings === null ? 'rejected' : 'empty');
    assert.equal(result.publicPassed, true);
    assert.equal(result.costMicros, 12);
    assert.deepEqual(result.artifact, f.artifact);
    assert.equal(f.requests.length, 1);
  }
});

test('null initial artifact makes no calls but preserves prior cost', async () => {
  const f = fixture();
  f.verify = f.invoke = () => assert.fail('no usable artifact');
  const result = await runMentoredWorkflow({ ...f, artifact: null });
  assert.equal(result.publicPassed, false);
  assert.equal(result.reviewStatus, 'not-run');
  assert.equal(result.costMicros, 5);
  assert.deepEqual(result.steps, []);
});

test('failed and null revisions remain selected without silently restoring the anchor', async () => {
  for (const artifact of [null, { code: 'broken' }]) {
    const f = fixture(), invoke = f.invoke;
    f.invoke = request => request.stage === 'mentor-review' ? invoke(request)
      : (f.requests.push(request), { artifact, costMicros: 3 });
    f.verify = async () => bad;
    const result = await runMentoredWorkflow({ ...f, maxRepairAttempts: 0 });
    assert.equal(result.publicPassed, false);
    assert.deepEqual(result.artifact, artifact);
    assert.equal(result.costMicros, 15);
    assert.equal(f.requests.length, 2);
  }
  const f = fixture(), invoke = f.invoke;
  f.invoke = request => request.stage === 'mentor-review' ? invoke(request)
    : (f.requests.push(request), { artifact: null, costMicros: 3 });
  const result = await runMentoredWorkflow(f);
  assert.equal(result.artifact, null);
  assert.equal(f.requests.length, 2);
});

test('repair stops after one public failure and advisory failures do not trigger retries', async () => {
  const f = fixture(); f.verify = async () => bad;
  const result = await runMentoredWorkflow(f);
  assert.equal(result.publicPassed, false);
  assert.equal(result.artifact.code, 'worker-repair');
  assert.equal(f.requests.length, 3);
  const g = fixture(); g.verify = async () => ({ ...good, advisoryPassed: false });
  assert.equal((await runMentoredWorkflow(g)).publicPassed, true);
  assert.equal(g.requests.length, 2);
});

test('explicit admission repair retries a rejected batch against its preceding artifact once', async () => {
  const f = fixture(), invoke = f.invoke;
  const rejection = { kind: 'artifact-validation', feedback: 'ambiguous source anchor' };
  f.invoke = async request => request.stage === 'worker-repair'
    ? (f.requests.push(request), { artifact: null, rejection, costMicros: 2 }) : invoke(request);
  const result = await runMentoredWorkflow({ ...f, repairRejectedArtifact: true });
  assert.deepEqual(f.requests.map(r => r.stage), ['mentor-review', 'worker-revision', 'worker-repair', 'worker-admission-repair']);
  assert.deepEqual(f.requests[3].artifact, { code: 'worker-revision' });
  assert.deepEqual(f.requests[3].feedback, { runtimePassed: false, compilerPassed: false,
    feedback: { rejected: 'artifact-validation', diagnostics: rejection.feedback, previousVerification: bad } });
  assert.deepEqual(f.requests[3].findings, f.requests[1].findings);
  assert.equal(result.artifact.code, 'worker-admission-repair');
  assert.equal(result.publicPassed, true);
  assert.equal(result.costMicros, 20);
  assert.equal(result.steps.length, 4);
  assert.ok(result.steps.every(step => !('feedback' in step) && !('artifact' in step) && !('rejection' in step)));
});

test('admission repair is opt-in and does not retry other failures or restore a rejected result', async () => {
  for (const [enabled, rejection, expected] of [[false, { kind: 'artifact-validation', feedback: 'bad edit' }, 2],
    [true, undefined, 2], [true, { kind: 'provider-error', feedback: 'unavailable' }, 2],
    [true, { kind: 'artifact-validation', feedback: 'bad edit' }, 3]]) {
    const f = fixture(), invoke = f.invoke;
    f.invoke = async request => request.stage === 'mentor-review' ? invoke(request)
      : (f.requests.push(request), { artifact: null, rejection, costMicros: 3 });
    const result = await runMentoredWorkflow({ ...f, repairRejectedArtifact: enabled });
    assert.equal(f.requests.length, expected);
    assert.equal(result.artifact, null);
    assert.equal(result.publicPassed, false);
    assert.equal(result.costMicros, 12 + 3 * (expected - 1));
  }
});

test('admission repair errors stop and malformed rejection receipts cannot request another call', async () => {
  for (const failure of ['provider', 'missing-feedback']) {
    const f = fixture(), invoke = f.invoke;
    f.invoke = async request => {
      if (request.stage === 'mentor-review') return invoke(request);
      f.requests.push(request);
      if (request.stage === 'worker-admission-repair') throw Error('provider stopped');
      return { artifact: null, costMicros: 3,
        rejection: failure === 'missing-feedback' ? { kind: 'artifact-validation' }
          : { kind: 'artifact-validation', feedback: 'bad edit' } };
    };
    await assert.rejects(runMentoredWorkflow({ ...f, repairRejectedArtifact: true }),
      failure === 'provider' ? /provider stopped/ : /invalid_generation_receipt/);
    assert.equal(f.requests.length, failure === 'provider' ? 3 : 2);
  }
});

test('callbacks cannot mutate caller inputs, retained artifacts, findings or receipts', async () => {
  const f = fixture(), original = structuredClone(f.artifact), invoke = f.invoke;
  const review = { findings: [{ reason: 'original' }], costMicros: 7 };
  f.invoke = async request => {
    const result = await invoke(request);
    request.artifact.code = 'mutated'; request.feedback.compilerPassed = false;
    if (request.findings) request.findings[0].reason = 'mutated';
    return request.stage === 'mentor-review' ? review : result;
  };
  const verify = f.verify;
  f.verify = async request => { request.artifact.code = 'mutated'; return verify(request); };
  f.onStep = step => { step.stage = 'mutated'; review.findings[0].reason = 'later mutation'; };
  const result = await runMentoredWorkflow(f);
  assert.deepEqual(f.artifact, original);
  assert.equal(result.artifact.code, 'worker-repair');
  assert.equal(f.requests[2].findings[0].reason, 'original');
  assert.equal(result.steps[0].stage, 'mentor-review');
});

test('invalid options fail before callbacks', async () => {
  for (const options of [{ artifact: undefined }, { models: { mentor: '', worker: 'tiny' } },
    { initialCostMicros: -1 }, { initialCostMicros: 1.5 }, { maxRepairAttempts: 2 },
    { maxRepairAttempts: null }, { repairRejectedArtifact: null }, { repairRejectedArtifact: 1 },
    { deadlineMs: 0 }, { deadlineMs: 1800001 }, { invoke: null }, { verify: null }]) {
    const f = fixture();
    await assert.rejects(runMentoredWorkflow({ ...f, ...options }), /invalid_mentored_workflow/);
    assert.equal(f.requests.length, 0);
  }
});

test('verification cannot change a previously accounted provider cost', async () => {
  const f = fixture(), invoke = f.invoke;
  let receipt;
  f.invoke = async request => { receipt = await invoke(request); return receipt; };
  f.verify = async () => { if (receipt) receipt.costMicros = 999; return good; };
  const result = await runMentoredWorkflow(f);
  assert.equal(result.costMicros, 15);
  assert.deepEqual(result.steps.map(step => step.costMicros), [7, 3]);
});

test('malformed or overflowing receipts stop without another model call', async () => {
  for (const receipt of [{ costMicros: 1 }, { findings: {}, costMicros: 1 },
    { findings: Array(5).fill({}), costMicros: 1 }, { findings: [], costMicros: -1 },
    { findings: [], costMicros: Number.MAX_SAFE_INTEGER }]) {
    let calls = 0;
    await assert.rejects(runMentoredWorkflow({ ...fixture(), invoke: async () => { calls++; return receipt; } }), /invalid_(review|generation)_receipt/);
    assert.equal(calls, 1);
  }
  const f = fixture(), invoke = f.invoke;
  f.invoke = request => request.stage === 'mentor-review' ? invoke(request) : { costMicros: 1 };
  await assert.rejects(runMentoredWorkflow(f), /invalid_generation_receipt/);
  assert.equal(f.requests.length, 1);
});

test('provider, verifier and observer errors never authorize fallback', async () => {
  for (const failed of ['invoke', 'verify', 'onStep']) {
    const f = fixture(); f[failed] = async () => { throw Error('stopped'); };
    await assert.rejects(runMentoredWorkflow(f), /stopped/);
    assert.ok(f.requests.length <= 1);
  }
  const f = fixture(); f.verify = async () => ({ ...good, compilerPassed: 'yes' });
  await assert.rejects(runMentoredWorkflow(f), /invalid_verification_receipt/);
  assert.equal(f.requests.length, 0);
});

test('abort and deadline bound callbacks even when they ignore the signal', async () => {
  const f = fixture(), controller = new AbortController();
  f.invoke = async request => { f.requests.push(request); controller.abort(Error('cancelled')); return new Promise(() => {}); };
  await assert.rejects(runMentoredWorkflow({ ...f, signal: controller.signal }), /cancelled/);
  assert.equal(f.requests.length, 1);
  const already = fixture();
  await assert.rejects(runMentoredWorkflow({ ...already, signal: AbortSignal.abort(Error('cancelled')) }), /cancelled/);
  assert.equal(already.requests.length, 0);
  const keeper = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(runMentoredWorkflow({ ...fixture(), deadlineMs: 5,
      verify: async () => new Promise(() => {}) }), { name: 'TimeoutError' });
  } finally { clearTimeout(keeper); }
});
