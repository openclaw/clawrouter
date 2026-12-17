import assert from 'node:assert/strict';
import test from 'node:test';
import { runGatewaySequentialRepair } from '../scripts/fusion-gateway-sequential-repair.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const response = edits => Response.json({model: 'served', choices: [
  {message: {role: 'assistant', content: JSON.stringify({edits})}, finish_reason: 'stop'},
], usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
const edit = (path, replace = 'fixed') => ({path, startLine: 1, search: 'broken', replace});

function setup({answer, verify, budget = 1000} = {}) {
  const requests = [], checks = [], steps = [];
  const originals = ['api.js', 'caller.js'].map(path => ({path, content: 'broken'}));
  const ledger = new SpendLedger({trialBudgetMicros: budget, campaignBudgetMicros: budget, priorCostMicros: 0}, async () => {});
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'synthetic',
    fetcher: async (_, options) => {
      const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
      requests.push({body, prompt});
      return answer ? answer({body, prompt, signal: options.signal}) : response(prompt.editableFiles.map(f => edit(f.path)));
    }});
  const config = {transport, ledger, trialId: 'sequence',
    pricing: {costBasis: 'gateway_client_estimate', pins: [{model: 'example/a'}, {model: 'example/b'}],
      quote: () => 100, estimate: () => 5},
    task: {editPaths: originals.map(f => f.path)}, originals,
    expectedDigests: Object.fromEntries(originals.map(f => [f.path, hash(f.content)])),
    contextFiles: [{path: 'readonly.js', content: 'keep'}],
    stages: [{id: 'api', path: 'api.js', model: 'example/a', instruction: 'fix api', expectedTests: 1},
      {id: 'caller', path: 'caller.js', model: 'example/b', instruction: 'fix caller', expectedTests: 2}],
    verify: async (files, context) => {
      checks.push({files: structuredClone(files), ...context});
      return verify ? verify(files, context) : {valid: true, compilerPassed: true, passed: true, assertions: context.final ? 2 : 1};
    }, onStep: step => { steps.push(step); }};
  return {config, ledger, requests, checks, steps};
}

test('ordered gateway workers receive actual verified source and verify each full artifact once', async () => {
  const state = setup();
  const result = await runGatewaySequentialRepair(state.config);
  assert.equal(result.publicPassed, true);
  assert.equal(result.completedStages, 2);
  assert.equal(result.costMicros, 10);
  assert.equal(state.ledger.total(), 10);
  assert.deepEqual(state.requests.map(r => r.body.model), ['example/a', 'example/b']);
  assert.deepEqual(state.requests[1].prompt.readOnlyFiles, [{path: 'api.js', content: 'fixed'}, {path: 'readonly.js', content: 'keep'}]);
  assert.deepEqual(state.checks.map(c => [c.stage, c.index, c.final, c.files.map(f => f.content)]), [
    ['api', 0, false, ['fixed', 'broken']], ['caller', 1, true, ['fixed', 'fixed']],
  ]);
  assert.deepEqual(state.steps.map(s => [s.stagePassed, s.publicPassed]), [[true, false], [true, true]]);
  assert.deepEqual(result.artifact, state.config.originals.map(f => ({...f, content: 'fixed'})));
  assert.equal(result.preflights.length, 2);
  assert.equal(result.preflights[0].requests[0].requestSha256, state.ledger.attempts[0].gateway.requestSha256);
  assert.notEqual(result.preflights[1].requests[0].requestSha256, state.ledger.attempts[1].gateway.requestSha256);
  assert.deepEqual(result.workerResults.map(r => r.stage), ['api', 'caller']);
});

test('malformed later stages and unsupported strategies fail before any model call', async () => {
  for (const mutate of [
    c => { c.stages[1].model = 'example/unpriced'; },
    c => { c.stages[1].instruction = ''; },
    c => { c.stages[1].maxCompletionTokens = null; },
    c => { c.stages[1].reasoningEffort = 'invalid'; },
    c => { c.stages[1].sourceWindows = [{startLine: 0, endLine: 1}]; },
    c => { c.stages[1].path = 'api.js'; },
    c => { c.stages[1].id = 'api'; },
    c => { c.stages[1].expectedTests = 0; },
    c => { c.stages[1].repair = true; },
    c => { c.repairWorkerOnTestFailure = true; },
    c => { c.expectedDigests['caller.js'] = '0'.repeat(64); },
    c => { c.trialId = undefined; },
    c => { c.contextFiles.push({path: 'api.js', content: 'conflict'}); },
  ]) {
    const state = setup();
    mutate(state.config);
    await assert.rejects(runGatewaySequentialRepair(state.config));
    assert.deepEqual(state.requests, []);
    assert.deepEqual(state.checks, []);
    assert.deepEqual(state.ledger.attempts, []);
  }
});

