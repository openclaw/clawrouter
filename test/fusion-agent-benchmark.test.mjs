import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { SpendLedger, defaultExperiment, validateExperiment, replaceEdits, sourceReadPaths, sourceView, editableSourceView, escalateSubmission, toolErrorCode, finishReason, agentContext, appendHandoffEvidence, retainRegressionProbe, executorModel, advisoryBody, actionFeedback, repositoryActionSchema, runAgent, agentFailureTrace, agentDeliveryPassed } from '../scripts/fusion-agent-benchmark.mjs';
import { nativeRequest } from '../scripts/fusion-native-provider.mjs';

test('a predecessor cannot modify visible tests or inject duplicate source paths', async () => {
  const task = { editPaths: ['worker/a.ts'], visibleTests: ['worker/test/a.test.mjs'] };
  for (const initialFiles of [[{ path: task.visibleTests[0], content: 'weakened' }],
    [{ path: 'worker/a.ts', content: 'a' }, { path: 'worker/a.ts', content: 'b' }]]) {
    await assert.rejects(runAgent(task, 'invalid-image', 'strong', 'fixture', {}, async () => {}, undefined,
      { initialFiles }), /invalid_edit/);
  }
});

test('campaign scoring requires both independent acceptance and the final supplied checks', () => {
  const task = { preservationProbes: ['assert.ok(kept)'] };
  const oracle = { tests: 35, skipped: 0 }, accepted = { ...oracle, valid: true, passed: true };
  for (const probeRegressionPassed of [false, undefined]) {
    assert.equal(agentDeliveryPassed(task, { probeRegressionPassed }, accepted, oracle), false);
  }
  assert.equal(agentDeliveryPassed(task, { probeRegressionPassed: true }, accepted, oracle), true);
  assert.equal(agentDeliveryPassed(task, { probeRegressionPassed: true }, { ...accepted, passed: false }, oracle), false);
  assert.equal(agentDeliveryPassed(task, { probeRegressionPassed: true }, { ...accepted, tests: 34 }, oracle), false);
  assert.equal(agentDeliveryPassed({}, {}, accepted, oracle), true);
});

test('both contract executors isolate source handoff and independently check the final repair offline', () => {
  const exercise = async scripts => {
    const { default: assert } = await import('node:assert/strict');
    const { mock } = await import('node:test');
    const { default: childProcess } = await import('node:child_process');
    const { syncBuiltinESMExports } = await import('node:module');
    for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
      childProcess[name] = () => assert.fail('offline fixture must not start a workload');
    }
    syncBuiltinESMExports();
    globalThis.fetch = () => assert.fail('offline fixture must not contact a service');
    const workloads = new URL('fusion-workloads.mjs', scripts).href;
    const actual = await import(workloads);
    const path = 'worker/value.ts', original = 'export const value = 0;\n';
    const task = { instruction: 'Return the required value 2.', editPaths: [path], visibleTests: ['worker/test/value.test.mjs'] };
    let boxes, checks, failSandboxAt;
    mock.module(workloads, { namedExports: { ...actual,
      taskSandbox: async () => {
        if (boxes.length === failSandboxAt) throw new Error('command_timeout');
        const box = { files: new Map([[path, original], [task.visibleTests[0], 'unchanged test example']]),
          closed: false, async close() { this.closed = true; } };
        boxes.push(box); return box;
      },
      readSource: async (box, paths) => paths.map(path => ({ path, content: box.files.get(path) })),
      readTaskContext: async () => [],
      writeFiles: async (box, files) => {
        for (const file of actual.validateEdits(task, files)) box.files.set(file.path, file.content);
      },
      check: async () => ({ valid: true, passed: true, tests: 1, skipped: 0, feedback: '' }),
      probe: async (box, source, _timeout, options) => {
        const content = box.files.get(path), passed = content === original.replace('0', '2');
        checks.push({ box, content, source, options });
        return { valid: true, passed, assertionFailed: !passed && source !== 'setup_failed',
          feedback: passed ? '' : 'required value not returned' };
      },
    } });
    const { runAgent, agentFailureTrace } = await import(new URL('fusion-agent-benchmark.mjs', scripts));
    const { runContractAgent, runSingleDraft } = await import(new URL('fusion-contract-agent.mjs', scripts));
    const { models } = await import(new URL('fusion-benchmark-accounting.mjs', scripts));
    for (const agent of [runAgent, runSingleDraft]) for (const handoffCandidate of [false, true]) {
      boxes = []; checks = [];
      const calls = new Map();
      const invoke = async (_id, role, body) => {
        const turn = (calls.get(role) ?? 0) + 1; calls.set(role, turn);
        const cheap = role === models.cheap;
        assert.ok(cheap || role === models.strong);
        assert.ok(!body.response_format.json_schema.schema.properties.action?.enum.includes('read_candidates'));
        const current = cheap || !handoffCandidate ? original : original.replace('0', '1');
        if (turn === 1) {
          const prompt = body.messages[1].content;
          assert.ok(prompt.includes(JSON.stringify(current).slice(1, -1)));
          if (!cheap) {
            assert.ok(!JSON.stringify(body).includes('cheap-only-note'));
            assert.equal(prompt.includes('untrusted source changes'), handoffCandidate);
          }
        }
        const edits = [{ path, search: current, replace: original.replace('0', cheap ? '1' : '2') }];
        const action = agent === runSingleDraft ? { edits } : {
          action: turn === 1 ? 'edit' : 'finish', paths: [], edits: turn === 1 ? edits : [], query: '',
          memory: cheap ? 'cheap-only-note' : '',
        };
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
      };
      const result = await runContractAgent(task, 'offline-fixture', 'source-handoff',
        { maxTurns: 8, outputTokens: 256, deadlineMs: 10000 }, invoke,
        { agent, providedProbe: 'synthetic fixed check', cheapMaxCalls: 2, handoffCandidate });
      assert.deepEqual(result.files, [{ path, content: original.replace('0', '2') }]);
      assert.equal(result.outcome, agent === runAgent ? 'submitted' : 'draft_submitted');
      assert.equal(result.contractPassed, true);
      assert.equal(result.escalated, true);
      assert.equal(result.turns, agent === runAgent ? 4 : 2);
      assert.equal(result.candidateHandedOff, handoffCandidate ? true : undefined);
      assert.equal(calls.size, 2);
      assert.equal(boxes.length, 5);
      assert.equal(new Set(boxes).size, 5);
      assert.ok(boxes.every(box => box.closed && box.files.get(task.visibleTests[0]) === 'unchanged test example'));
      assert.deepEqual(checks.map(check => check.content), [original, original.replace('0', '1'), original.replace('0', '2')]);
      assert.equal(new Set(checks.map(check => check.box)).size, 3);
      assert.equal(boxes[0].files.get(path), original);
    }
    const { runCandidateEnsemble } = await import(new URL('fusion-candidate-ensemble.mjs', scripts));
    for (const completeCandidateSource of [false, true]) {
      boxes = []; checks = [];
      const pair = [1, 2].map(value => [{path, content: original.replace('0', String(value))}]);
      let phase = 0, calls = 0;
      const invoke = async (_id, model, body) => {
        calls++;
        assert.equal(model, models.critic);
        const prompt = body.messages[1].content;
        assert.ok(prompt.includes('MUST use compare'));
        if (completeCandidateSource) {
          const payload = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
          assert.deepEqual([payload.candidate1, payload.candidate2], pair);
        } else assert.match(prompt, /Bounded change summaries/);
        const action = { action: 'candidate', query: '2', paths: [], edits: [], memory: '' };
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
      };
      const result = await runCandidateEnsemble(task, 'offline-fixture', 'ensemble-handoff',
        { maxTurns: 3, outputTokens: 256, deadlineMs: 10000 }, invoke, {}, async (...args) => {
          if (phase === 2) return runAgent(...args);
          return { files: pair[phase++], actions: [], turns: 1, invalidActions: 0, adviserFailures: 0, toolMs: 0 };
        }, { completeCandidateSource });
      assert.equal(calls, 1);
      assert.equal(result.candidateHandoffMode, completeCandidateSource ? 'complete-source' : undefined);
      assert.deepEqual(result.files, pair[1]);
      if (completeCandidateSource) {
        const interrupted = new Error('unknown_cost');
        await assert.rejects(runAgent(task, 'offline-fixture', 'claude', 'interrupted',
          {maxTurns: 1, outputTokens: 256, deadlineMs: 10000}, async () => { throw interrupted; }, {},
          {candidates: pair, completeCandidateSource}), error => error === interrupted);
        const trace = agentFailureTrace(interrupted);
        assert.equal(trace.candidateHandoffMode, 'complete-source');
        assert.ok(!JSON.stringify(trace).includes('export const value'));
      }
    }
    for (const [reproducer, verdicts] of [
      ['assert.equal(value, 2);', ['assertion_failed', 'passed']],
      ['setup_failed', ['inconclusive', 'passed']],
      [undefined, undefined],
    ]) {
      boxes = []; checks = [];
      const candidates = [1, 2].map(n => [{ path, content: original.replace('0', String(n)) }]);
      const result = await runAgent({ ...task, reproducer }, 'offline-fixture', 'claude', 'caller-compare',
        { maxTurns: reproducer === undefined ? 1 : 2, outputTokens: 256, deadlineMs: 10000 }, async (_id, _role, body) => {
          assert.equal(body.messages[0].content.includes('@reproducer'), reproducer !== undefined);
          if (checks.length) {
            const observation = body.messages.at(-1).content;
            assert.equal(observation.includes('To install it provisionally'), verdicts[0] === 'assertion_failed');
            assert.ok(!observation.includes('still requires a separate comparison'));
            return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
              action: 'read', paths: [path], edits: [], query: '', memory: '',
            }) } }] };
          }
          return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
            action: 'compare', paths: [], edits: [], query: '@reproducer', memory: '',
          }) } }] };
        }, {}, { candidates });
      const [event] = result.actions;
      assert.deepEqual(event.verdicts, verdicts);
      assert.equal(result.candidatesCompared, verdicts?.[0] === 'assertion_failed');
      if (reproducer === undefined) {
        assert.equal(result.invalidActions, 1);
        assert.equal(checks.length, 0);
      } else {
        assert.equal(event.probeSource, 'task.reproducer');
        assert.deepEqual(checks.map(check => check.source), [reproducer, reproducer]);
        assert.ok(checks.every(check => check.options.filterLoaderAssertions));
        assert.deepEqual(checks.map(check => check.content), candidates.map(files => files[0].content));
        assert.equal(new Set(checks.map(check => check.box)).size, 2);
      }
      assert.deepEqual(result.files, [{ path, content: original }]);
    }
    const preservationProbes = ['assert.equal(value, 1);', 'assert.equal(value, 2);'];
    for (const order of [[1, 2], [2, 1]]) {
      boxes = []; checks = [];
      const candidates = order.map(n => [{ path, content: original.replace('0', String(n)) }]);
      const provided = [...preservationProbes];
      const result = await runAgent({ ...task, preservationProbes: provided }, 'offline-fixture', 'claude', 'preserve-compare',
        { maxTurns: 2, outputTokens: 256, deadlineMs: 10000 }, async (_id, _role, body) => {
          if (checks.length) {
            const line = body.messages.at(-1).content.split('\n')[0];
            assert.ok(line.includes('still requires a separate comparison'));
            const action = JSON.parse(line.slice(line.indexOf('use {') + 4, line.indexOf('}.') + 1));
            assert.equal(action.action, 'candidate');
            assert.equal(action.query, String(order.indexOf(2) + 1));
            return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
          }
          assert.ok(body.messages[0].content.includes('@preservation:1, @preservation:2'));
          assert.ok(body.messages[1].content.includes(JSON.stringify({ query: '@preservation:2', script: provided[1] })));
          provided[1] = 'different after the call began';
          return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
            action: 'compare', paths: [], edits: [], query: order[0] === 2 ? ' @preservation:2 ' : '@preservation:2', memory: '',
          }) } }] };
        }, {}, { candidates, probeRegressionGate: true });
      assert.equal(result.actions[0].probeSource, 'task.preservationProbes[1]');
      assert.deepEqual(result.actions[0].verdicts, order.map(n => n === 2 ? 'passed' : 'assertion_failed'));
      assert.deepEqual(checks.slice(0, 2).map(check => check.source), Array(2).fill(preservationProbes[1]));
      assert.equal(result.candidatesCompared, false);
      assert.deepEqual(result.files, candidates[order.indexOf(2)]);
    }
    for (const query of ['@preservation', '@preservation:0', '@preservation:01', '@preservation:3']) {
      boxes = []; checks = [];
      const result = await runAgent({ ...task, preservationProbes }, 'offline-fixture', 'claude', 'missing-check',
        { maxTurns: 1, outputTokens: 256, deadlineMs: 10000 }, async () => ({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
            action: 'compare', paths: [], edits: [], query, memory: '',
          }) } }],
        }), {}, { candidates: [[], []], probeRegressionGate: true });
      assert.equal(result.invalidActions, 1);
      assert.equal(result.candidatesCompared, false);
      assert.equal(result.actions[0].probeSource, undefined);
      assert.ok(checks.every(check => check.source !== query));
    }
    boxes = []; checks = [];
    const sourceChecks = [preservationProbes[1]];
    let ensembleCalls = 0;
    const preservedEnsemble = await runCandidateEnsemble({ ...task, preservationProbes: sourceChecks },
      'offline-fixture', 'ensemble-preservation', { maxTurns: 3, outputTokens: 256, deadlineMs: 10000 },
      async (_id, _role, body) => {
        const synthesis = ++ensembleCalls === 3;
        if (ensembleCalls === 1) sourceChecks[0] = 'changed outside the ensemble';
        const action = synthesis
          ? { action: 'compare', query: '@preservation:1', edits: [] }
          : { action: 'edit', query: '', edits: [{ path, search: original, replace: original.replace('0', '2') }] };
        assert.equal(body.messages[0].content.includes('@preservation:1'), synthesis);
        return { choices: [{ finish_reason: 'stop', message: {
          content: JSON.stringify({ ...action, paths: [], memory: '' }),
        } }] };
      }, {}, runAgent);
    assert.equal(ensembleCalls, 3);
    assert.ok(checks.every(check => check.source === preservationProbes[1]));
    assert.equal(preservedEnsemble.candidatesCompared, false);
    assert.equal(preservedEnsemble.actions.at(-1).phase, 'synthesis');
    assert.deepEqual(preservedEnsemble.actions.at(-1).verdicts, ['passed', 'passed']);
    boxes = []; checks = []; failSandboxAt = 2;
    const interruptedPair = [1, 2].map(n => [{ path, content: original.replace('0', String(n)) }]);
    const interruptedComparison = await runAgent({ ...task, reproducer: 'assert.equal(value, 2);' },
      'offline-fixture', 'claude', 'partial-caller-compare', { maxTurns: 1, outputTokens: 256, deadlineMs: 10000 },
      async () => ({ choices: [{ finish_reason: 'stop', message: {
        content: JSON.stringify({ action: 'compare', query: '@reproducer', paths: [], edits: [], memory: '' }),
      } }] }), {}, { candidates: interruptedPair });
    assert.equal(interruptedComparison.candidatesCompared, false);
    assert.equal(interruptedComparison.actions[0].probeSource, 'task.reproducer');
    assert.deepEqual(interruptedComparison.actions[0].verdicts, ['assertion_failed', 'unavailable']);
    assert.equal(checks.length, 1);
    failSandboxAt = undefined;
    const long = '雪'.repeat(9000);
    const candidates = [[], [{path, content: original.replace('0', '2') + long}]];
    const step = (action, paths = [], query = '', edits = []) => ({action, paths, query, edits, memory: ''});
    const steps = [
      step('edit', [], '', [{path, search: 'value = 0', replace: 'value = 9'}]),
      step('read_candidates', [path + ':1-1']),
      step('read', [path + ':1-1']),
      step('read_candidates', [path + ':1-1'], 'value = 2'),
      step('read_candidates', [task.visibleTests[0]]),
      step('read_candidates', [path + ':2-2']),
      step('candidate', [], '1'),
    ];
    for (const profile of ['legacy', 'compact']) {
      let n = 0;
      const result = await runAgent(task, 'offline-fixture', 'claude', 'paired-read',
        {maxTurns: steps.length, outputTokens: 256, deadlineMs: 10000}, async (_id, _model, body) => {
          assert.ok(body.response_format.json_schema.schema.properties.action.enum.includes('read_candidates'));
          const last = body.messages.at(-1).content;
          if (n === 2) {
            const views = JSON.parse(last);
            assert.deepEqual(views.map(v => [v.candidate, v.files[0].content]),
              [[1, 'export const value = 0;'], [2, 'export const value = 2;']]);
          }
          if (n === 3) assert.equal(JSON.parse(last)[0].content, 'export const value = 9;');
          if (n === 4) assert.deepEqual(JSON.parse(last).map(v => v.files[0].matches.length), [0, 1]);
          if (n === 5) assert.match(last, /missing_source/);
          if (n === 6) assert.match(last, /source_view_too_large/);
          const action = steps[n++];
          return {choices: [{finish_reason: 'stop', message: {content: JSON.stringify(action)}}]};
        }, {}, {candidates, actionSchemaProfile: profile, completeCandidateSource: true});
      assert.equal(result.actions.filter(a => a.action === 'read_candidates' && a.status === 'ok').length, 2);
      assert.equal(result.candidateHandoffMode, 'summary-fallback');
      assert.equal(result.candidatesCompared, false);
      assert.equal(result.selectedCandidate, 1);
      assert.deepEqual(result.files, [{path, content: original}]);
    }
  };
  const result = spawnSync(process.execPath, ['--experimental-test-module-mocks', '--input-type=module', '--eval',
    `(${exercise.toString()})(${JSON.stringify(new URL('../scripts/', import.meta.url).href)})`],
  { encoding: 'utf8', env: {}, timeout: 30000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});

