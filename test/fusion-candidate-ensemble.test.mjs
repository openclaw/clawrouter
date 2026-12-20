import assert from 'node:assert/strict';
import test from 'node:test';
import { runCandidateEnsemble, candidateSummaries, compareCandidates, candidateHandoff, gradeSubmittedCandidates } from '../scripts/fusion-candidate-ensemble.mjs';
import { defaultExperiment, validateExperiment, runExperiment } from '../scripts/fusion-agent-benchmark.mjs';

for (const firstWorker of ['strong', 'claude']) test(`independent candidates share the turn cap and budget with ${firstWorker} first`, async () => {
  const calls = [], config = { ...defaultExperiment, maxTurns: 12 };
  const invoke = () => {};
  const result = await runCandidateEnsemble({}, 'image', 'same-trial', config, invoke, {},
    async (task, image, strategy, trialId, phaseConfig, call, engine, options) => {
      calls.push({ strategy, trialId, phaseConfig, call, options });
      const index = calls.length;
      return { files: [{ path: 'source', content: String(index) }], actions: [{ action: 'finish' }],
        turns: index === 1 ? 2 : phaseConfig.maxTurns, invalidActions: 1, adviserFailures: 0,
        toolMs: 1, outcome: 'submitted', patchDigest: String(index), publicPassed: true };
    }, { firstWorker, completeCandidateSource: true });
  assert.deepEqual(calls.map(call => call.strategy), [firstWorker, 'claude', 'claude']);
  assert.deepEqual(result.candidates.map(row => row.strategy), [firstWorker, 'claude']);
  assert.equal(calls[2].options.completeCandidateSource, true);
  assert.deepEqual(calls.map(call => call.phaseConfig.maxTurns), [4, 4, 6]);
  assert.ok(calls.every(call => call.trialId === 'same-trial' && call.call === invoke));
  assert.ok(calls.every(call => call.phaseConfig.trialBudgetMicros === config.trialBudgetMicros));
  assert.ok(calls.every(call => call.options.signal === calls[0].options.signal));
  assert.equal(calls[0].options.candidates, undefined);
  assert.equal(calls[1].options.candidates, undefined);
  assert.deepEqual(calls[2].options.candidates.map(files => files[0].content), ['1', '2']);
  assert.equal(result.turns, 12);
  assert.equal(result.invalidActions, 3);
  assert.equal(result.toolMs, 3);
  assert.equal(JSON.stringify(result.candidates).includes('content'), false);
});

test('a failed candidate stops synthesis and propagates unknown charges', async () => {
  let calls = 0;
  await assert.rejects(runCandidateEnsemble({}, 'image', 'trial', defaultExperiment, () => {}, {}, async () => {
    calls++; throw new Error('unknown_cost');
  }), /unknown_cost/);
  assert.equal(calls, 1);
  for (const strategy of ['candidate-ensemble', 'candidate-ensemble-claude-source']) {
    assert.throws(() => validateExperiment({ ...defaultExperiment, strategies: [strategy], maxTurns: 2 }, 1), /three_turns/);
  }
  await assert.rejects(runCandidateEnsemble({}, 'image', 'trial', defaultExperiment, null, {},
    () => assert.fail('unexpected worker'), { firstWorker: 'cheap' }), /invalid_candidate_worker/);
});

test('isolated ensemble installs the second candidate and passes the fresh verifier', {
  skip: !process.env.FUSION_DOCKER_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { runAgent } = await import('../scripts/fusion-agent-benchmark.mjs');
  const { loadTasks, command, verify } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks()).find(task => task.id === 'music-response-lifetime');
  const receipt = JSON.parse(await readFile(process.env.FUSION_DOCKER_QUALIFICATION)).receipts.find(receipt => receipt.taskId === task.id);
  assert.equal(receipt.qualified, true);
  const source = async revision => (await command('git', ['show', `${revision}:${task.editPaths[0]}`])).stdout.toString();
  const action = (name, values = {}) => ({ action: name, paths: [], edits: [], query: '', memory: '', ...values });
  const queue = [action('finish'), action('edit', { edits: [{ path: task.editPaths[0],
    search: await source(task.base), replace: await source(task.oracle) }] }), action('finish'),
  action('finish'), action('compare', { query: `import {readFileSync} from 'node:fs'; import {createHash} from 'node:crypto'; import assert from 'node:assert/strict'; assert.equal(createHash('sha256').update(readFileSync(${JSON.stringify(task.editPaths[0])})).digest('hex'), ${JSON.stringify((await import('../scripts/fusion-workloads.mjs')).hash(await source(task.oracle)))});` }),
  action('candidate', { query: '2' }), action('finish')];
  const trialIds = [];
  const result = await runCandidateEnsemble(task, receipt.image, 'fixture', {
    ...defaultExperiment, maxTurns: 9, deadlineMs: 120000,
  }, async trialId => {
    trialIds.push(trialId);
    return { choices: [{ message: { content: JSON.stringify(queue.shift()) }, finish_reason: 'stop' }] };
  }, {}, runAgent);
  const grade = await verify(task, receipt.image, result.files, process.cwd());
  assert.equal(grade.passed, true);
  assert.equal(grade.tests, receipt.oracle.tests);
  assert.equal(result.selectedCandidate, 2);
  assert.equal(result.turns, 7);
  assert.equal(result.candidatesCompared, true);
  assert.deepEqual(result.actions.find(action => action.action === 'compare').passed, [false, true]);
  assert.equal(queue.length, 0);
  assert.equal(new Set(trialIds).size, 1);
});

