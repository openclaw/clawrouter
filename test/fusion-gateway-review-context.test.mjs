import assert from 'node:assert/strict';
import test from 'node:test';
import {runGatewayReviewContext} from '../scripts/fusion-gateway-review-context.mjs';
import {runGatewayMentoredRepair} from '../scripts/fusion-gateway-mentored-repair.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';
import {hash} from '../scripts/fusion-workloads.mjs';

const select = {action: 'select', editPaths: ['a.js'], readOnlyPaths: ['helper.js'],
  selectors: ['a.js', 'helper.js:1-1']};
const response = action => Response.json({model: 'model',
  choices: [{message: {role: 'assistant', content: JSON.stringify(action)}, finish_reason: 'stop'}],
  usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});

function setup(actions = [select], persist = async () => {}) {
  const requests = [];
  const ledger = new SpendLedger({trialBudgetMicros: 100, campaignBudgetMicros: 100, priorCostMicros: 0}, persist);
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'fixture',
    fetcher: async (_, options) => {
      const body = JSON.parse(options.body); requests.push(body);
      const action = actions[requests.length - 1];
      return typeof action === 'function' ? action(body) : response(action);
    }});
  return {requests, ledger, config: {transport, ledger, trialId: 'review', model: 'example/model',
    pricing: {costBasis: 'gateway_client_estimate', pins: [{model: 'example/model'}], quote: () => 20, estimate: () => 5},
    task: {editPaths: ['a.js']}, originals: [{path: 'a.js', content: 'old\n'}],
    files: [{path: 'a.js', content: 'candidate\n'}],
    repositoryFiles: [{path: 'a.js', content: 'old\n'}, {path: 'helper.js', content: 'contract\nomitted\n'}],
    modelInput: {instanceId: 'example-1', repository: 'example/repo', baseCommit: 'a'.repeat(40),
      issues: [{number: 1, title: 'Fix the value', body: 'Follow the contract.', hidden: 'private-evaluator'}],
      hints: 'private-hint', evaluation: 'private-reference'}}};
}

test('review discovery forwards the explicit search case policy', async () => {
  const state = setup([{action: 'search', query: 'CANDIDATE', mode: 'lines'}, select]);
  const result = await runGatewayReviewContext({...state.config, caseSensitiveSearch: false});
  assert.equal(result.discovery.caseSensitiveSearch, false);
  const feedback = state.requests[1].messages.filter(message => message.role === 'user')
    .map(message => JSON.parse(message.content)).find(value => value.matches);
  assert.equal(feedback.matches[0].content, 'candidate');
  assert.equal(feedback.matches[0].line, 1);
});