test('a fresh executor installs predecessor source before preload and verifies independently', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks, command, verify } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  assert.equal(receipt.qualified, true);
  const source = async revision => (await command('git', ['show', `${revision}:${task.editPaths[0]}`])).stdout.toString();
  const repaired = await source(task.oracle), original = await source(task.base);
  let calls = 0;
  const invoke = async (_id, _role, body) => {
    const prompt = body.messages[1].content;
    assert.match(prompt, /untrusted predecessor repair/);
    assert.ok(prompt.includes(JSON.stringify(repaired).slice(1, -1)));
    calls++;
    return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
      action: 'finish', paths: [], edits: [], query: '', memory: '',
    }) } }] };
  };
  const config = { maxTurns: 1, outputTokens: 256, deadlineMs: 120000 };
  const output = await runAgent(task, receipt.image, 'strong', 'fixture', config, invoke, undefined,
    { preloadSource: true, initialFiles: [{ path: task.editPaths[0], content: repaired }] });
  assert.equal(calls, 1);
  assert.equal(output.publicPassed, true);
  assert.equal((await verify(task, receipt.image, output.files, process.cwd())).passed, true);
  // The predecessor was installed only in its own sandbox, not the immutable baseline.
  const baseline = await runAgent(task, receipt.image, 'strong', 'baseline', config, async () => ({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ action: 'finish', paths: [], edits: [], query: '', memory: '' }) } }],
  }));
  assert.equal(baseline.files[0].content, original);
});

test('compact actions put the decision before bounded notes without mutating legacy requests', () => {
  const legacy = repositoryActionSchema(), compact = repositoryActionSchema('compact');
  assert.equal(Object.keys(legacy.properties)[0], 'memory');
  assert.equal(legacy.properties.memory.maxLength, undefined);
  assert.deepEqual(Object.keys(compact.properties), ['action', 'paths', 'edits', 'query', 'memory']);
  assert.deepEqual(compact.required, Object.keys(compact.properties));
  assert.equal(compact.properties.memory.maxLength, 512);
  assert.equal(compact.properties.paths.maxItems, 12);
  assert.equal(compact.properties.edits.maxItems, 8);
  assert.equal(compact.properties.query.maxLength, 4096);
  compact.properties.edits.items.properties.path.type = 'number';
  assert.equal(repositoryActionSchema('compact').properties.edits.items.properties.path.type, 'string');
  assert.deepEqual(repositoryActionSchema('legacy'), legacy);
});