test('large candidate summaries preserve identity and change locations without repeating full source', () => {
  const content = 'unchanged line\n'.repeat(9000) + 'old value\n' + 'unchanged line\n'.repeat(9000);
  const baseline = [{ path: 'scripts/compiler.mjs', content }];
  const changed = [{ path: baseline[0].path, content: content.replace('old value', 'new value') }];
  const result = candidateSummaries(baseline, [changed, baseline]);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 2000);
  assert.equal(result[0].files[0].changeStartLine, 9001);
  assert.match(result[0].files[0].after.head, /new value/);
  assert.equal(result[1].files[0].unchanged, true);
  assert.equal(result[0].files[0].bytes, Buffer.byteLength(changed[0].content));
  assert.equal(baseline[0].content, content);
});

test('divergent Unicode candidates remain bounded and omissions are explicit', () => {
  const baseline = [{ path: 'worker/a.ts', content: 'a'.repeat(200000) }];
  const result = candidateSummaries(baseline, [[{ path: 'worker/a.ts', content: '漢'.repeat(60000) }],
    [{ path: 'worker/a.ts', content: 'b'.repeat(200000) }]]);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 24000);
  assert.ok(result[0].files[0].after.omittedBytes > 0);
  assert.throws(() => candidateSummaries([], [[{ path: 'worker/a.ts', content: 'x' }]]), /invalid_candidate_baseline/);
});

test('a refused executor stops before handing the same task to another model', {
  skip: !process.env.FUSION_DOCKER_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { runAgent } = await import('../scripts/fusion-agent-benchmark.mjs');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks())[0];
  const receipt = JSON.parse(await readFile(process.env.FUSION_DOCKER_QUALIFICATION)).receipts.find(receipt => receipt.taskId === task.id);
  let calls = 0;
  await assert.rejects(runAgent(task, receipt.image, 'handoff', 'refusal-fixture',
    { ...defaultExperiment, maxTurns: 9 }, async () => {
      calls++;
      return { choices: [{ finish_reason: 'refusal', message: { content: '' } }] };
    }, {}), /provider_refused/);
  assert.equal(calls, 1);
});


for (const timeout of [200, 100, 10]) test(`candidate replay bounds setup, work and cleanup with one budget: ${timeout}`, async () => {
  let elapsed = 0;
  const calls = [];
  const run = async (_program, args, options) => {
    calls.push({ operation: args[0], timeout: options.timeout });
    assert.ok(options.timeout > 0 && options.timeout <= Math.max(1, timeout - elapsed));
    elapsed += 20;
    return { code: 0, stdout: Buffer.from(args[0] === 'create' ? 'a'.repeat(64) : ''), stderr: Buffer.alloc(0) };
  };
  const replay = compareCandidates({ editPaths: ['worker/a.ts'] }, 'sha256:' + 'b'.repeat(64),
    [[{ path: 'worker/a.ts', content: 'export const a = 1;' }]], 'console.log(1)', timeout,
    { run, now: () => elapsed });
  if (timeout === 200) {
    const result = await replay;
    assert.equal(result[0].passed, true);
    assert.deepEqual(calls.map(row => row.timeout), [150, 130, 110, 90, 70, 100]);
  } else {
    await assert.rejects(replay, /command_timeout/);
    assert.equal(calls.at(-1).timeout, timeout === 100 ? 20 : 1);
  }
  assert.equal(calls.at(-1).operation, 'rm');
});

