import assert from 'node:assert/strict';
import test from 'node:test';
import {runGatewayReviewPlan} from '../scripts/fusion-gateway-review-context.mjs';
import {runGatewayMentoredRepair} from '../scripts/fusion-gateway-mentored-repair.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';
import {hash} from '../scripts/fusion-workloads.mjs';

function setup(select = {action: 'select', editPaths: ['b.js'], readOnlyPaths: ['a.js'], selectors: ['a.js', 'b.js']}) {
  const requests = [];
  const ledger = new SpendLedger({trialBudgetMicros: 100, campaignBudgetMicros: 100, priorCostMicros: 0}, async () => {});
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'fixture',
    fetcher: async (_, options) => {
      const body = JSON.parse(options.body); requests.push(body);
      const action = typeof select === 'function' ? select(body) : select;
      return Response.json({model: 'model', choices: [{message: {role: 'assistant', content: JSON.stringify(action)},
        finish_reason: 'stop'}], usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
    }});
  return {requests, ledger, config: {transport, ledger, trialId: 'plan', model: 'example/model',
    pricing: {costBasis: 'gateway_client_estimate', pins: [{model: 'example/model'}], quote: () => 20, estimate: () => 5},
    task: {editPaths: ['a.js']}, originals: [{path: 'a.js', content: 'old\n'}], files: [{path: 'a.js', content: 'candidate\n'}],
    repositoryFiles: [{path: 'a.js', content: 'old\n'}, {path: 'b.js', content: 'second site\n'},
      {path: 'test.js', content: 'protected\n'}], readOnlyPaths: ['test.js'],
    modelInput: {instanceId: 'example-1', repository: 'example/repo', baseCommit: 'a'.repeat(40),
      issues: [{number: 1, title: 'Fix both sites', body: 'Keep the behavior consistent.'}]}, maxTurns: 1}};
}

test('review planning adds a missing source file and preserves the existing candidate', async () => {
  const state = setup();
  const result = await runGatewayReviewPlan(state.config);
  assert.deepEqual(result.task.editPaths, ['a.js', 'b.js']);
  assert.deepEqual(result.originals, state.config.repositoryFiles.slice(0, 2));
  assert.deepEqual(result.files, [state.config.files[0], state.config.repositoryFiles[1]]);
  assert.deepEqual(result.expandedPaths, ['b.js']);
  assert.deepEqual(result.contextFiles, []);
  assert.deepEqual(result.expectedDigests, {'a.js': hash('old\n'), 'b.js': hash('second site\n')});
  assert.equal(result.binding.candidateDigests['a.js'], hash('candidate\n'));
  assert.equal(state.ledger.total(), 5);
  assert.ok(Object.isFrozen(result.files[1]));
});

test('protected paths cannot be promoted into a repair plan', async () => {
  const state = setup({action: 'select', editPaths: ['test.js'], readOnlyPaths: [], selectors: ['test.js']});
  await assert.rejects(runGatewayReviewPlan(state.config), error => {
    assert.equal(error.discovery.toolErrors[0].code, 'discovery_readonly_path');
    return true;
  });
  assert.equal(state.ledger.total(), 5);
});

test('review planning requires an explicit valid read-only policy before spending', async () => {
  for (const policy of [undefined, Array(1), ['missing.js'], ['test.js', 'test.js'], ['a.js']]) {
    const state = setup(); state.config.readOnlyPaths = policy;
    await assert.rejects(runGatewayReviewPlan(state.config));
    assert.equal(state.requests.length, 0);
  }
});

test('the complete retained scope is bounded even when discovery selects only the new file', async () => {
  const state = setup({action: 'select', editPaths: ['b.js'], readOnlyPaths: [], selectors: ['b.js']});
  state.config.originals[0].content = 'a'.repeat(600);
  state.config.files[0].content = 'b'.repeat(600);
  state.config.repositoryFiles[0].content = state.config.originals[0].content;
  state.config.repositoryFiles[1].content = 'c'.repeat(600);
  state.config.maxSourceBytes = 1024;
  await assert.rejects(runGatewayReviewPlan(state.config), /review_plan_source_limit/);
  assert.equal(state.ledger.total(), 5);
});

test('planning snapshots both source and policy before asynchronous discovery', async () => {
  let state;
  state = setup(() => {
    state.config.repositoryFiles[1].content = 'mutated';
    state.config.readOnlyPaths.push('b.js');
    return {action: 'select', editPaths: ['b.js'], readOnlyPaths: [], selectors: ['b.js']};
  });
  const result = await runGatewayReviewPlan(state.config);
  assert.equal(result.files[1].content, 'second site\n');
  assert.equal(result.expectedDigests['b.js'], hash('second site\n'));
});

test('expanded planning feeds a grounded revision without discarding the first repair', async () => {
  let call = 0;
  const state = setup(() => [
    {action: 'select', editPaths: ['b.js'], readOnlyPaths: [], selectors: ['b.js']},
    {findings: [{path: 'b.js', startLine: 1, quote: 'second site', reason: 'This site also needs the repair.'}]},
    {edits: [{path: 'b.js', startLine: 1, search: 'second site\n', replace: 'fixed second site\n'}]},
  ][call++]);
  const plan = await runGatewayReviewPlan(state.config);
  const result = await runGatewayMentoredRepair({...state.config, ...plan,
    instruction: 'Fix both sites.', models: {mentor: 'example/model', worker: 'example/model'},
    initialCostMicros: plan.costMicros, expectedTests: 1, contextMode: 'prefer-full-after',
    verify: async () => ({valid: true, passed: true, compilerPassed: true, assertions: 1})});
  assert.deepEqual(result.files, [{path: 'a.js', content: 'candidate\n'}, {path: 'b.js', content: 'fixed second site\n'}]);
  assert.equal(state.ledger.total(), 15);
  assert.equal(state.requests.length, 3);
});

test('the retained and discovered files share one eight-file scope limit', async () => {
  const state = setup({action: 'select', editPaths: ['b.js'], readOnlyPaths: [], selectors: ['b.js']});
  state.config.originals = Array.from({length: 8}, (_, i) => ({path: `existing-${i}.js`, content: 'base\n'}));
  state.config.files = state.config.originals.map(file => ({...file, content: 'candidate\n'}));
  state.config.task.editPaths = state.config.originals.map(file => file.path);
  state.config.repositoryFiles = [...state.config.originals, ...state.config.repositoryFiles.slice(1)];
  await assert.rejects(runGatewayReviewPlan(state.config), /review_plan_path_limit/);
  assert.equal(state.ledger.total(), 5);
});

test('an oversized retained candidate fails before discovery spends', async () => {
  const state = setup();
  state.config.files[0].content = 'a'.repeat(1025);
  state.config.maxSourceBytes = 1024;
  await assert.rejects(runGatewayReviewPlan(state.config), /review_plan_source_limit/);
  assert.equal(state.requests.length, 0);
});