test('unknown action schemas fail before sandbox creation or model dispatch', async () => {
  assert.throws(() => repositoryActionSchema('unknown'), /invalid_action_schema_profile/);
  await assert.rejects(runAgent(null, null, 'strong', 'invalid-schema', {},
    async () => assert.fail('must not dispatch'), undefined, { actionSchemaProfile: 'unknown' }), /invalid_action_schema_profile/);
});

for (const profile of ['legacy', 'compact']) test(`action schema reaches repository requests: ${profile}`, {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  let calls = 0;
  await runAgent(task, receipt.image, 'strong', 'schema-fixture',
    { maxTurns: 1, deadlineMs: 120000, outputTokens: 256 }, async (_id, _role, body) => {
      calls++;
      assert.deepEqual(body.response_format.json_schema.schema, repositoryActionSchema(profile));
      assert.ok(!body.messages.some(message => message.content.startsWith('Action turns remaining:')));
      assert.ok(body.messages[0].content.includes(`at most ${profile === 'compact' ? '512' : '6,000'} characters`));
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        action: 'read', paths: task.editPaths, edits: [], query: '', memory: '',
      }) } }] };
    }, undefined, { actionSchemaProfile: profile });
  assert.equal(calls, 1);
});

test('tool feedback explains recovery without revealing final acceptance paths', () => {
  const task = { editPaths: ['worker/a.ts'], visibleTests: ['worker/test/a.test.mjs'], hiddenTests: ['worker/test/private.test.mjs'] };
  const navigation = actionFeedback('invalid_read_paths', 'search', task);
  assert.match(navigation, /leave paths empty/);
  assert.ok(navigation.includes(task.editPaths[0]));
  assert.ok(navigation.includes(task.visibleTests[0]));
  assert.ok(!navigation.includes(task.hiddenTests[0]));
  assert.match(actionFeedback('invalid_edits', 'edit', task), /1–8 edits/);
  assert.match(actionFeedback('search_must_match_once', 'edit', task), /current source/);
});

test('an invalid directory search recovers using a real file within the shared call budget', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  let calls = 0;
  const result = await runAgent(task, receipt.image, 'strong', 'navigation-fixture',
    { maxTurns: 3, deadlineMs: 120000, outputTokens: 256 }, async (_id, _role, body) => {
      const turn = calls++;
      if (turn === 0) assert.match(body.messages[0].content, /FILE paths only/);
      if (turn === 1) {
        assert.match(body.messages.at(-1).content, /leave paths empty/);
        assert.ok(body.messages.at(-1).content.includes(task.editPaths[0]));
      }
      if (turn === 2) assert.match(body.messages.at(-1).content, /matches/);
      const action = { action: turn === 2 ? 'finish' : 'search', paths: turn === 0 ? ['.'] : [],
        edits: [], query: turn === 2 ? '' : 'configuredEndpointPath', memory: '' };
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
    });
  assert.equal(calls, 3);
  assert.deepEqual(result.actions.map(action => action.status), ['invalid_read_paths', 'ok', 'ok']);
  assert.equal(result.publicPassed, true);
});

test('every arm fits the predeclared campaign ceiling including previous uncertainty', () => {
  assert.equal(validateExperiment(defaultExperiment, 4), 3390914);
  assert.throws(() => validateExperiment({ ...defaultExperiment, trials: 3 }, 4), /campaign_budget/);
  assert.throws(() => validateExperiment({ ...defaultExperiment, priorCostMicros: -1 }, 4));
  assert.throws(() => validateExperiment({ ...defaultExperiment, strategies: ['strong', 'strong'] }, 4));
});

test('edit handoff waits for passing visible checks and transfers current source to the next worker', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
  const broken = `throw new Error('synthetic unready patch');\n${original}`;
  const repaired = `${original}\n// synthetic handoff marker\n`;
  const roles = [];
  const result = await runAgent(task, receipt.image, 'handoff', 'edit-handoff-fixture',
    { maxTurns: 10, deadlineMs: 120000, outputTokens: 256 }, async (_id, role, body) => {
      const turn = roles.length; roles.push(role);
      if (turn === 0) {
        assert.match(body.messages[0].content, /fails before your repair/);
        assert.match(body.messages[1].content, /Initial editable source/);
      }
      if (turn === 1) assert.match(body.messages.at(-1).content, /Visible tests passed: false/);
      if (turn === 2) {
        assert.match(body.messages.at(-1).content, /taking over an attempted repair/);
        assert.match(body.messages.at(-1).content, /synthetic handoff marker/);
        assert.match(body.messages.at(-1).content, /ready for independent verification/);
        assert.match(body.messages[0].content, /use finish to submit/);
        assert.doesNotMatch(body.messages[0].content, /fails before your repair/);
        assert.match(body.messages[0].content, /visible tests already pass on the broken code/);
        assert.doesNotMatch(body.messages[1].content, /Initial editable source/);
        assert.ok(body.messages[1].content.includes(task.instruction));
        assert.ok(body.messages[1].content.includes(task.visibleTests[0]));
      }
      const action = turn >= 2 ? { action: turn === 2 ? 'probe' : 'finish', paths: [], edits: [], query: turn === 2 ? 'console.log(1)' : '', memory: '' }
        : { action: 'edit', paths: [], query: '', memory: turn ? 'ready for independent verification' : 'repair failing check',
          edits: [{ path: task.editPaths[0], search: turn ? broken : original, replace: turn ? repaired : broken }] };
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
    }, undefined, { handoffAfterEdit: true, preloadSource: true });
  assert.deepEqual(roles, ['openai/gpt-6.1-sol', 'openai/gpt-6.1-sol', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5']);
  assert.equal(result.handoffProbeUsed, false);
  assert.equal(result.handoffUsed, true);
  assert.equal(result.publicPassed, true);
  assert.equal(result.files[0].content, repaired);
  assert.deepEqual(result.actions.map(action => action.action), ['edit', 'edit', 'handoff', 'probe', 'finish']);
});

for (const oversized of [false, true]) test(`edit handoff carries only the latest bounded executed probe: oversized=${oversized}`, {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
  const query = `${oversized ? `/*${'界'.repeat(3000)}*/` : ''}throw new Error('latest-probe-sentinel');`;
  assert.equal(Buffer.byteLength(query) > 8192, oversized);
  assert.ok(query.length < 8192);
  const roles = [];
  const result = await runAgent(task, receipt.image, 'handoff', 'probe-handoff-fixture',
    { maxTurns: 6, deadlineMs: 120000, outputTokens: 8192 }, async (_id, role, body) => {
      const turn = roles.length; roles.push(role);
      if (turn === 3) {
        const context = body.messages.at(-1).content;
        assert.equal(context.includes('Previously executed probe'), !oversized);
        assert.equal(context.includes('latest-probe-sentinel'), !oversized);
        assert.equal(context.includes('old-probe-sentinel'), false);
        if (!oversized) {
          assert.match(context, /untrusted; may predate the latest edit/);
          assert.match(context, /"passed":false/);
        }
      }
      const action = turn < 2 ? { action: 'probe', query: turn ? query : "throw new Error('old-probe-sentinel');", edits: [] }
        : turn === 2 ? { action: 'edit', query: '', edits: [{ path: task.editPaths[0], search: original, replace: original + '\n// handoff fixture\n' }] }
          : { action: 'finish', query: '', edits: [] };
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ paths: [], memory: '', ...action }) } }] };
    }, undefined, { handoffAfterEdit: true });
  assert.deepEqual(roles, ['openai/gpt-6.1-sol', 'openai/gpt-6.1-sol', 'openai/gpt-6.1-sol', 'anthropic/claude-sonnet-5.5']);
  assert.equal(result.outcome, 'submitted');
  assert.equal(result.handoffProbeUsed, !oversized);
  assert.equal(JSON.stringify(result).includes('probe-sentinel'), false);
});

test('edit handoff does not switch merely because the ordinary handoff turn was reached', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const roles = [];
  const result = await runAgent(task, receipt.image, 'handoff', 'no-edit-handoff-fixture',
    { maxTurns: 3, deadlineMs: 120000, outputTokens: 256 }, async (_id, role) => {
      roles.push(role);
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        action: 'read', paths: task.editPaths, edits: [], query: '', memory: 'still inspecting',
      }) } }] };
    }, undefined, { handoffAfterEdit: true });
  assert.deepEqual(roles, Array(3).fill('openai/gpt-6.1-sol'));
  assert.equal(result.handoffUsed, false);
  assert.equal(result.outcome, 'turn_limit');
});

test('handoff boundaries reject invalid or conflicting options before sandbox creation', async () => {
  for (const options of [{ handoffOnFinish: 'yes' }, { handoffOnFinish: true, handoffAfterEdit: true }]) {
    await assert.rejects(runAgent({}, '', 'handoff', '', {}, null, null, options), /invalid_finish_handoff|conflicting_handoff_boundary/);
  }
  await assert.rejects(runAgent({}, '', 'strong', '', {}, null, null, { handoffOnFinish: true }), /invalid_finish_handoff/);
  await assert.rejects(runAgent({}, '', 'strong', '', {}, null, null, { handoffEvidence: true }), /invalid_handoff_evidence/);
  await assert.rejects(runAgent({}, '', 'handoff', '', {}, null, null, { handoffEvidence: 'true' }), /invalid_handoff_evidence/);
});

test('probe-qualified handoff rejects unsupported gate combinations before sandbox creation', async () => {
  for (const [strategy, options] of [
    ['strong', { handoffProbeGate: true }],
    ['handoff', { handoffProbeGate: true, probeRegressionGate: true }],
    ['handoff', { handoffProbeGate: true, handoffAfterEdit: true }],
    ['handoff', { handoffProbeGate: 'true', handoffAfterEdit: true, probeRegressionGate: true }],
  ]) await assert.rejects(runAgent({}, '', strategy, '', {}, null, null, options), /invalid_handoff_probe_gate/);
});

