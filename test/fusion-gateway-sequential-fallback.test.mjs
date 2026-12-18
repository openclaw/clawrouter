import assert from 'node:assert/strict';
import test from 'node:test';
import { runGatewaySequentialFallback } from '../scripts/fusion-gateway-sequential-fallback.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const response = (edits, extra = {}) => Response.json({model: 'served', choices: [
  {message: {role: 'assistant', content: JSON.stringify({edits})}, finish_reason: 'stop', ...extra},
], usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
const edit = path => ({path, startLine: 1, search: 'broken', replace: 'fixed'});

function setup({ verify, answer, budget = 1000, priorCost = 0 } = {}) {
  const requests = [], checks = [];
  const originals = ['api.js', 'caller.js'].map(path => ({path, content: 'broken'}));
  const ledger = new SpendLedger({trialBudgetMicros: budget, campaignBudgetMicros: budget, priorCostMicros: priorCost}, async () => {});
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'synthetic',
    fetcher: async (_, options) => {
      const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
      requests.push({body, prompt});
      return answer ? answer({body, prompt, signal: options.signal}) : response(prompt.editableFiles.map(file => edit(file.path)));
    }});
  const sequence = {transport, ledger, trialId: 'sequence',
    pricing: {costBasis: 'gateway_client_estimate', pins: ['example/a', 'example/b', 'example/strong'].map(model => ({model})),
      quote: () => 100, estimate: () => 5},
    task: {editPaths: originals.map(file => file.path)}, originals,
    expectedDigests: Object.fromEntries(originals.map(file => [file.path, hash(file.content)])),
    contextFiles: [{path: 'readonly.js', content: 'keep'}],
    stages: [{id: 'api', path: 'api.js', model: 'example/a', instruction: 'fix api', expectedTests: 1},
      {id: 'caller', path: 'caller.js', model: 'example/b', instruction: 'fix caller', expectedTests: 2}],
    verify: async (files, context) => {
      checks.push({files: structuredClone(files), ...context});
      return verify ? verify(files, context) : {valid: true, compilerPassed: true, passed: true, assertions: context.final ? 2 : 1};
    }};
  const fallback = {model: 'example/strong', instruction: 'fix the entire original task'};
  return {options: {sequence, fallback}, requests, checks, ledger};
}

test('a passing sequence never dispatches fallback and retains its own evidence', async () => {
  const state = setup();
  const result = await runGatewaySequentialFallback(state.options);
  assert.equal(result.publicPassed, true);
  assert.equal(result.selected, 'sequence');
  assert.equal(result.fallback, null);
  assert.equal(result.costMicros, 10);
  assert.equal(state.ledger.total(), 10);
  assert.deepEqual(state.requests.map(row => row.body.model), ['example/a', 'example/b']);
  assert.deepEqual(result.artifact, result.sequence.artifact);
});

for (const failedStage of ['api', 'caller']) {
  test(`a rejected ${failedStage} stage gets one fresh original-source whole-task fallback`, async () => {
    const state = setup({verify: (_, context) => ({valid: true, compilerPassed: true,
      passed: context.stage !== failedStage, assertions: context.final ? 2 : 1})});
    const result = await runGatewaySequentialFallback(state.options);
    assert.equal(result.publicPassed, true);
    assert.equal(result.selected, 'fallback');
    assert.equal(result.fallbackReason, 'verification');
    assert.equal(result.sequence.publicPassed, false);
    assert.equal(result.fallback.passed, true);
    assert.equal(result.costMicros, failedStage === 'api' ? 10 : 15);
    assert.equal(state.ledger.total(), result.costMicros);
    assert.deepEqual(state.requests.at(-1).prompt.editableFiles.map(file => file.sha256), [hash('broken'), hash('broken')]);
    assert.deepEqual(state.requests.at(-1).prompt.readOnlyFiles, [{path: 'readonly.js', content: 'keep'}]);
    assert.equal(state.requests.filter(row => row.body.model === 'example/strong').length, 1);
    assert.equal(state.checks.at(-1).stage, 'fallback');
    assert.equal(state.checks.at(-1).final, true);
    assert.deepEqual(result.artifact.map(file => file.content), ['fixed', 'fixed']);
    assert.deepEqual(state.options.sequence.originals.map(file => file.content), ['broken', 'broken']);
  });
}

test('fallback failure preserves both attempts without accepting an artifact', async () => {
  const state = setup({verify: (_, context) => context.stage === 'fallback'
    ? {valid: true, kind: 'compile-failed', compilerPassed: false, passed: false, assertions: 0}
    : {valid: true, compilerPassed: true, passed: false, assertions: 1}});
  const result = await runGatewaySequentialFallback(state.options);
  assert.equal(result.publicPassed, false);
  assert.equal(result.artifact, null);
  assert.equal(result.selected, null);
  assert.equal(result.sequence.costMicros, 5);
  assert.equal(result.fallback.costMicros, 5);
  assert.equal(result.costMicros, 10);
  assert.equal(result.fallback.verifications[0].assertions, 0);
  assert.equal(state.requests.length, 2);
});

