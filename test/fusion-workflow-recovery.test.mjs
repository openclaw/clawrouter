import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {selectVerifiedEditSubset} from '../scripts/fusion-verified-edit-subset.mjs';
import {applyAnchoredEdits} from '../scripts/fusion-anchored-edits.mjs';
import {runVerifiedWorkflow} from '../scripts/fusion-verified-workflow.mjs';
const models = {draft: 'provider/draft', repair: 'provider/strong', compiler: 'provider/compiler'};
const failed = {compilerPassed: true, runtimePassed: false, feedback: {reason: 'original'}};
const good = {compilerPassed: true, runtimePassed: true};
function fixture() {
  const calls = [], checks = [];
  return {models, strategy: 'cascade', calls, checks,
    invoke: async request => {calls.push(request); return {artifact: {id: request.stage}, costMicros: 7};},
    verify: async request => {checks.push(request); return request.artifact.id === 'draft' ? structuredClone(failed) : {...good};}};
}
test('accepted recovery avoids another model call while retaining the original charge', async () => {
  const f = fixture();
  const r = await runVerifiedWorkflow({...f, maxAttempts: 1, recoverArtifact: async request => {
    assert.equal(request.model, models.draft); assert.deepEqual(request.verification, failed);
    return {artifact: {id: 'recovered', sourceId: request.artifact.id}};
  }});
  assert.equal(r.passed, true); assert.equal(r.costMicros, 7); assert.equal(f.calls.length, 1);
  assert.deepEqual(r.artifact, {id: 'recovered', sourceId: 'draft'}); assert.equal(r.steps.length, 1);
  assert.deepEqual(r.steps[0].recovery, {status: 'accepted', originalRuntimePassed: false, originalCompilerPassed: true});
  assert.equal(f.checks.length, 2);
});
test('declined and rejected recovery preserve original repair inputs and charges', async () => {
  for (const mode of ['decline', 'fail', 'advisory']) {
    const f = fixture(), verify = f.verify;
    f.verify = request => request.artifact.id === 'bad-recovery'
      ? mode === 'advisory' ? {...good, advisoryPassed: false} : {compilerPassed: false, runtimePassed: true}
      : verify(request);
    const r = await runVerifiedWorkflow({...f, fallbackMode: 'repair', recoverArtifact: async request => {
      request.artifact.id = 'mutated'; request.verification.feedback.reason = 'mutated';
      return mode === 'decline' ? null : {artifact: {id: 'bad-recovery'}};
    }});
    assert.equal(r.passed, true); assert.equal(r.costMicros, 14);
    assert.deepEqual(f.calls[1].draft, {id: 'draft'}); assert.deepEqual(f.calls[1].feedback, failed);
    assert.equal(r.steps[0].recovery.status, mode === 'decline' ? 'declined' : 'rejected');
  }
});
test('passing, missing and advisory-only artifacts do not run recovery', async () => {
  for (const mode of ['passing', 'missing', 'advisory']) {
    const f = fixture(), invoke = f.invoke;
    f.invoke = async request => {const r = await invoke(request); if (request.stage === 'draft' && mode === 'missing') r.artifact = null; return r;};
    f.verify = async request => request.stage === 'draft' && mode === 'advisory' ? {...good, advisoryPassed: false} : {...good};
    const r = await runVerifiedWorkflow({...f, recoverArtifact: async () => assert.fail('unexpected recovery')});
    assert.equal(r.passed, true); assert.ok(r.steps.every(s => s.recovery === undefined));
  }
});
test('invalid hooks and recovery receipts stop without authorizing fallback', async () => {
  for (const value of [null, false, 1, {}]) {
    const f = fixture(); await assert.rejects(runVerifiedWorkflow({...f, recoverArtifact: value}), /invalid_verified_workflow/); assert.equal(f.calls.length, 0);
  }
  for (const value of [undefined, false, {}, [], {artifact: null}, {artifact: undefined}, {artifact: {}, costMicros: 1}]) {
    const f = fixture(); await assert.rejects(runVerifiedWorkflow({...f, recoverArtifact: async () => value}), /invalid_recovery_receipt/); assert.equal(f.calls.length, 1);
  }
});
test('recovery and re-verification errors propagate without another model call', async () => {
  for (const mode of ['recover', 'verify', 'malformed']) {
    const f = fixture(), verify = f.verify;
    f.verify = async request => request.artifact.id === 'recovered' ? mode === 'malformed' ? {runtimePassed: true} : Promise.reject(Error('verify failure')) : verify(request);
    await assert.rejects(runVerifiedWorkflow({...f, recoverArtifact: async () => {
      if (mode === 'recover') throw Error('recover failure'); return {artifact: {id: 'recovered'}};
    }}), /failure|invalid_verification_receipt/);
    assert.equal(f.calls.length, 1);
  }
});
test('cancellation during recovery uses the workflow signal and prevents re-verification', async () => {
  const f = fixture(), controller = new AbortController();
  await assert.rejects(runVerifiedWorkflow({...f, signal: controller.signal, recoverArtifact: async request => {
    assert.equal(request.signal.aborted, false); controller.abort(Error('stop recovery')); return {artifact: {id: 'recovered'}};
  }}), /stop recovery/);
  assert.equal(f.calls.length, 1); assert.equal(f.checks.length, 1);
});
test('recovery receipts passed to observers cannot mutate the returned history', async () => {
  const f = fixture();
  const r = await runVerifiedWorkflow({...f, recoverArtifact: async () => ({artifact: {id: 'recovered'}}), onStep: step => {step.recovery.status = 'mutated';}});
  assert.equal(r.steps[0].recovery.status, 'accepted');
});
test('strong and fusion strategies can recover once within the existing model attempt', async () => {
  for (const strategy of ['strong', 'fusion']) {
    let calls = 0, recovered = 0;
    const r = await runVerifiedWorkflow({models, strategy,
      invoke: async () => {calls++; return {artifact: {ok: false}, costMicros: 9};},
      verify: async ({artifact}) => artifact.ok ? good : failed,
      recoverArtifact: async () => {recovered++; return {artifact: {ok: true}};}});
    assert.equal(r.passed, true); assert.equal(calls, 1); assert.equal(recovered, 1); assert.equal(r.costMicros, 9);
  }
});