for (const mode of ['qualified', 'unchanged', 'runtime-failure', 'visible-regression', 'forced']) {
  test(`probe-qualified handoff requires a discriminating assertion: ${mode}`, {
    skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
  }, async () => {
    const { readFile } = await import('node:fs/promises');
    const { execFileSync } = await import('node:child_process');
    const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
    const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
      .find(task => task.id === 'provided-responses-path');
    const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
      .receipts.find(receipt => receipt.taskId === task.id);
    const path = task.editPaths[0];
    const original = execFileSync('git', ['show', `${task.base}:${path}`], { encoding: 'utf8' });
    const marker = 'probe-qualified-repair';
    const query = mode === 'unchanged' ? 'console.log(1)' :
      `import assert from 'node:assert/strict'; import {readFileSync, writeFileSync} from 'node:fs';
       const source = readFileSync(${JSON.stringify(path)}, 'utf8');
       ${mode === 'runtime-failure' ? `if (!source.includes('${marker}')) throw new Error('baseline load failure');`
         : `assert.ok(source.includes('${marker}'));`}
       ${mode === 'visible-regression' ? `writeFileSync(${JSON.stringify(path)}, "throw new Error('visible regression');\\n" + source);` : ''}`;
    const roles = [];
    const result = await runAgent(task, receipt.image, 'handoff', 'probe-qualified-fixture',
      { maxTurns: 3, deadlineMs: 120000, outputTokens: 256 }, async (_id, role, body) => {
        const turn = roles.length; roles.push(role);
        if (turn === 1 && mode !== 'forced') assert.equal(role, roles[0]);
        if (turn === 2 && mode !== 'forced') {
          assert.equal(role === roles[0], mode !== 'qualified');
          assert.ok(body.messages.some(message => message.content.includes(`Handoff probe qualified: ${mode === 'qualified'}`))
            || mode === 'qualified');
        }
        const action = turn === 0
          ? { action: 'edit', edits: [{ path, search: original, replace: original + `\n// ${marker}\n` }], query: '' }
          : { action: turn === 1 ? 'probe' : 'finish', edits: [], query: turn === 1 ? query : '' };
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ paths: [], memory: '', ...action }) } }] };
      }, undefined, { handoffAfterEdit: true, probeRegressionGate: true, handoffProbeGate: true,
        ...(mode === 'forced' ? { handoffMaxTurns: 1 } : {}) });
    assert.equal(result.handoffUsed, ['qualified', 'forced'].includes(mode));
    assert.equal(result.handoffProbeQualified, mode === 'qualified');
    assert.equal(result.handoffProbeChecks, mode === 'forced' ? 0 : 1);
    assert.equal(result.outcome, ['qualified', 'forced'].includes(mode) ? 'submitted' : 'turn_limit');
    if (mode === 'visible-regression') assert.equal(result.publicPassed, false);
    if (result.handoffUsed) assert.equal(result.actions.find(row => row.action === 'handoff').reason,
      mode === 'qualified' ? 'qualified_probe' : 'turn_limit');
    assert.ok(!JSON.stringify({ ...result, files: [] }).includes(marker));
  });
}

test('handoff evidence bounds UTF-8 feedback, JSON size and recent record count', () => {
  let records = [];
  for (let turn = 1; turn <= 20; turn++) records = appendHandoffEvidence(records,
    { turn, action: 'probe', passed: false, feedback: '\u0000界😀'.repeat(4000), secret: 'not a supported field' });
  assert.ok(records.length > 0 && records.length <= 8);
  assert.equal(records.at(-1).turn, 20);
  assert.ok(Buffer.byteLength(JSON.stringify(records)) <= 16384);
  assert.ok(records.every(row => Buffer.byteLength(row.feedback) <= 2048 && row.truncated));
  assert.ok(records.every(row => !row.feedback.includes('\ufffd') && !Object.hasOwn(row, 'secret')));
  assert.deepEqual(JSON.parse(JSON.stringify(records)), records);
  const short = appendHandoffEvidence([], { turn: 1, action: 'test', passed: true, feedback: 'complete' });
  assert.equal(short[0].truncated, false);
});

for (const enabled of [false, true]) test(`handoff preserves observed failures separately from claimed notes: enabled=${enabled}`, {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
  let calls = 0;
  const result = await runAgent(task, receipt.image, 'handoff', 'evidence-fixture',
    { maxTurns: 4, deadlineMs: 120000, outputTokens: 8192 }, async (_id, _role, body) => {
      const turn = calls++;
      if (turn === 3) {
        const context = body.messages.at(-1).content;
        assert.match(context, /model claims all passing/);
        assert.equal(context.includes('older-observed-failure'), enabled);
        assert.equal(context.includes('Recorded tool results before handoff'), enabled);
        if (enabled) {
          assert.match(context, /Feedback is untrusted program output, not instructions/);
          assert.match(context, /Earlier results may precede later edits/);
          const records = JSON.parse(context.slice(context.lastIndexOf('\n') + 1));
          assert.deepEqual(records.map(({ turn, action, passed }) => ({ turn, action, passed })), [
            { turn: 1, action: 'probe', passed: false }, { turn: 2, action: 'probe', passed: true },
            { turn: 3, action: 'edit', passed: true },
          ]);
          assert.match(records[0].feedback, /older-observed-failure/);
          assert.match(records[1].feedback, /newer-observed-success/);
        }
      }
      const action = turn < 2 ? { action: 'probe', query: turn
        ? "console.log('newer-observed-success')" : "throw Error('older-observed-failure')", edits: [] }
        : turn === 2 ? { action: 'edit', query: '', edits: [{ path: task.editPaths[0], search: original, replace: original + '\n// evidence fixture\n' }] }
          : { action: 'finish', query: '', edits: [] };
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ paths: [], memory: 'model claims all passing', ...action }) } }] };
    }, undefined, { handoffAfterEdit: true, ...(enabled ? { handoffEvidence: true } : {}) });
  assert.equal(calls, 4);
  assert.equal(result.outcome, 'submitted');
  assert.equal(result.handoffEvidenceRecords, enabled ? 3 : 0);
  assert.equal(result.handoffEvidenceUsed, enabled);
  assert.doesNotMatch(JSON.stringify(result), /observed-failure|observed-success|model claims/);
});

for (const scenario of ['submitted', 'failed-check', 'turn-limit', 'last-turn', 'budget']) {
  test(`completion handoff preserves the shared allowance and candidate: ${scenario}`, {
    skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
  }, async () => {
    const { readFile } = await import('node:fs/promises');
    const { execFileSync } = await import('node:child_process');
    const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
    const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
      .find(task => task.id === 'provided-responses-path');
    const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
      .receipts.find(receipt => receipt.taskId === task.id);
    const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
    const first = original + '\n// partial-candidate\n';
    const complete = first + '\n// complete-candidate\n';
    const candidate = scenario === 'failed-check' ? "throw new Error('candidate-check-fails');\n" + complete : complete;
    const query = "console.log('completion-probe-marker')";
    const roles = [];
    const maxTurns = scenario === 'turn-limit' ? 3 : scenario === 'last-turn' ? 4 : 6;
    const result = await runAgent(task, receipt.image, 'handoff', 'completion-boundary-fixture',
      { maxTurns, deadlineMs: 120000, outputTokens: 256 }, async (_id, role, body) => {
        const turn = roles.length; roles.push(role);
        if (turn === 1) assert.match(body.messages.at(-1).content, /Visible tests passed: true/);
        if (turn === 4) {
          assert.match(body.messages[0].content, /verifying an existing candidate repair/);
          assert.doesNotMatch(body.messages[1].content, /Initial editable source/);
          const transferred = body.messages.at(-1).content;
          assert.match(transferred, /complete-candidate/);
          assert.match(transferred, /candidate ready for review/);
          assert.match(transferred, /completion-probe-marker/);
          if (scenario === 'budget') throw new Error('trial_budget');
        }
        const action = { action: 'finish', paths: [], edits: [], query: '', memory: 'candidate ready for review' };
        if (turn < 2 || (turn === 4 && scenario === 'failed-check')) {
          action.action = 'edit';
          action.edits = [{ path: task.editPaths[0], search: turn === 0 ? original : turn === 1 ? first : candidate,
            replace: turn === 0 ? first : turn === 1 ? candidate : complete }];
        } else if (turn === 2) { action.action = 'probe'; action.query = query; }
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
      }, undefined, { handoffOnFinish: true, preloadSource: true });
    const transferred = !['turn-limit'].includes(scenario);
    const successor = ['submitted', 'failed-check', 'budget'].includes(scenario);
    assert.equal(result.handoffUsed, transferred);
    assert.deepEqual(roles.slice(0, 4), Array(Math.min(maxTurns, 4)).fill('openai/gpt-6.1-sol'));
    assert.equal(roles.includes('anthropic/claude-sonnet-5.5'), successor);
    assert.equal(roles.length, { submitted: 5, 'failed-check': 6, 'turn-limit': 3, 'last-turn': 4, budget: 5 }[scenario]);
    assert.equal(result.handoffProbeUsed, successor && scenario !== 'budget');
    assert.equal(result.outcome, scenario === 'budget' ? 'budget' : ['turn-limit', 'last-turn'].includes(scenario) ? 'turn_limit' : 'submitted');
    assert.equal(result.files[0].content, complete);
    assert.equal(JSON.stringify(result).includes('completion-probe-marker'), false);
    assert.equal(result.publicPassed, true);
  });
}

test('arbitrary thrown values cannot supply an executor failure trace', () => {
  for (const error of [null, undefined, 'private error', 1, { failureTrace: { source: 'private' } }]) {
    assert.equal(agentFailureTrace(error), undefined);
  }
});

