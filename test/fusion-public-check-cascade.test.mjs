import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runPublicCheckCascade } from '../scripts/fusion-verified-workflow.mjs';

const replay = JSON.parse(readFileSync(new URL('../benchmarks/fusion/fixtures/prospective-writer-critic/verified-retry-scores.json', import.meta.url)));
const named = flags => flags === null ? null : Object.fromEntries(flags.map((passed, i) => ['case-' + i, passed]));

test('all 18 replay decisions and logical call counts match observed public outcomes', async () => {
  for (const task of Object.values(replay)) {
    for (const [arm, expected] of Object.entries(task.policies)) {
      const models = arm.startsWith('only-') ? [arm.slice(5)] : arm.split('-then-');
      const result = await runPublicCheckCascade({
        artifact: 'parent', models,
        invoke({ model, attempt, artifact }) {
          assert.equal(artifact, 'parent');
          const label = (attempt === 1 ? 'first-' : 'second-') + model;
          return { artifact: task.public_verdicts[label] === null ? null : label, costMicros: attempt };
        },
        verify: ({ artifact }) => named(task.public_verdicts[artifact]),
      });
      assert.equal(result.artifact, expected.selected);
      assert.equal(result.steps.length, expected.requests.length);
      assert.equal(result.costMicros, result.steps.length === 2 ? 3 : 1);
      assert.deepEqual(result.checks, named(task.public_verdicts[result.artifact]));
    }
  }
});

test('accepts strict improvements by name and keeps immutable snapshots across a retry', async () => {
  const baseline = { a: true, b: false, c: false };
  const result = await runPublicCheckCascade({
    artifact: 'original', models: ['same', 'same'],
    invoke: ({ attempt }) => ({ artifact: attempt === 1 ? 'better' : 'regression', costMicros: attempt === 1 ? null : 7 }),
    verify({ artifact }) {
      if (artifact === 'original') return baseline;
      baseline.a = false;
      return artifact === 'better' ? { c: false, b: true, a: true } : { c: true, b: true, a: false };
    },
  });
  assert.equal(result.selectedAttempt, 1);
  assert.equal(result.artifact, 'better');
  assert.deepEqual(result.steps.map(s => s.accepted), [true, false]);
  assert.deepEqual(result.steps.map(s => s.costMicros), [null, 7]);
  assert.equal(result.costMicros, null);
});

test('a fully passing baseline needs no provider and a first success stops the retry', async () => {
  let calls = 0;
  const options = { artifact: 'original', models: ['a', 'b'],
    invoke() { calls++; return { artifact: 'new', costMicros: 1 }; }, verify: () => ({ example: true }) };
  const original = await runPublicCheckCascade(options);
  assert.equal(original.selectedAttempt, 0);
  assert.equal(original.costMicros, 0);
  assert.equal(calls, 0);
  const changed = await runPublicCheckCascade({ ...options, verify: ({ artifact }) => ({ example: artifact === 'new' }) });
  assert.equal(changed.selectedAttempt, 1);
  assert.equal(calls, 1);
});

test('invalid evidence, wrong check IDs, invalid cost and cancellation cannot select a draft', async () => {
  const options = { artifact: 'original', models: ['a'], invoke: () => ({ artifact: 'new', costMicros: 1 }),
    verify: ({ artifact }) => artifact === 'original' ? { x: false } : { y: true } };
  await assert.rejects(runPublicCheckCascade(options), /public_check_ids_changed/);
  await assert.rejects(runPublicCheckCascade({ ...options, verify: () => null }), /original_public_checks_unavailable/);
  await assert.rejects(runPublicCheckCascade({ ...options, verify: () => ({ x: 1 }) }), /invalid_public_checks/);
  await assert.rejects(runPublicCheckCascade({ ...options, invoke: () => ({ artifact: 'x' }) }), /invalid_public_check_generation/);
  const controller = new AbortController();
  await assert.rejects(runPublicCheckCascade({ ...options, signal: controller.signal,
    invoke() { controller.abort(new Error('cancelled')); return new Promise(() => {}); },
  }), /cancelled/);
});

test('non-enumerable named checks participate and accessor evidence is rejected', async () => {
  const options = { artifact: 'original', models: ['writer'],
    invoke: () => ({ artifact: 'fixed', costMicros: 1 }),
    verify: ({ artifact }) => Object.defineProperty({ smoke: true }, 'compile', { value: artifact === 'fixed' }) };
  const result = await runPublicCheckCascade(options);
  assert.equal(result.selectedAttempt, 1);
  assert.deepEqual(result.checks, { smoke: true, compile: true });
  await assert.rejects(runPublicCheckCascade({ ...options, verify: () => ({ get volatile() { return true; } }) }), /invalid_public_checks/);
});

test('a recorded first-index repair reports the trade and the accepted fallback', async () => {
  const { readFile } = await import('node:fs/promises');
  const url = new URL('../benchmarks/fusion/fixtures/quixbugs-public-checks/scores.json', import.meta.url);
  const { candidates } = JSON.parse(await readFile(url, 'utf8')).find_first_in_sorted;
  const labels = ['first/llama', 'second/qwen'];
  const options = {
    artifact: 'parent', models: ['llama', 'qwen'],
    invoke: ({ attempt }) => ({ artifact: labels[attempt - 1], costMicros: 2 }),
    verify: ({ artifact }) => candidates[artifact].checks,
  };
  const plain = await runPublicCheckCascade(options);
  const trace = await runPublicCheckCascade({ ...options, reportCheckChanges: true });
  assert.deepEqual(trace.steps.map(s => s.checkChanges), [
    { gained: ['upstream-1'], lost: ['upstream-0'] },
    { gained: ['upstream-1'], lost: [] },
  ]);
  assert.equal(trace.artifact, 'second/qwen');
  assert.deepEqual({ ...trace, steps: trace.steps.map(({ checkChanges, ...step }) => step) }, plain);
});

test('change reports compare with the incumbent and distinguish missing evidence from a tie', async () => {
  const checks = {
    parent: { a: false, b: false, c: true },
    first: { a: true, b: false, c: true },
    second: { a: false, b: true, c: true },
  };
  const options = {
    artifact: 'parent', models: ['first', 'second'], reportCheckChanges: true,
    invoke: ({ model }) => ({ artifact: model, costMicros: 0 }),
    verify: ({ artifact }) => checks[artifact],
  };
  const result = await runPublicCheckCascade(options);
  assert.deepEqual(result.steps.map(s => s.checkChanges), [
    { gained: ['a'], lost: [] }, { gained: ['b'], lost: ['a'] },
  ]);
  assert.equal(result.artifact, 'first');
  for (const [artifact, verdict, expected] of [
    [null, checks.parent, null], ['x', null, null], ['x', checks.parent, { gained: [], lost: [] }],
  ]) {
    const run = await runPublicCheckCascade({ ...options, models: ['single'],
      invoke: () => ({ artifact, costMicros: 0 }),
      verify: ({ artifact: source }) => source === 'parent' ? checks.parent : verdict });
    assert.deepEqual(run.steps[0].checkChanges, expected);
  }
  await assert.rejects(runPublicCheckCascade({ ...options, reportCheckChanges: 'true' }),
    /invalid_public_check_cascade/);
});