test('rejected recovery cannot expand the global six-model-call limit', async () => {
  let calls = 0, recoveries = 0, checks = 0;
  const r = await runVerifiedWorkflow({models,
    invoke: async () => {calls++; return {artifact: {id: 'original'}, costMicros: 7};},
    verify: async () => {checks++; return {runtimePassed: true, compilerPassed: false};},
    recoverArtifact: async () => {recoveries++; return {artifact: {id: 'still-invalid'}};}});
  assert.equal(r.passed, false); assert.equal(calls, 6); assert.equal(recoveries, 6); assert.equal(checks, 12);
  assert.equal(r.steps.length, 6); assert.equal(r.costMicros, 42);
});
test('cancelled recovery verification cannot dispatch fallback', async () => {
  const f = fixture(), controller = new AbortController(), verify = f.verify;
  f.verify = request => {
    if (request.artifact.id !== 'recovered') return verify(request);
    controller.abort(Error('stop verification')); return new Promise(() => {});
  };
  await assert.rejects(runVerifiedWorkflow({...f, signal: controller.signal,
    recoverArtifact: async () => ({artifact: {id: 'recovered'}})}), /stop verification/);
  assert.equal(f.calls.length, 1);
});
test('recovery does not expose a mutable retained verification object', async () => {
  const original = structuredClone(failed), f = fixture();
  f.verify = async ({artifact}) => artifact.id === 'draft' ? original : good;
  await runVerifiedWorkflow({...f, fallbackMode: 'repair', recoverArtifact: async () => {
    original.runtimePassed = true; original.feedback.reason = 'changed outside callback'; return null;
  }});
  assert.deepEqual(f.calls[1].feedback, failed);
});

test('bounded subset recovery composes with the workflow before paid fallback', async () => {
  const content = 'a\nb\nc\n', task = {editPaths: ['file.go']};
  const originals = [{path: 'file.go', content}];
  const expectedDigests = {'file.go': createHash('sha256').update(content).digest('hex')};
  const edits = ['a', 'b', 'c'].map((search, i) => ({path: 'file.go', startLine: i + 1, search, replace: search.toUpperCase()}));
  const passes = files => files[0].content === 'A\nb\nC\n';
  let calls = 0, checks = 0, subsetChecks = 0;
  const result = await runVerifiedWorkflow({models, strategy: 'cascade', maxAttempts: 1,
    invoke: async () => {calls++; return {artifact: {files: applyAnchoredEdits(task, originals, expectedDigests, edits), edits}, costMicros: 7};},
    verify: async ({artifact}) => {checks++; return {compilerPassed: true, runtimePassed: passes(artifact.files)};},
    recoverArtifact: async ({artifact, signal}) => {
      const subset = await selectVerifiedEditSubset({task, originals, expectedDigests, edits: artifact.edits,
        maxRemovedEdits: 1, maxVerifications: 4,
        verify: async files => {signal.throwIfAborted(); subsetChecks++; return passes(files);}});
      return subset.files ? {artifact: {files: subset.files, retainedIndices: subset.retainedIndices}} : null;
    }});
  assert.equal(result.passed, true); assert.equal(calls, 1); assert.equal(checks, 2); assert.equal(subsetChecks, 3);
  assert.equal(result.costMicros, 7); assert.deepEqual(result.artifact.retainedIndices, [0, 2]);
});