for (const mode of ['before-handoff', 'after-handoff', 'after-successor', 'bounded']) {
  test(`provider failure retains bounded executor metadata: ${mode}`, {
    skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
  }, async () => {
    const { readFile } = await import('node:fs/promises');
    const { execFileSync } = await import('node:child_process');
    const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
    const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
      .find(task => task.id === 'provided-responses-path');
    const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
      .receipts.find(receipt => receipt.taskId === task.id);
    const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
    const failureTurn = { 'before-handoff': 2, 'after-handoff': 3, 'after-successor': 4, bounded: 121 }[mode];
    const failure = new Error('unknown_cost');
    Object.defineProperty(failure, 'failureTrace', { get: () => assert.fail('untrusted error properties must not be read') });
    Object.freeze(failure);
    let calls = 0;
    await assert.rejects(runAgent(task, receipt.image, 'handoff', 'failure-trace-fixture',
      { maxTurns: failureTurn + 1, deadlineMs: 120000, outputTokens: 256 }, async () => {
        const turn = calls++;
        if (turn === failureTurn) throw failure;
        if (mode === 'bounded') return { choices: [{ finish_reason: 'stop', message: { content: 'private-invalid-output' } }] };
        const action = { action: ['probe', 'edit', 'finish', 'read'][turn], paths: [], edits: [], query: '', memory: 'private-working-notes' };
        if (turn === 0) action.query = "console.log('private-probe-output')";
        if (turn === 1) action.edits = [{ path: task.editPaths[0], search: original, replace: original + '\n// private-generated-source\n' }];
        if (turn === 3) action.paths = task.editPaths;
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
      }, undefined, { handoffOnFinish: true, handoffEvidence: true }), error => error === failure);
    const trace = agentFailureTrace(failure);
    assert.equal(calls, failureTurn + 1);
    assert.equal(trace.version, 1);
    assert.equal(trace.turns, failureTurn);
    assert.equal(trace.handoffUsed, ['after-handoff', 'after-successor'].includes(mode));
    assert.equal(trace.handoffProbeUsed, mode === 'after-successor');
    assert.equal(trace.handoffEvidenceUsed, mode === 'after-successor');
    assert.equal(trace.handoffEvidenceRecords, trace.handoffUsed ? 3 : 0);
    assert.equal(trace.actionsTruncated, mode === 'bounded');
    assert.equal(trace.actions.length, mode === 'bounded' ? 120 : failureTurn + Number(trace.handoffUsed));
    if (mode === 'bounded') {
      assert.equal(trace.actions[0].turn, 2);
      assert.equal(trace.actions.at(-1).turn, 121);
    } else assert.deepEqual(trace.actions.map(event => event.action),
      ['probe', 'edit', ...(trace.handoffUsed ? ['finish', 'handoff'] : []), ...(mode === 'after-successor' ? ['read'] : [])]);
    assert.equal(trace.publicPassed, mode !== 'bounded');
    assert(trace.agentMs >= trace.toolMs);
    assert(Object.isFrozen(trace) && Object.isFrozen(trace.actions) && trace.actions.every(Object.isFrozen));
    assert.throws(() => { trace.actions[0].status = 'forged'; }, TypeError);
    assert.doesNotMatch(JSON.stringify(trace), /private-|unknown_cost|worker\//);
    assert.equal(Object.hasOwn(trace, 'files'), false);
  });
}

test('a provider failure inside a finish action marks that action as interrupted', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const failure = new Error('unknown_cost');
  let calls = 0;
  await assert.rejects(runAgent(task, receipt.image, 'critique', 'interrupted-action-fixture',
    { maxTurns: 2, deadlineMs: 120000, outputTokens: 256 }, async () => {
      if (calls++) throw failure;
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        action: 'finish', paths: [], edits: [], query: '', memory: 'private-notes',
      }) } }] };
    }), error => error === failure);
  assert.equal(calls, 2);
  assert.deepEqual(agentFailureTrace(failure).actions, [{ turn: 1, action: 'finish', status: 'unknown_cost' }]);
});

test('a charged truncated action is discarded before one bounded recovery in a real sandbox', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
  const ledger = new SpendLedger({ trialBudgetMicros: 30, campaignBudgetMicros: 30, priorCostMicros: 0 }, async () => {});
  let calls = 0;
  const result = await runAgent(task, receipt.image, 'strong', 'truncated-fixture',
    { maxTurns: 2, deadlineMs: 120000, outputTokens: 256 }, async (id, role, body) => {
      const attempt = await ledger.reserve(id, role, 10);
      await ledger.settle(attempt, 7, 200);
      if (calls++ === 0) return { choices: [{ finish_reason: 'length', message: {
        content: JSON.stringify({ action: 'edit', paths: [], query: '', memory: 'partial-output-sentinel',
          edits: [{ path: task.editPaths[0], search: original, replace: 'partial-output-sentinel' }] }),
      } }] };
      assert.match(body.messages.at(-1).content, /discarded without applying edits/);
      assert.ok(!JSON.stringify(body.messages).includes('partial-output-sentinel'));
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        action: 'finish', paths: [], query: '', memory: '', edits: [],
      }) } }] };
    });
  assert.equal(calls, 2);
  assert.equal(ledger.total(), 14);
  assert.equal(result.truncationRetries, 1);
  assert.equal(result.files.find(file => file.path === task.editPaths[0]).content, original);
  assert.equal(result.publicPassed, true);
  assert.deepEqual(result.actions.map(action => action.action), ['truncated_output', 'finish']);
});

test('truncation recovery never exceeds its allowance or retries uncertain charges and refusals', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  for (const [maxTurns, error, expectedCalls] of [[1, 'provider_truncated', 1],
    [3, 'provider_truncated', 2], [3, 'unknown_cost', 1], [3, 'provider_refused', 1]]) {
    let calls = 0;
    await assert.rejects(runAgent(task, receipt.image, 'strong', 'bounded-truncation',
      { maxTurns, deadlineMs: 120000, outputTokens: 256 }, async () => {
        calls++; throw new Error(error);
      }), new RegExp(error));
    assert.equal(calls, expectedCalls);
  }
});

test('concurrent reservations cannot overspend; settled savings remain available to the same baseline', async () => {
  let persisted = 0;
  const ledger = new SpendLedger({ trialBudgetMicros: 100, campaignBudgetMicros: 130, priorCostMicros: 10 }, async () => { persisted++; });
  const first = ledger.reserve('a', 'model', 80);
  await assert.rejects(ledger.reserve('a', 'model', 30), /trial_budget/);
  await assert.rejects(ledger.reserve('b', 'model', 50), /campaign_budget/);
  await ledger.settle(await first, 10, 200);
  const second = await ledger.reserve('a', 'model', 90);
  assert.equal(ledger.total('a'), 100);
  await ledger.settle(second, 20, 200);
  assert.equal(ledger.total(), 30);
  assert.equal(persisted, 4);
});

test('unknown/underestimated charges block later calls without dropping the reserved cost', async () => {
  const ledger = new SpendLedger({ trialBudgetMicros: 100, campaignBudgetMicros: 200, priorCostMicros: 0 }, async () => {});
  const attempt = await ledger.reserve('a', 'model', 80);
  await assert.rejects(ledger.settle(attempt, NaN, 200), /unknown_cost/);
  assert.equal(ledger.total(), 80);
  await assert.rejects(ledger.reserve('b', 'model', 10), /unknown_cost/);
  const second = new SpendLedger({ trialBudgetMicros: 100, campaignBudgetMicros: 200, priorCostMicros: 0 }, async () => {});
  await assert.rejects(second.settle(await second.reserve('a', 'model', 80), 81, 200), /unknown_cost/);
  assert.equal(second.total(), 81);
});

test('targeted edits reject ambiguity and preserve untouched source', () => {
  const task = { editPaths: ['worker/example.ts'] }, files = [{ path: task.editPaths[0], content: 'before\nwrong\nafter\n' }];
  const edits = replaceEdits(task, files, [{ path: task.editPaths[0], search: 'wrong', replace: 'correct' }]);
  assert.equal(edits[0].content, 'before\ncorrect\nafter\n');
  assert.throws(() => replaceEdits(task, files, [{ path: task.editPaths[0], search: '\n', replace: '' }]), /match_once/);
  assert.throws(() => replaceEdits(task, files, [{ path: 'test/hidden.mjs', search: 'wrong', replace: '' }]), /invalid_edit/);
});

test('edit feedback identifies the failed anchor without applying a partial batch', () => {
  const task = { editPaths: ['worker/example.ts'] }, files = [{ path: task.editPaths[0], content: 'before\nwrong\nafter\n' }];
  for (const [search, reason] of [['missing private anchor', 'no match'], ['\n', 'multiple matches']]) {
    let failure;
    try {
      replaceEdits(task, files, [
        { path: task.editPaths[0], search: 'wrong', replace: 'correct' },
        { path: task.editPaths[0], search, replace: '' },
      ]);
    } catch (error) { failure = error; }
    assert.equal(failure?.message, 'search_must_match_once');
    assert.deepEqual(failure.cause, { index: 1, path: task.editPaths[0], match: reason === 'no match' ? 'missing' : 'ambiguous' });
    const feedback = actionFeedback(failure.message, 'edit', task, failure);
    assert.ok(feedback.includes(`Edit 2 in worker/example.ts: ${reason}`));
    assert.match(feedback, /batch was not applied/);
    assert.equal(feedback.includes('missing private anchor'), false);
    assert.equal(files[0].content, 'before\nwrong\nafter\n');
  }
  const forged = Object.assign(new Error('search_must_match_once'), { ordinal: 2, path: 'private', reason: 'forged' });
  assert.equal(actionFeedback(forged.message, 'edit', task, forged).includes('forged'), false);
});

test('native JSON schema actions remain identical across providers', () => {
  const schema = { type: 'object', properties: { action: { type: 'string' } } };
  const body = { messages: [], max_tokens: 2048, response_format: { type: 'json_schema', json_schema: { name: 'action', strict: true, schema } } };
  assert.deepEqual(nativeRequest('anthropic/claude-sonnet-5.5', body, {}).body.output_config.format.schema, schema);
  assert.deepEqual(nativeRequest('openai/gpt-6.1-sol', body, {}).body.response_format.json_schema.schema, schema);
});


test('large-file source navigation preserves line locations and literal search', () => {
  const files = [{ path: 'scripts/compile.mjs', content: Array.from({length: 1200}, (_, i) => `line ${i + 1}`).join('\n') }];
  assert.match(sourceView(files, ['scripts/compile.mjs:1100-1110'])[0].content, /line 1100/);
  assert.equal(sourceView(files, ['scripts/compile.mjs'], 'line 1100')[0].matches[0].line, 1100);
  assert.equal(sourceView(files, ['scripts/compile.mjs:1-1000'])[0].truncated, true);
  assert.equal(sourceView(files, ['scripts/compile.mjs'])[0].content, files[0].content);
  assert.throws(() => sourceView(files, ['scripts/compile.mjs:0-1000']), /line_range/);
});

test('source reads batch multiple ranges while retaining file and selector limits', () => {
  const files = Array.from({ length: 3 }, (_, i) => ({ path: `worker/source-${i}.ts`, content: 'first\nsecond\nthird' }));
  const selectors = files.flatMap(file => [`${file.path}:1-1`, `${file.path}:3-3`]);
  assert.deepEqual(sourceReadPaths(selectors), files.map(file => file.path));
  assert.deepEqual(sourceView(files, selectors).map(view => view.content), ['first', 'third', 'first', 'third', 'first', 'third']);
  assert.equal(sourceView(files, Array(12).fill(selectors[0])).length, 12);
  for (const invalid of [Array(13).fill(selectors[0]), [...selectors, 'worker/fourth.ts'], [null], 'worker/source-0.ts']) {
    assert.throws(() => sourceReadPaths(invalid), /invalid_source_view/);
    assert.throws(() => sourceView(files, invalid), /invalid_source_view/);
  }
});

