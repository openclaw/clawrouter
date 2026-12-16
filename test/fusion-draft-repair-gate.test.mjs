import assert from 'node:assert/strict';
import test from 'node:test';
import { runVerifiedWorkflow } from '../scripts/fusion-verified-workflow.mjs';
import { isWhitespaceOutputFailure } from '../scripts/fusion-diagnostic-workflow.mjs';

const good = { compilerPassed: true, runtimePassed: true };
const failed = { compilerPassed: true, runtimePassed: false, feedback: { diagnostics: 'failed' } };
function fixture() {
  const requests = [];
  return { requests, strategy: 'cascade', draftAttempts: 2,
    models: { draft: 'small', repair: 'strong', compiler: 'tiny' },
    invoke: async request => {
      requests.push(request);
      return { artifact: { name: request.stage }, costMicros: 7 };
    },
    verify: async ({ stage }) => stage === 'draft' ? structuredClone(failed) : good };
}

test('declining repair preserves fallback context, call budget and charges', async () => {
  for (const fallbackMode of ['fresh', 'repair']) {
    const f = fixture();
    const result = await runVerifiedWorkflow({ ...f, fallbackMode, maxAttempts: 2,
      shouldRepairDraft: () => false });
    assert.deepEqual(f.requests.map(r => r.stage), ['draft', 'strong-fallback']);
    assert.deepEqual(f.requests[1].draft, fallbackMode === 'fresh' ? null : { name: 'draft' });
    assert.deepEqual(f.requests[1].feedback, fallbackMode === 'fresh' ? null : failed);
    assert.equal(result.passed, true);
    assert.equal(result.costMicros, 14);
  }
});

test('omitted and affirmative gates preserve the cheap repair path', async () => {
  for (const shouldRepairDraft of [undefined, () => true]) {
    const f = fixture();
    const result = await runVerifiedWorkflow({ ...f, shouldRepairDraft });
    assert.deepEqual(f.requests.map(r => r.stage), ['draft', 'draft-repair']);
    assert.deepEqual(f.requests[1].draft, { name: 'draft' });
    assert.deepEqual(f.requests[1].feedback, failed);
    assert.equal(result.costMicros, 14);
  }
});

test('only otherwise eligible failed drafts reach the gate', async () => {
  for (const options of [
    { verify: async () => good },
    { draftAttempts: 1 },
    { maxAttempts: 1 },
    { recoverArtifact: async () => ({ artifact: { recovered: true } }),
      verify: async ({ artifact }) => artifact.recovered ? good : failed },
  ]) {
    const f = fixture();
    await runVerifiedWorkflow({ ...f, ...options,
      shouldRepairDraft: () => assert.fail('ineligible repair') });
  }
});

test('missing-draft policy takes precedence over the gate', async () => {
  for (const repairMissingDraft of [false, true]) {
    const f = fixture(), invoke = f.invoke;
    let decisions = 0;
    await runVerifiedWorkflow({ ...f, repairMissingDraft,
      invoke: async request => request.stage === 'draft'
        ? (f.requests.push(request), { artifact: null, feedback: 'missing', costMicros: 7 }) : invoke(request),
      shouldRepairDraft: ({ artifact, verification }) => {
        decisions++;
        assert.equal(artifact, null);
        assert.equal(verification.feedback, 'missing');
        return true;
      } });
    assert.equal(decisions, Number(repairMissingDraft));
    assert.equal(f.requests[1].stage, repairMissingDraft ? 'draft-repair' : 'strong-fallback');
  }
});

test('async gate mutations do not change the retained draft or feedback', async () => {
  const f = fixture();
  await runVerifiedWorkflow({ ...f, fallbackMode: 'repair',
    shouldRepairDraft: async ({ artifact, verification, signal }) => {
      assert.equal(signal.aborted, false);
      await Promise.resolve();
      artifact.name = 'mutated';
      verification.feedback.diagnostics = 'mutated';
      return false;
    } });
  assert.deepEqual(f.requests[1].draft, { name: 'draft' });
  assert.deepEqual(f.requests[1].feedback, failed);
});

test('invalid options and decision failures stop before another provider call', async () => {
  for (const shouldRepairDraft of [null, false, 1, 'yes']) {
    const f = fixture();
    await assert.rejects(runVerifiedWorkflow({ ...f, shouldRepairDraft }), /invalid_verified_workflow/);
    assert.equal(f.requests.length, 0);
  }
  for (const strategy of ['fusion', 'strong']) {
    const f = fixture();
    await assert.rejects(runVerifiedWorkflow({ ...f, strategy, draftAttempts: 1,
      shouldRepairDraft: () => false }), /invalid_verified_workflow/);
    assert.equal(f.requests.length, 0);
  }
  for (const decision of [undefined, null, 0, 1, {}, 'true']) {
    const f = fixture();
    await assert.rejects(runVerifiedWorkflow({ ...f, shouldRepairDraft: async () => decision }),
      /invalid_draft_repair_decision/);
    assert.equal(f.requests.length, 1);
  }
  const f = fixture();
  await assert.rejects(runVerifiedWorkflow({ ...f,
    shouldRepairDraft: async () => { throw Error('classifier failed'); } }), /classifier failed/);
  assert.equal(f.requests.length, 1);
});

test('cancelling an unresolved gate stops without fallback', async () => {
  const f = fixture(), controller = new AbortController();
  await assert.rejects(runVerifiedWorkflow({ ...f, signal: controller.signal,
    shouldRepairDraft: ({ signal }) => {
      controller.abort(Error('stop classification'));
      assert.equal(signal.aborted, true);
      return new Promise(() => {});
    } }), /stop classification/);
  assert.equal(f.requests.length, 1);
});

test('workflow deadline also bounds a gate that ignores cancellation', async () => {
  const f = fixture(), keepAlive = setTimeout(() => {}, 100);
  try {
    await assert.rejects(runVerifiedWorkflow({ ...f, deadlineMs: 10,
      shouldRepairDraft: () => new Promise(() => {}) }), error => error.name === 'TimeoutError');
    assert.equal(f.requests.length, 1);
  } finally {
    clearTimeout(keepAlive);
  }
});

test('diagnostic gate distinguishes formatting failures from other failures', async () => {
  const whitespace = { ...failed, feedback: { diagnostics:
    'expected:\nhello world\nactual:\nhello  world\n--- FAIL: TestFormat\n' } };
  for (const [verdict, next] of [[whitespace, 'draft-repair'], [failed, 'strong-fallback']]) {
    const f = fixture();
    await runVerifiedWorkflow({ ...f,
      verify: async ({ stage }) => stage === 'draft' ? verdict : good,
      shouldRepairDraft: ({ verification }) => isWhitespaceOutputFailure(verification) });
    assert.equal(f.requests[1].stage, next);
  }
});