test('discovers selected read-only windows from the current candidate and binds both snapshots', async () => {
  const state = setup([{action: 'read', selectors: ['a.js']}, select]);
  const result = await runGatewayReviewContext(state.config);
  assert.equal(result.costMicros, 10);
  assert.equal(state.ledger.total(), 10);
  assert.equal(result.binding.candidateDigests['a.js'], hash('candidate\n'));
  assert.match(result.binding.originalManifestSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(result.contextFiles.map(file => file.path), ['helper.js']);
  assert.match(result.contextFiles[0].content, /1\|contract/);
  assert.doesNotMatch(result.contextFiles[0].content, /omitted/);
  assert.equal(result.contextDigests['helper.js'], hash(result.contextFiles[0].content));
  assert.ok(Object.isFrozen(result.contextFiles[0]));
  const sent = JSON.stringify(state.requests);
  assert.match(sent, /candidate/);
  assert.doesNotMatch(sent, /private-evaluator|private-hint|private-reference/);
  assert.deepEqual(state.config.files, [{path: 'a.js', content: 'candidate\n'}]);
});

test('discovery composes with grounded review and revision on one ledger', async () => {
  const state = setup([select,
    () => response({findings: [{path: 'a.js', startLine: 1, quote: 'candidate', reason: 'Follow the helper contract.'}]}),
    () => response({edits: [{path: 'a.js', startLine: 1, search: 'candidate\n', replace: 'fixed\n'}]}),
  ]);
  const context = await runGatewayReviewContext(state.config);
  const reviewed = await runGatewayMentoredRepair({...state.config,
    instruction: 'Follow the helper contract.', models: {mentor: 'example/model', worker: 'example/model'},
    contextFiles: context.contextFiles, initialCostMicros: context.costMicros, expectedTests: 1,
    verify: async () => ({valid: true, passed: true, compilerPassed: true, assertions: 1})});
  assert.equal(reviewed.files[0].content, 'fixed\n');
  assert.equal(reviewed.costMicros, 15);
  assert.equal(state.ledger.total(), 15);
  assert.equal(state.requests.length, 3);
  for (const request of state.requests.slice(1)) {
    assert.deepEqual(JSON.parse(request.messages[1].content).contextFiles, context.contextFiles);
  }
  assert.deepEqual(reviewed.contextDigests, context.contextDigests);
  assert.ok(state.ledger.attempts.every(attempt => attempt.trialId === 'review'));
});

test('rejects stale originals, incomplete candidates and invalid limits before dispatch', async () => {
  for (const mutate of [
    config => { config.originals[0].content = 'wrong base'; },
    config => { config.files = []; },
    config => { config.repositoryFiles.pop(); config.repositoryFiles[0].path = 'missing.js'; },
    config => { config.maxSourceBytes = 0; },
    config => { config.maxSourceBytes = 524289; },
    config => { config.modelInput.baseCommit = 'bad'; },
  ]) {
    const state = setup(); mutate(state.config);
    await assert.rejects(runGatewayReviewContext(state.config));
    assert.equal(state.requests.length, 0);
    assert.equal(state.ledger.total(), 0);
  }
});

test('context selection cannot promote a repository dependency into edit scope', async () => {
  const state = setup([{action: 'select', editPaths: ['helper.js'], readOnlyPaths: [], selectors: ['helper.js']}]);
  await assert.rejects(runGatewayReviewContext({...state.config, maxTurns: 1}), error => {
    assert.equal(error.discovery.toolErrors[0].code, 'discovery_readonly_path');
    assert.equal(error.reviewContext.binding.candidateDigests['a.js'], hash('candidate\n'));
    return true;
  });
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
});

test('the first call snapshots repository context before the caller can mutate it', async () => {
  let state;
  state = setup([() => {
    state.config.repositoryFiles[1].content = 'caller mutation';
    state.config.files[0].content = 'caller mutation';
    return response(select);
  }]);
  const result = await runGatewayReviewContext(state.config);
  assert.match(result.contextFiles[0].content, /contract/);
  assert.doesNotMatch(result.contextFiles[0].content, /caller mutation/);
  assert.equal(result.binding.candidateDigests['a.js'], hash('candidate\n'));
});

test('candidate files selected as read-only anchors do not become duplicate context', async () => {
  const state = setup([{action: 'select', editPaths: ['a.js'], readOnlyPaths: ['b.js', 'helper.js'],
    selectors: ['a.js', 'b.js', 'helper.js:1-1']}]);
  state.config.task.editPaths.push('b.js');
  state.config.originals.push({path: 'b.js', content: 'old second\n'});
  state.config.files.push({path: 'b.js', content: 'current second\n'});
  state.config.repositoryFiles.push({path: 'b.js', content: 'old second\n'});
  const result = await runGatewayReviewContext(state.config);
  assert.deepEqual(result.contextFiles.map(file => file.path), ['helper.js']);
  assert.deepEqual(Object.keys(result.binding.candidateDigests), ['a.js', 'b.js']);
});

test('discovery cannot reset the budget already spent by the candidate', async () => {
  const state = setup();
  const prior = await state.ledger.reserve('review', 'example/model', 90);
  await state.ledger.settle(prior, 90, 200);
  await assert.rejects(runGatewayReviewContext(state.config), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 0);
  assert.equal(state.ledger.total(), 90);
});

test('unknown charges block reuse while retaining the candidate binding', async () => {
  const state = setup([() => new Response('unreported provider error', {status: 520})]);
  await assert.rejects(runGatewayReviewContext(state.config), error => {
    assert.equal(error.reviewContext.binding.candidateDigests['a.js'], hash('candidate\n'));
    assert.equal(error.attempts[0].costMicros, null);
    return true;
  });
  assert.equal(state.ledger.blocked, true);
  assert.equal(state.ledger.total(), 20);
});

test('caller cancellation after settlement returns no context and retains its charge', async () => {
  const controller = new AbortController();
  let state;
  state = setup([select], async () => {
    if (state?.ledger.attempts.some(row => row.costMicros === 5)) controller.abort();
  });
  await assert.rejects(runGatewayReviewContext({...state.config, signal: controller.signal}), error => {
    assert.equal(error.reviewContext.binding.candidateDigests['a.js'], hash('candidate\n'));
    return true;
  });
  assert.equal(state.ledger.total(), 5);
  assert.equal(state.requests.length, 1);
});

test('review discovery forwards lossless selection splitting', async () => {
  const state = setup([{...select, selectors: ['a.js', 'helper.js:1-456']}]);
  state.config.repositoryFiles[1].content = 'contract\n'.repeat(456);
  const result = await runGatewayReviewContext({...state.config, splitSelectionWindows: true});
  assert.equal(result.discovery.splitSelectionWindows, true);
  assert.equal(result.selection.sourceWindows.length, 3);
  assert.equal(state.requests.length, 1);
});