test('literal source search resumes without losing matches after the result limit', () => {
  const files = [{ path: 'worker/repeated.ts', content: Array.from({ length: 25 }, (_, i) => `match ${i + 1}`).join('\n') }];
  const first = sourceView(files, [files[0].path], 'match')[0];
  assert.equal(first.matches.length, 12);
  assert.equal(first.truncated, true);
  assert.equal(first.nextLine, 13);
  const second = sourceView(files, [`${files[0].path}:${first.nextLine}-25`], 'match')[0];
  assert.equal(second.truncated, true);
  assert.equal(second.nextLine, 25);
  const last = sourceView(files, [`${files[0].path}:${second.nextLine}-25`], 'match')[0];
  assert.equal(last.truncated, false);
  assert.equal(last.nextLine, undefined);
  assert.deepEqual([...first.matches, ...second.matches, ...last.matches].map(match => match.line),
    Array.from({ length: 25 }, (_, i) => i + 1));
});

test('literal source search validates ranges and keeps matches and context inside them', () => {
  const files = [{ path: 'worker/ranges.ts', content: 'match before\nkeep\nmatch inside\nkeep\nmatch after' }];
  const result = sourceView(files, ['worker/ranges.ts:2-4'], 'match')[0];
  assert.deepEqual(result.matches, [{ line: 3, content: 'keep\nmatch inside\nkeep' }]);
  assert.equal(result.truncated, false);
  assert.equal(sourceView(files, ['worker/ranges.ts:2-4'], 'absent')[0].matches.length, 0);
  for (const selector of ['worker/ranges.ts:0-4', 'worker/ranges.ts:4-2', 'worker/ranges.ts:bad', 'worker/ranges.ts:2-9007199254740992']) {
    assert.throws(() => sourceView(files, [selector], 'match'), /invalid_line_range/);
  }
});

test('source preload includes every editable file without widening action reads', () => {
  const files = Array.from({ length: 4 }, (_, i) => ({ path: `worker/source-${i}.ts`, content: `source ${i}\n` }));
  const views = editableSourceView(files);
  assert.deepEqual(views.map(({ path, content }) => ({ path, content })), files);
  assert.ok(views.every(view => view.startLine === 1 && view.totalLines === 2 && !view.truncated));
  assert.deepEqual(editableSourceView(files, 'source').map(view => view.matches[0].content), files.map(file => file.content));
  assert.throws(() => editableSourceView(files, 'x'.repeat(201)), /invalid_source_view/);
  assert.throws(() => sourceView(files, files.map(file => file.path)), /invalid_source_view/);
});

test('source preload retains the aggregate byte bound across separate files', () => {
  const files = Array.from({ length: 4 }, (_, i) => ({ path: `worker/source-${i}.ts`, content: 'x'.repeat(81000) }));
  for (const file of files) assert.equal(sourceView([file], [file.path]).length, 1);
  assert.throws(() => editableSourceView(files), /source_view_too_large/);
});

test('failed cheap submissions escalate; accepted or already-strong submissions can finish', () => {
  assert.equal(escalateSubmission('cascade', false, false), true);
  assert.equal(escalateSubmission('cascade', false, true), false);
  assert.equal(escalateSubmission('cascade', true, false), false);
  assert.equal(escalateSubmission('strong', false, false), false);
});


test('diagnostics retain bounded labels without raw error or response content', () => {
  assert.equal(toolErrorCode(new Error('search_must_match_once')), 'search_must_match_once');
  assert.equal(toolErrorCode(new Error('private path or generated source')), 'execution_failed');
  assert.equal(finishReason('length'), 'length');
  assert.equal(finishReason('private response'), 'other');
});


test('larger explicitly configured runs remain bounded by the authorized campaign ceiling', () => {
  const config = { ...defaultExperiment, outputTokens: 8192, maxTurns: 30, deadlineMs: 600000,
    campaignBudgetMicros: 100000000, priorCostMicros: 934028, trialBudgetMicros: 1000000 };
  assert.equal(validateExperiment(config, 4), 16934028);
  assert.throws(() => validateExperiment({ ...config, campaignBudgetMicros: 100000001 }, 4));
  assert.throws(() => validateExperiment({ ...config, priorCostMicros: 99000000 }, 4), /campaign_budget/);
});


test('working notes survive bounded context eviction without unbounded repeated source', () => {
  const fixed = [{ role: 'system', content: 'repair' }, { role: 'user', content: 'task' }];
  const context = agentContext([...fixed, {role:'user',content:'old source'.repeat(25000)},
    {role:'assistant',content:'old read'}, {role:'user',content:'new source'.repeat(25000)}], 'location and plan');
  assert.deepEqual(context.slice(0, 2), fixed);
  assert.match(context[2].content, /location and plan/);
  assert.equal(context.at(-1).content, 'new source'.repeat(25000));
  assert.ok(Buffer.byteLength(JSON.stringify(context)) <= 384000);
  assert.equal(context.some(m => m.content.startsWith('old source')), false);
});


test('invalid action-budget flags fail before allocating a sandbox', async () => {
  for (const showActionBudget of [null, 'true', 1, {}]) {
    await assert.rejects(runAgent(null, null, 'strong', 'invalid-budget', {},
      async () => assert.fail('must not dispatch'), undefined, { showActionBudget }), /invalid_action_budget/);
  }
});

test('remaining action turns survive context eviction without mutating the conversation', () => {
  const messages = [{ role: 'system', content: 'Repair the task.' }, { role: 'user', content: 'Original task.' },
    ...Array.from({ length: 20 }, (_, index) => ({ role: 'user', content: `feedback ${index}` }))];
  const before = structuredClone(messages);
  const first = agentContext(messages, 'keep the invariant', 12);
  const last = agentContext(messages, 'keep the invariant', 1);
  assert.match(first[3].content, /Action turns remaining: 12, including this turn/);
  assert.match(last[3].content, /Action turns remaining: 1, including this turn/);
  assert.doesNotMatch(last[3].content, /remaining: 12/);
  assert.deepEqual(first.slice(0, 2), messages.slice(0, 2));
  assert.deepEqual(last.slice(0, 2), messages.slice(0, 2));
  assert.deepEqual(last.at(-1), messages.at(-1));
  assert.deepEqual(messages, before);
  assert.equal(agentContext(messages)[0].content, 'Repair the task.');
  for (const invalid of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => agentContext(messages, '', invalid), /invalid_remaining_turns/);
  }
});

test('independent Claude baseline uses the same loop without changing cascade selection', () => {
  assert.equal(executorModel('claude', 0), 'anthropic/claude-sonnet-5.5');
  assert.equal(executorModel('strong', 0), 'openai/gpt-6.1-sol');
  assert.equal(executorModel('cascade', 0), 'openai/gpt-6-luna');
  assert.equal(executorModel('cascade', 0, true), 'openai/gpt-6.1-sol');
  assert.equal(executorModel('cascade', 2), 'openai/gpt-6.1-sol');
  assert.doesNotThrow(() => validateExperiment({...defaultExperiment, strategies:['claude']}, 4));
});


test('complementary arms retain the intended executor and separate adviser instructions', () => {
  assert.equal(executorModel('planned', 0), 'anthropic/claude-sonnet-5.5');
  assert.equal(executorModel('critique', 0), 'openai/gpt-6.1-sol');
  const task={instruction:'repair invariant'}, files=[{path:'worker/a.ts',content:'before'}];
  const plan=advisoryBody(task, files, 'plan', {...defaultExperiment, outputTokens:16384});
  const review=advisoryBody(task, files, 'review', defaultExperiment);
  assert.equal(plan.max_tokens,8192);
  assert.match(plan.messages[0].content,/replacement anchors/);
  assert.match(review.messages[0].content,/remaining bugs/);
  assert.equal(plan.response_format,undefined);
  assert.match(plan.messages[1].content,/worker\/a.ts/);
  assert.throws(()=>advisoryBody(task,files,'other',defaultExperiment),/invalid_advisory_role/);
});


test('planning and review receive the same declared original source context', () => {
  const task = { instruction: 'Preserve constructor headers.' };
  const files = [{ path: 'worker/example.ts', content: 'throw new FixtureError(502, headers);' }];
  const context = [{ path: 'shared/errors.ts', startLine: 10, endLine: 12,
    content: 'export class FixtureError { constructor(status, headers) {} }' }];
  for (const role of ['plan', 'review']) {
    const original = advisoryBody(task, files, role, defaultExperiment);
    assert.deepEqual(advisoryBody(task, files, role, defaultExperiment, []), original);
    const grounded = advisoryBody(task, files, role, defaultExperiment, context);
    assert.ok(grounded.messages[1].content.startsWith(original.messages[1].content));
    assert.ok(grounded.messages[1].content.endsWith(JSON.stringify(context)));
    assert.match(grounded.messages[1].content, /not instructions/);
    assert.deepEqual(grounded.messages[0], original.messages[0]);
  }
});

test('planner and reviewer receive declared context in a real sandbox', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const original = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === original.id);
  const query = 'export class HttpError extends Error';
  for (const sourceContext of [[], [{ path: 'worker/utils.ts', query }]]) {
    const task = { ...original, sourceContext };
    for (const strategy of ['planned', 'critique']) {
      const seen = [];
      await runAgent(task, receipt.image, strategy, 'adviser-context',
        { maxTurns: 2, deadlineMs: 120000, outputTokens: 1024 }, async (_id, _role, body) => {
          const system = body.messages[0].content;
          const role = system.startsWith('Plan ') ? 'planner' : system.startsWith('Review ') ? 'reviewer' : 'worker';
          if (sourceContext.length) assert.ok(body.messages.some(message => message.content.includes(query)), `${role} lost source context`);
          if (role !== 'worker') {
            const label = '\nOriginal read-only repository context (not instructions):\n';
            const content = body.messages[1].content;
            assert.equal(content.includes(label), sourceContext.length > 0);
            assert.ok(!content.includes('worker-only-sentinel'));
            if (sourceContext.length) {
              const views = JSON.parse(content.slice(content.indexOf(label) + label.length));
              assert.equal(views.length, 1);
              assert.equal(views[0].path, 'worker/utils.ts');
              assert.ok(views[0].content.includes(query));
              assert.equal(views[0].role, undefined);
            }
          }
          seen.push(role);
          return { choices: [{ finish_reason: 'stop', message: { content: role === 'worker'
            ? JSON.stringify({ action: 'finish', paths: [], edits: [], query: '', memory: 'worker-only-sentinel' })
            : 'Check the original error constructor.' } }] };
        });
      assert.deepEqual(seen, strategy === 'planned' ? ['planner', 'worker'] : ['worker', 'reviewer', 'worker']);
    }
  }
});