test('an intermediate native rejection stops the sequence and retains its cost', async () => {
  const state = setup({verify: () => ({valid: true, compilerPassed: true, passed: false, assertions: 1})});
  const result = await runGatewaySequentialRepair(state.config);
  assert.equal(result.publicPassed, false);
  assert.equal(result.completedStages, 0);
  assert.equal(result.costMicros, 5);
  assert.equal(state.ledger.total(), 5);
  assert.equal(state.requests.length, 1);
  assert.equal(state.checks.length, 1);
  assert.deepEqual(result.steps.map(s => s.publicPassed), [false]);
});

test('an intermediate pass cannot accept a failed final artifact', async () => {
  const state = setup({verify: (_, {final}) => ({valid: true, compilerPassed: true, passed: !final, assertions: final ? 2 : 1})});
  const result = await runGatewaySequentialRepair(state.config);
  assert.equal(result.publicPassed, false);
  assert.equal(result.completedStages, 1);
  assert.equal(result.costMicros, 10);
  assert.deepEqual(result.steps.map(s => s.publicPassed), [false, false]);
});

test('a worker cannot edit a sibling file or bypass compiler evidence', async () => {
  const escaped = setup({answer: () => response([edit('caller.js')])});
  const rejected = await runGatewaySequentialRepair(escaped.config);
  assert.equal(rejected.publicPassed, false);
  assert.equal(escaped.requests.length, 1);
  assert.equal(escaped.checks.length, 0);
  for (const fields of [{compilerPassed: undefined}, {assertions: 0}, {skipped: 1}, {valid: false}]) {
    const state = setup({verify: () => ({valid: true, compilerPassed: true, passed: true, assertions: 1, ...fields})});
    await assert.rejects(runGatewaySequentialRepair(state.config), /gateway_verification_failed/);
    assert.equal(state.requests.length, 1);
    assert.equal(state.ledger.total(), 5);
  }
});

test('verification and step callbacks cannot mutate the next artifact or plan', async () => {
  const state = setup({verify: (files, {final}) => {
    files[0].content = 'unverified';
    state.config.stages[1].model = 'example/unpriced';
    return {valid: true, compilerPassed: true, passed: true, assertions: final ? 2 : 1};
  }});
  state.config.onStep = step => { step.stage = 'changed'; };
  const result = await runGatewaySequentialRepair(state.config);
  assert.equal(result.publicPassed, true);
  assert.equal(state.requests[1].body.model, 'example/b');
  assert.equal(state.requests[1].prompt.readOnlyFiles[0].content, 'fixed');
  assert.deepEqual(result.artifact.map(f => f.content), ['fixed', 'fixed']);
});

test('dispatch rechecks changed context after static preflight', async () => {
  const state = setup();
  const prepare = state.config.transport.prepare;
  state.config.transport = {...state.config.transport, prepare: body => {
    const prompt = JSON.parse(body.messages[1].content);
    if (body.model === 'example/b' && prompt.readOnlyFiles.some(f => f.content === 'fixed')) throw Error('new-context-too-large');
    return prepare(body);
  }};
  await assert.rejects(runGatewaySequentialRepair(state.config), /new-context-too-large/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
});

test('each stage still reserves against the real remaining budget', async () => {
  const state = setup({budget: 100});
  await assert.rejects(runGatewaySequentialRepair(state.config), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
  assert.equal(state.ledger.attempts.filter(a => a.costMicros === null).length, 0);
});

test('abort waits for in-flight native verification and prevents a second stage', async () => {
  let entered, release;
  const started = new Promise(resolve => { entered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  const controller = new AbortController();
  const state = setup({verify: async (_, {signal}) => {
    entered(signal);
    await held;
    return {valid: true, compilerPassed: true, passed: true, assertions: 1};
  }});
  let terminal = false;
  const result = runGatewaySequentialRepair({...state.config, signal: controller.signal});
  result.then(() => { terminal = true; }, () => { terminal = true; });
  const verifierSignal = await started;
  controller.abort(Error('stopped'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(verifierSignal.aborted, true);
  assert.equal(terminal, false);
  release();
  await assert.rejects(result, /stopped/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
});


test('an unknown provider charge remains reserved and blocks the sequence', async () => {
  const state = setup({answer: () => { throw Error('connection lost after dispatch'); }});
  await assert.rejects(runGatewaySequentialRepair(state.config), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.checks.length, 0);
  assert.equal(state.ledger.blocked, true);
  assert.equal(state.ledger.attempts.length, 1);
  assert.equal(state.ledger.attempts[0].costMicros, null);
  assert.equal(state.ledger.attempts[0].reservationMicros, 100);
});