test('prior campaign spend stays in the ledger without entering the new path cost', async () => {
  const state = setup({priorCost: 50, verify: (_, context) => ({valid: true, compilerPassed: true,
    passed: context.stage === 'fallback', assertions: context.final ? 2 : 1})});
  const result = await runGatewaySequentialFallback(state.options);
  assert.equal(result.costMicros, 10);
  assert.equal(state.ledger.total(), 10);
  assert.equal(state.ledger.config.priorCostMicros, 50);
});

test('a separate fallback verifier must certify the complete final count', async () => {
  const state = setup({verify: () => ({valid: true, compilerPassed: true, passed: false, assertions: 1})});
  state.options.fallback.verify = () => ({valid: true, compilerPassed: true, passed: true, assertions: 1});
  await assert.rejects(runGatewaySequentialFallback(state.options), /gateway_verification_incomplete/);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
});

test('a source admission rejection can use the one fresh fallback', async () => {
  const state = setup({answer: ({body, prompt}) => response(body.model === 'example/a'
    ? [edit('caller.js')] : prompt.editableFiles.map(file => edit(file.path)))});
  const result = await runGatewaySequentialFallback(state.options);
  assert.equal(result.publicPassed, true);
  assert.equal(result.fallbackReason, 'edit-admission');
  assert.equal(state.requests.length, 2);
  assert.equal(state.checks.length, 1);
});

test('a truncated response is not mistaken for a source rejection', async () => {
  const state = setup({answer: ({prompt}) => response(prompt.editableFiles.map(file => edit(file.path)), {finish_reason: 'length'})});
  const result = await runGatewaySequentialFallback(state.options);
  assert.equal(result.publicPassed, false);
  assert.equal(result.fallback, null);
  assert.equal(state.requests.length, 1);
});

test('refusal does not dispatch another model', async () => {
  const state = setup({answer: () => Response.json({model: 'served', choices: [
    {message: {role: 'assistant', content: null, refusal: 'refused'}, finish_reason: 'stop'},
  ], usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}})});
  await assert.rejects(runGatewaySequentialFallback(state.options));
  assert.equal(state.requests.length, 1);
});

test('unknown charges and incomplete verification do not trigger fallback', async () => {
  const unknown = setup({answer: () => new Response('unknown', {status: 520})});
  await assert.rejects(runGatewaySequentialFallback(unknown.options));
  assert.equal(unknown.requests.length, 1);
  assert.equal(unknown.ledger.blocked, true);
  assert.equal(unknown.ledger.attempts[0].costMicros, null);
  const incomplete = setup({verify: () => ({valid: false, passed: false, compilerPassed: true, assertions: 0})});
  await assert.rejects(runGatewaySequentialFallback(incomplete.options), /gateway_verification_failed/);
  assert.equal(incomplete.requests.length, 1);
});

test('the remaining budget is checked again before fallback dispatch', async () => {
  const state = setup({budget: 100, verify: () => ({valid: true, compilerPassed: true, passed: false, assertions: 1})});
  await assert.rejects(runGatewaySequentialFallback(state.options), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
});

test('invalid fallback and later sequence configuration fail before any call', async () => {
  for (const mutate of [
    o => { o.fallback.model = 'example/absent'; },
    o => { o.fallback.instruction = ''; },
    o => { o.fallback.maxCompletionTokens = null; },
    o => { o.fallback.verify = 'invalid'; },
    o => { o.fallback.extra = true; },
    o => { o.sequence.stages[1].expectedTests = 0; },
    o => { o.sequence.stages[1].path = 'api.js'; },
  ]) {
    const state = setup(); mutate(state.options);
    await assert.rejects(runGatewaySequentialFallback(state.options));
    assert.deepEqual(state.requests, []);
    assert.deepEqual(state.ledger.attempts, []);
  }
});

test('a callback cannot replace the fallback model or original snapshot', async () => {
  const state = setup({verify: (_, context) => {
    if (context.stage !== 'fallback') {
      state.options.fallback.model = 'example/absent';
      state.options.sequence.originals[0].content = 'changed';
    }
    return {valid: true, compilerPassed: true, passed: context.stage === 'fallback', assertions: context.final ? 2 : 1};
  }});
  const result = await runGatewaySequentialFallback(state.options);
  assert.equal(result.publicPassed, true);
  assert.equal(state.requests.at(-1).body.model, 'example/strong');
  assert.equal(state.requests.at(-1).prompt.editableFiles[0].sha256, hash('broken'));
});

test('abort during verification drains that check and prevents fallback', async () => {
  let enter, release;
  const started = new Promise(resolve => { enter = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  const controller = new AbortController();
  const state = setup({verify: async () => { enter(); await held; return {valid: true, compilerPassed: true, passed: false, assertions: 1}; }});
  state.options.sequence.signal = controller.signal;
  const pending = runGatewaySequentialFallback(state.options);
  await started;
  controller.abort(); release();
  await assert.rejects(pending);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
});