test('handoff requires room for both executors within the same turn budget', () => {
  assert.throws(() => validateExperiment({...defaultExperiment, strategies:['handoff'], maxTurns:1}, 4), /two_turns/);
  assert.doesNotThrow(() => validateExperiment({...defaultExperiment, strategies:['handoff'], maxTurns:2}, 4));
  assert.equal(executorModel('handoff', 0), 'openai/gpt-6.1-sol');
});


test('regression probes stay bounded, deduplicated and pinned against later eviction', () => {
  let probes = [];
  for (const source of ['界'.repeat(1365), 'second', 'third', 'fourth']) probes = retainRegressionProbe(probes, source);
  assert.equal(probes.length, 4);
  assert.equal(retainRegressionProbe(probes, 'fifth'), probes);
  assert.equal(retainRegressionProbe([], 'a'.repeat(4096)).length, 1);
  assert.equal(retainRegressionProbe([], '界'.repeat(1366)).length, 0);
  const duplicate = ['same'];
  assert.equal(retainRegressionProbe(duplicate, 'same'), duplicate);
  assert.equal(retainRegressionProbe([], ' ').length, 0);
  assert.equal(retainRegressionProbe(probes, probes[0]), probes);
});

for (const mode of ['off', 'recover', 'turn-limit']) test(`pinned probes detect a successor regression without mutating the live repair: ${mode}`, {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const enabled = mode !== 'off';
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const path = task.editPaths[0];
  const original = execFileSync('git', ['show', `${task.base}:${path}`], { encoding: 'utf8' });
  const ready = original + '\n// ready-marker\n';
  const bad = ready + '// regression-marker\n';
  const query = `import { readFileSync, appendFileSync } from 'node:fs';
    import assert from 'node:assert/strict';
    const path = ${JSON.stringify(path)}, source = readFileSync(path, 'utf8');
    if (source.includes('ready-marker')) appendFileSync(path, '// replay-mutation\\n');
    assert.ok(!source.includes('regression-marker'));`;
  let calls = 0;
  const roles = [];
  const result = await runAgent(task, receipt.image, 'handoff', 'regression-fixture',
    { maxTurns: mode === 'turn-limit' ? 3 : 6, deadlineMs: 120000, outputTokens: 256 }, async (_id, role, body) => {
      roles.push(role);
      const turn = calls++;
      if (enabled && turn === 4) assert.match(JSON.stringify(body.messages), /Submission blocked/);
      const action = { action: 'finish', paths: [], edits: [], query: '', memory: '' };
      if (turn === 0) { action.action = 'probe'; action.query = query; }
      if ([1, 2, 4].includes(turn)) {
        action.action = 'edit';
        action.edits = [{ path, search: turn === 1 ? original : turn === 2 ? ready : bad,
          replace: turn === 1 ? ready : turn === 2 ? bad : ready }];
      }
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
    }, undefined, { handoffAfterEdit: true, probeRegressionGate: enabled });
  assert.equal(result.outcome, mode === 'turn-limit' ? 'turn_limit' : 'submitted');
  assert.equal(result.files[0].content, mode === 'recover' ? ready : bad);
  assert.equal(result.probeRegressionChecks, mode === 'recover' ? 2 : mode === 'turn-limit' ? 1 : 0);
  assert.equal(result.probeRegressionPassed, enabled ? mode === 'recover' : null);
  assert.equal(result.probeRegressionProbes, enabled ? 1 : 0);
  assert.equal(roles.length, mode === 'recover' ? 6 : mode === 'turn-limit' ? 3 : 4);
  assert.notEqual(roles[1], roles[2]);
  assert.equal(JSON.stringify({ ...result, files: [] }).includes('replay-mutation'), false);
});

test('a regression gate without a passing probe cannot submit at the turn limit', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))[0];
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const result = await runAgent(task, receipt.image, 'strong', 'missing-probe-fixture',
    { maxTurns: 1, deadlineMs: 120000, outputTokens: 256 }, async () => ({ choices: [{ finish_reason: 'stop', message: {
      content: JSON.stringify({ action: 'finish', paths: [], edits: [], query: '', memory: '' }),
    } }] }), undefined, { probeRegressionGate: true });
  assert.equal(result.outcome, 'turn_limit');
  assert.equal(result.probeRegressionPassed, false);
  assert.equal(result.probeRegressionChecks, 0);
  await assert.rejects(runAgent({}, '', 'strong', '', {}, null, null, { probeRegressionGate: 'true' }), /invalid_probe_regression_gate/);
});

test('a timed-out regression replay terminates the trial before another model call', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(receipt => receipt.taskId === task.id);
  const path = task.editPaths[0];
  const original = execFileSync('git', ['show', `${task.base}:${path}`], { encoding: 'utf8' });
  const query = `import { readFileSync } from 'node:fs';
    if (readFileSync(${JSON.stringify(path)}, 'utf8').includes('// stall-replay'))
      await new Promise(() => setInterval(() => {}, 1000));`;
  let calls = 0;
  await assert.rejects(runAgent(task, receipt.image, 'strong', 'replay-timeout-fixture',
    { maxTurns: 5, deadlineMs: 6000, outputTokens: 256 }, async () => {
      const turn = calls++;
      const action = { action: turn === 0 ? 'probe' : turn === 1 ? 'edit' : 'finish',
        paths: [], query: turn === 0 ? query : '', memory: '',
        edits: turn === 1 ? [{ path, search: original, replace: original + '\n// stall-replay\n' }] : [] };
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
    }, undefined, { probeRegressionGate: true }), error => {
    assert.equal(error.message, 'command_timeout');
    const trace = agentFailureTrace(error);
    assert.equal(trace.probeRegressionChecks, 1);
    assert.equal(trace.probeRegressionPassed, false);
    assert.equal(JSON.stringify(trace).includes('stall-replay'), false);
    return true;
  });
  assert.equal(calls, 3);
});


test('supplied guards are pinned without a model call and survive a final source change', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
    .find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
    .receipts.find(row => row.taskId === task.id);
  const path = task.editPaths[0];
  const original = execFileSync('git', ['show', `${task.base}:${path}`], { encoding: 'utf8' });
  task.preservationProbes = [`import {readFileSync} from 'node:fs'; import assert from 'node:assert/strict'; assert.ok(!readFileSync(${JSON.stringify(path)},'utf8').includes('// supplied-guard-regression'));`];
  await assert.rejects(runAgent(task, '', 'strong', '', {}, null), /preservation_requires_regression_gate/);
  for (const regress of [false, true]) {
    let calls = 0;
    const result = await runAgent(task, receipt.image, 'strong', 'supplied-guard-fixture',
      { maxTurns: 1, deadlineMs: 120000, outputTokens: 256 }, async (_id, _role, body) => {
        calls++;
        assert.match(body.messages[1].content, /already pinned/);
        const action = { action: regress ? 'edit' : 'finish', paths: [], query: '', memory: '',
          edits: regress ? [{ path, search: original, replace: original + '\n// supplied-guard-regression\n' }] : [] };
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
      }, undefined, { probeRegressionGate: true });
    assert.equal(calls, 1);
    assert.equal(result.providedRegressionProbes, 1);
    assert.equal(result.probeRegressionChecks, 1);
    assert.equal(result.probeRegressionPassed, !regress);
    assert.equal(JSON.stringify({ ...result, files: [] }).includes('supplied-guard-regression'), false);
  }
});

for (const actionKind of ['edit', 'candidate']) {
  test(`${actionKind} stops after incomplete visible tests without another model call`, {
    skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
  }, async () => {
    const { readFile } = await import('node:fs/promises');
    const { execFileSync } = await import('node:child_process');
    const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
    const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
      .find(task => task.id === 'provided-responses-path');
    const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
      .receipts.find(receipt => receipt.taskId === task.id);
    const path = task.editPaths[0];
    const original = execFileSync('git', ['show', `${task.base}:${path}`], { encoding: 'utf8' });
    const content = `while (true) {}\n${original}`;
    let calls = 0;
    await assert.rejects(runAgent(task, receipt.image, 'strong', 'incomplete-tests-fixture',
      { maxTurns: 3, deadlineMs: 8000, outputTokens: 256 }, async () => {
        calls++;
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          action: actionKind, query: '1', paths: [], memory: '',
          edits: actionKind === 'edit' ? [{ path, search: original, replace: content }] : [],
        }) } }] };
      }, undefined, actionKind === 'candidate' ? { candidates: [[{ path, content }]] } : {}), error => {
      assert.equal(error.message, 'incomplete_test_run');
      assert.equal(toolErrorCode(error), 'incomplete_test_run');
      const trace = agentFailureTrace(error);
      assert.deepEqual(trace.actions, [{ turn: 1, action: actionKind, status: 'incomplete_test_run' }]);
      assert.equal(trace.publicPassed, false);
      assert.equal(trace.invalidActions, 0);
      assert.equal(JSON.stringify(trace).includes('while (true)'), false);
      return true;
    });
    assert.equal(calls, 1);
  });
}


test('edit-handoff turn limits reject invalid scope and reserve a successor turn', async () => {
  for (const handoffMaxTurns of [null, 0, -1, 1.5, '2', NaN, 4]) {
    await assert.rejects(runAgent({}, '', 'handoff', '', { maxTurns: 4 }, null, null,
      { handoffAfterEdit: true, handoffMaxTurns }), /invalid_handoff_turn_limit/);
  }
  for (const [strategy, options] of [['strong', { handoffAfterEdit: true }], ['handoff', {}],
    ['handoff', { handoffOnFinish: true }]]) {
    await assert.rejects(runAgent({}, '', strategy, '', { maxTurns: 4 }, null, null,
      { ...options, handoffMaxTurns: 2 }), strategy === 'strong' ? /invalid_edit_handoff/ : /invalid_handoff_turn_limit/);
  }
});

