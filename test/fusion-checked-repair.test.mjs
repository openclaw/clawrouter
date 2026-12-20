import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedRepairFilesHash, runSingleTrajectory, runTrajectory } from '../scripts/fusion-trajectory.mjs';
import { runSingleModelTrajectory, runFinalReviewedModelTrajectory } from '../scripts/fusion-trajectory-models.mjs';

const parameters = { type: 'object', properties: {}, required: [], additionalProperties: false };
const tool = (name, execute) => ({ name, execute, effect: name === 'edit_source' ? 'write' : 'read',
  parameters, validate: args => !Object.keys(args).length });
const action = name => ({ type: 'tool', name, arguments: {} });

function trial({ applied = true, passed = true, digest = true, snapshot, scheduledRead = false, enable = true } = {}) {
  let calls = 0, reads = 0, tests = 0;
  const files = [{ path: 'label.js', content: 'before' }];
  const options = { task: 'Update the label.', runId: 'checked', model: 'worker', finalCheckTool: 'run_tests',
    nextAction: ({ history }) => {
      if (history.at(-1)?.action.name === 'edit_source') return action('run_tests');
      if (scheduledRead && history.at(-1)?.action.name === 'run_tests') return action('read_source');
    },
    ...(enable && { checkedRepairFiles: signal => {
      assert.ok(signal instanceof AbortSignal); reads++;
      return snapshot ? snapshot(files) : files;
    } }),
    tools: [tool('edit_source', () => { if (applied) files[0].content = 'after'; return { applied }; }),
      tool('run_tests', () => ({ passed: ++tests === 1 ? passed : true,
        ...(digest && { filesHash: checkedRepairFilesHash(files) }) })),
      tool('read_source', () => ({ content: files[0].content }))],
    invoke: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ action:
      ++calls === 1 ? action('edit_source') : { type: 'final', content: 'model completion' } }) } }] }),
  };
  return { options, files, counts: () => [calls, reads, tests] };
}

test('returns the tested snapshot before the next paid draft and accounts for the committed work', async () => {
  const t = trial(), result = await runSingleModelTrajectory({ ...t.options, maxModelCalls: 1, maxToolCalls: 2 });
  assert.equal(result.finishReason, 'checked_repair');
  assert.deepEqual(JSON.parse(result.content).files, t.files);
  t.files[0].content = 'changed later';
  assert.equal(JSON.parse(result.content).files[0].content, 'after');
  assert.deepEqual(t.counts(), [1, 1, 1]);
  assert.deepEqual(result.history.map(s => s.action.name), ['edit_source', 'run_tests']);
  assert.equal(result.stats.modelCalls, 1); assert.equal(result.stats.toolCalls, 2);
});

test('preserves normal completion on a failed, stale or unavailable check and runs scheduled tools first', async () => {
  for (const [options, reads] of [[{ applied: false }, 0], [{ passed: false }, 0], [{ digest: false }, 0],
    [{ snapshot: () => null }, 1], [{ snapshot: () => [{ path: 'label.js', content: 'other' }] }, 1],
    [{ scheduledRead: true }, 0], [{ enable: false }, 0]]) {
    const t = trial(options), result = await runSingleModelTrajectory(t.options);
    assert.equal(result.content, 'model completion'); assert.equal(result.finishReason, undefined);
    assert.deepEqual(t.counts(), [2, reads, 2]);
    if (options.scheduledRead) assert.equal(result.history[2].action.name, 'read_source');
  }
});

test('rejects malformed snapshots and incompatible completion contracts', async () => {
  const t = trial({ snapshot: () => [{ path: 'label.js', content: 'ok', extra: true }] });
  await assert.rejects(runSingleModelTrajectory(t.options), /invalid_checked_repair_files/);
  await assert.rejects(runSingleModelTrajectory({ ...t.options, finalCheckTool: 'read_source' }), /invalid_checked_repair_config/);
  const reviewed = { ...t.options, draftModel: 'a', reviewModel: 'b' };
  await assert.rejects(runFinalReviewedModelTrajectory(reviewed), /invalid_checked_repair_config/);
  await assert.rejects(runTrajectory({ ...t.options, nextAction: undefined, draft() {}, repair() {}, verify() {} }), /invalid_checked_repair_config/);
  const f = { path: 'x', content: '' };
  for (const invalid of [[], [f, f], [{ path: 'x' }]]) assert.throws(() => checkedRepairFilesHash(invalid));
  assert.equal(checkedRepairFilesHash([f]), checkedRepairFilesHash([{ content: '', path: 'x' }]));
});

test('a partial test invocation cannot stand in for the required empty-argument final check', async () => {
  const files = [{ path: 'x', content: 'patched' }], checks = [];
  let calls = 0;
  const options = { task: 'Deliver the patch.', finalCheckTool: 'run_tests', checkedRepairFiles: () => files,
    maxModelCalls: 3, tools: [tool('edit_source', () => ({ applied: true })), {
      name: 'run_tests', effect: 'read', validate: () => true, execute: args => {
        checks.push(args);
        return { passed: args.suite === 'smoke', filesHash: checkedRepairFilesHash(files) };
      },
    }], draft: () => [action('edit_source'), { ...action('run_tests'), arguments: { suite: 'smoke' } },
      { type: 'final', content: 'done' }][calls++],
  };
  await assert.rejects(runSingleTrajectory(options), /trajectory_model_limit/);
  assert.deepEqual(checks, [{ suite: 'smoke' }, {}]);
});

test('an explicit final still returns the model content after its required full check', async () => {
  const t = trial();
  const result = await runSingleModelTrajectory({ ...t.options, nextAction: undefined });
  assert.equal(result.content, 'model completion');
  assert.equal(result.finishReason, undefined);
  assert.deepEqual(t.counts(), [2, 0, 1]);
});