test('complete handoff reconstructs both candidate sources with a shared byte bound', () => {
  const common = 'let value = 1;\r\n'.repeat(250);
  const first = [{ path: 'a.js', content: '🌱' + common }, { path: 'b.js', content: '' }];
  const second = [{ path: 'b.js', content: 'hello' }, { path: 'a.js', content: '🌱' + common + 'done' }];
  const given = candidateHandoff(first, [first, second], true);
  assert.equal(given.mode, 'complete-source');
  assert.ok(Buffer.byteLength(JSON.stringify(given.payload)) <= 24000);
  assert.equal(given.payload.candidate2.format, 'original-relative-edits-v1');
  const reconstructed = new Map(given.payload.candidate1.map(f => [f.path, f.content]));
  for (const {path, offsetUtf16, search, replace} of given.payload.candidate2.edits) {
    const source = reconstructed.get(path);
    assert.equal(source.slice(offsetUtf16, offsetUtf16 + search.length), search);
    reconstructed.set(path, source.slice(0, offsetUtf16) + replace + source.slice(offsetUtf16 + search.length));
  }
  assert.deepEqual(reconstructed, new Map(second.map(f => [f.path, f.content])));
  assert.deepEqual(candidateHandoff(first, [first, second]).payload, candidateSummaries(first, [first, second]));
  const tiny = [{path: 'a', content: 'A', metadata: 'private'}];
  const full = candidateHandoff(tiny, [tiny, [{path: 'a', content: 'B'}]], true);
  assert.deepEqual(full.payload, {candidate1: [{path: 'a', content: 'A'}], candidate2: [{path: 'a', content: 'B'}]});
});

test('partial or oversized source handoffs keep the summary and identify the fallback', () => {
  const pair = [{path: 'a', content: '🌿'.repeat(8000)}, {path: 'b', content: 'original'}];
  for (const candidates of [[pair, pair], [pair.slice(1), pair]]) {
    const actual = candidateHandoff(pair, candidates, true);
    assert.equal(actual.mode, 'summary-fallback');
    assert.deepEqual(actual.payload, candidateSummaries(pair, candidates));
  }
});

test('only an explicit boolean enables the complete-source arm', async () => {
  for (const value of ['false', 'true', 0, 1, null]) {
    assert.throws(() => candidateHandoff([], [], value), /invalid_complete_candidate_source/);
    await assert.rejects(runCandidateEnsemble({}, 'image', 'trial', defaultExperiment, null, {},
      () => assert.fail('unexpected worker'), {completeCandidateSource: value}), /invalid_complete_candidate_source/);
  }
});

test('grade original proposals once per distinct file set after submission', async () => {
  const oracle = { tests: 4, skipped: 0 };
  const pass = { ...oracle, valid: true, passed: true, failures: 0 };
  const fail = { ...oracle, valid: true, passed: false, failures: 1 };
  const a = [{ path: 'a', content: 'first' }, { path: 'b', content: 'shared' }];
  const b = [{ path: 'a', content: 'second' }, a[1]];
  const novel = [{ path: 'a', content: 'final' }, a[1]];
  const calls = [];
  const grade = async files => { calls.push(files); return pass; };
  const result = await gradeSubmittedCandidates([a, b], [...a].reverse(), fail, oracle, grade);
  assert.deepEqual(result, { verdict: 'failed', proposals: [
    { candidate: 1, matchesSubmission: true, verdict: 'failed' },
    { candidate: 2, matchesSubmission: false, verdict: 'passed' },
  ] });
  const synthesized = await gradeSubmittedCandidates([a, [...a].reverse()], novel, pass, oracle, grade);
  assert.deepEqual(calls, [b, a]);
  assert.deepEqual(synthesized.proposals.map(p => [p.verdict, p.matchesSubmission]), [['passed', false], ['passed', false]]);
});

test('an unavailable parent grade never counts as evidence that its repair failed', async () => {
  const oracle = { tests: 4, skipped: 0 };
  const pass = { ...oracle, valid: true, passed: true, failures: 0 };
  const files = content => [{ path: 'src', content }];
  for (const outcome of [null, { ...pass, valid: false }, { ...pass, tests: 3 }, { ...pass, skipped: 1 }, { ...pass, passed: false }]) {
    const result = await gradeSubmittedCandidates([files('a'), files('b')], files('a'), pass, oracle,
      async () => { if (outcome === null) throw new Error('grader exited'); return outcome; });
    assert.deepEqual(result.proposals.map(p => p.verdict), ['passed', 'unavailable']);
  }
  await assert.rejects(runExperiment({ gradeCandidates: 'false' }), /invalid_grade_candidates/);
  await assert.rejects(runCandidateEnsemble({}, 'image', 'trial', defaultExperiment, null, {},
    () => assert.fail('unexpected worker'), { onSubmittedCandidates: false }), /invalid_candidate_observer/);
});

test('submission observers finish before an ensemble result is delivered', async () => {
  const calls = [];
  const phase = async (_task, _image, strategy) => {
    calls.push(strategy);
    return { files: [], actions: [], turns: 1 };
  };
  await assert.rejects(runCandidateEnsemble({}, 'image', 'trial', defaultExperiment, null, {}, phase,
    { onSubmittedCandidates: async proposals => {
      assert.deepEqual(calls, ['strong', 'claude', 'claude']);
      assert.equal(proposals.length, 2);
      throw new Error('observer_failed');
    } }), /observer_failed/);
});