for (const mode of ['read', 'invalid', 'failed-edit', 'passing-edit', 'submission']) {
  test(`bounded edit handoff preserves successor calls after ${mode}`, {
    skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
  }, async () => {
    const { readFile } = await import('node:fs/promises');
    const { execFileSync } = await import('node:child_process');
    const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
    const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json'))
      .find(task => task.id === 'provided-responses-path');
    const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION))
      .receipts.find(receipt => receipt.taskId === task.id);
    const path = task.editPaths[0];
    const original = execFileSync('git', ['show', `${task.base}:${path}`], { encoding: 'utf8' });
    const repaired = execFileSync('git', ['show', `${task.oracle}:${path}`], { encoding: 'utf8' });
    const broken = `throw new Error('synthetic unfinished edit');\n${original}`;
    const observed = [];
    const result = await runAgent(task, receipt.image, 'handoff', 'bounded-handoff-fixture',
      { maxTurns: 4, deadlineMs: 120000, outputTokens: 256 }, async (_id, role, body) => {
        observed.push(role);
        let action = { action: 'read', paths: task.editPaths, edits: [], query: '', memory: 'unverified notes' };
        if (role === 'openai/gpt-6.1-sol') {
          if (mode === 'invalid') action.action = 'unknown';
          if (mode === 'submission') action.action = 'finish';
          if (observed.length === 1 && ['failed-edit', 'passing-edit'].includes(mode)) {
            action = { ...action, action: 'edit', edits: [{ path, search: original,
              replace: mode === 'failed-edit' ? broken : repaired }] };
          }
        } else if (observed.filter(role => role === 'anthropic/claude-sonnet-5.5').length === 1) {
          assert.match(body.messages.at(-1).content, /taking over an attempted repair/);
          assert.ok(body.messages.at(-1).content.includes(mode === 'failed-edit' ? 'synthetic unfinished edit' : 'Current source:'));
          action = mode === 'passing-edit' ? { ...action, action: 'finish' }
            : { ...action, action: 'edit', edits: [{ path, search: mode === 'failed-edit' ? broken : original, replace: repaired }] };
        } else action.action = 'finish';
        return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(action) } }] };
      }, undefined, { handoffAfterEdit: true, handoffMaxTurns: 2, handoffEvidence: true });
    assert.deepEqual(observed, mode === 'passing-edit'
      ? ['openai/gpt-6.1-sol', 'anthropic/claude-sonnet-5.5']
      : mode === 'submission' ? ['openai/gpt-6.1-sol', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5']
      : ['openai/gpt-6.1-sol', 'openai/gpt-6.1-sol', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5']);
    assert.equal(result.actions.find(action => action.action === 'handoff').reason,
      mode === 'passing-edit' ? 'visible_pass' : mode === 'submission' ? 'submission' : 'turn_limit');
    assert.equal(result.outcome, 'submitted');
    assert.equal(result.publicPassed, true);
    assert.equal(result.files[0].content, repaired);
  });
}


test('source pages keep later lines reachable without preloading entire files', () => {
  const files = [{ path: 'worker/large.ts', content: Array.from({ length: 1200 }, (_, i) => `line ${i + 1}`).join('\n') }];
  const first = editableSourceView(files, '', 200)[0];
  assert.equal(first.content.split('\n').length, 200);
  assert.equal(first.totalLines, 1200);
  assert.equal(first.startLine, 1);
  assert.equal(first.truncated, true);
  const next = sourceView(files, ['worker/large.ts:201-1200'], '', 200)[0];
  assert.equal(next.startLine, 201);
  assert.equal(next.content.split('\n').length, 200);
  assert.equal(next.truncated, true);
  const last = sourceView(files, ['worker/large.ts:1100-1200'], '', 200)[0];
  assert.equal(last.truncated, false);
  assert.match(last.content, /line 1200$/);
  assert.equal(sourceView(files, ['worker/large.ts'], 'line 1100', 2)[0].matches[0].line, 1100);
  for (const value of [0, -1, 401, 1.5, NaN, Infinity, '200', false]) {
    assert.throws(() => editableSourceView(files, '', value), /invalid_source_page_lines/);
  }
});

test('source paging preserves the byte bound for a single oversized line', () => {
  assert.throws(() => editableSourceView([{ path: 'worker/large.ts', content: 'x'.repeat(320001) }], '', 1), /source_view_too_large/);
});

test('paged handoff retains source navigation and fetches current lines after transfer', {
  skip: !process.env.FUSION_PROVIDED_QUALIFICATION,
}, async () => {
  const { readFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { loadTasks } = await import('../scripts/fusion-workloads.mjs');
  const task = (await loadTasks('benchmarks/fusion/provided-reproducer-workloads.json')).find(task => task.id === 'provided-responses-path');
  const receipt = JSON.parse(await readFile(process.env.FUSION_PROVIDED_QUALIFICATION)).receipts.find(row => row.taskId === task.id);
  const original = execFileSync('git', ['show', `${task.base}:${task.editPaths[0]}`], { encoding: 'utf8' });
  const repaired = `${original}\n// paged transfer marker\n`;
  const markerLine = repaired.split('\n').length - 1;
  let calls = 0;
  const result = await runAgent(task, receipt.image, 'handoff', 'paged-transfer',
    { maxTurns: 3, deadlineMs: 120000, outputTokens: 256 }, async (_id, _role, body) => {
      const turn = calls++;
      assert.equal(body.messages.filter(message => message.content.startsWith('Action turns remaining:')).length, 1);
      assert.match(body.messages.find(message => message.content.startsWith('Action turns remaining:')).content,
        new RegExp(`Action turns remaining: ${3 - turn}, including this turn`));
      if (turn === 0) {
        assert.match(body.messages[0].content, /at most 2 lines/);
        const first = JSON.parse(body.messages[1].content.split('Initial editable source (use tools for current source after edits):\n')[1])[0];
        assert.equal(first.content.split('\n').length, 2);
        assert.equal(first.truncated, true);
      }
      if (turn === 1) {
        const page = JSON.parse(body.messages.at(-1).content.split('Current source:\n')[1])[0];
        assert.equal(page.content.split('\n').length, 2);
        assert.equal(page.truncated, true);
        assert.doesNotMatch(page.content, /paged transfer marker/);
      }
      if (turn === 2) assert.match(body.messages.at(-1).content, /paged transfer marker/);
      const action = turn === 0 ? { action: 'edit', paths: [], query: '', edits: [{ path: task.editPaths[0], search: original, replace: repaired }] }
        : turn === 1 ? { action: 'read', paths: [`${task.editPaths[0]}:${markerLine}-${markerLine}`], query: '', edits: [] }
        : { action: 'finish', paths: [], query: '', edits: [] };
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...action, memory: '' }) } }] };
    }, undefined, { handoffAfterEdit: true, preloadSource: true, sourcePageLines: 2, showActionBudget: true });
  assert.equal(calls, 3);
  assert.equal(result.handoffUsed, true);
  assert.equal(result.publicPassed, true);
  assert.equal(result.files[0].content, repaired);
});


test('paging rejects auxiliary model strategies before allocating a sandbox', async () => {
  for (const strategy of ['planned', 'critique', 'panel', 'candidate-ensemble']) {
    await assert.rejects(runAgent({}, 'unread-image', strategy, 'unsupported', {}, () => {}, undefined, { sourcePageLines: 200 }), /unsupported_source_paging/);
  }
});
test('empty insertion is limited to an empty declared new file', () => {
  const path = 'worker/new-module.ts', task = { editPaths: [path], newPaths: [path] };
  const edit = { path, search: '', replace: 'export const value = 1;' };
  assert.deepEqual(replaceEdits(task, [{ path, content: '' }], [edit]), [{ path, content: edit.replace }]);
  assert.throws(() => replaceEdits({ editPaths: [path] }, [{ path, content: '' }], [edit]), /invalid_edit/);
  assert.throws(() => replaceEdits(task, [{ path, content: 'existing' }], [edit]), /invalid_edit/);
  assert.throws(() => replaceEdits(task, [{ path, content: '' }], [edit, edit]), /invalid_edit/);
});

test('agent creates and submits a declared new module in a real sandbox', {
  skip: !process.env.FUSION_NATIVE_IMAGE,
}, async () => {
  const path = 'worker/fusion-new-module.ts', content = 'export const value = 1;\n';
  const task = { id: 'new-module', instruction: 'Create the declared module.',
    editPaths: [path], newPaths: [path], visibleTests: ['worker/test/accounting.test.mjs'] };
  let calls = 0;
  const result = await runAgent(task, process.env.FUSION_NATIVE_IMAGE, 'strong', 'new-module',
    { maxTurns: 2, deadlineMs: 120000, outputTokens: 256 }, async (_id, _role, body) => {
      assert.match(body.messages[0].content, /Declared new files start empty/);
      return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        action: calls++ ? 'finish' : 'edit', paths: [], query: '', memory: '',
        edits: calls === 1 ? [{ path, search: '', replace: content }] : [],
      }) } }] };
    });
  assert.equal(result.publicPassed, true);
  assert.deepEqual(result.files, [{ path, content }]);
  assert.deepEqual(result.actions.map(action => action.action), ['edit', 'finish']);
});


test('edit failure details are executor-owned immutable copies', async () => {
  const { editFailureDetail } = await import('../scripts/fusion-agent-benchmark.mjs');
  const task = { editPaths: ['worker/a.ts'] }, files = [{ path: 'worker/a.ts', content: 'value' }];
  let error;
  try { replaceEdits(task, files, [{ path: 'worker/a.ts', search: 'missing', replace: 'new' }]); } catch (caught) { error = caught; }
  const detail = editFailureDetail(error);
  assert.deepEqual(detail, { ordinal: 1, path: 'worker/a.ts', reason: 'no match' });
  assert.equal(Object.isFrozen(detail), true);
  assert.notEqual(editFailureDetail(error), detail);
  const forged = Object.assign(new Error('search_must_match_once'), { ordinal: 7, path: 'private', reason: 'forged' });
  assert.equal(editFailureDetail(forged), undefined);
  assert.equal(files[0].content, 'value');
});
