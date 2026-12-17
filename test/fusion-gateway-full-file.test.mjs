import assert from 'node:assert/strict';
import test from 'node:test';
import {hash} from '../scripts/fusion-workloads.mjs';
import {runGatewayScopedRepair} from '../scripts/fusion-gateway-scoped-repair.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';

function setup(answer = request => ({files: request.editableFiles.map(file => ({path: file.path, content: 'fixed\n'}))})) {
  const requests = [], checks = [];
  const originals = ['a.js', 'b.js'].map(path => ({path, content: 'broken\n'}));
  const ledger = new SpendLedger({trialBudgetMicros: 1000, campaignBudgetMicros: 1000, priorCostMicros: 0}, async () => {});
  const config = {originals, ledger, task: {editPaths: originals.map(file => file.path)},
    expectedDigests: Object.fromEntries(originals.map(file => [file.path, hash(file.content)])),
    editFormat: 'full-file', instruction: 'Fix both files', trialId: 'full-file', expectedTests: 2,
    workers: originals.map((file, index) => ({id: `worker-${index}`, path: file.path, model: 'example/cheap'})),
    fallbackModel: 'example/strong',
    pricing: {costBasis: 'gateway_client_estimate', pins: ['example/cheap', 'example/strong'].map(model => ({model})),
      quote: () => 100, estimate: () => 5},
    transport: createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: async (_, options) => {
      const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
      requests.push({body, prompt});
      return Response.json({model: 'upstream', service_tier: 'default',
        choices: [{message: {role: 'assistant', content: JSON.stringify(answer(prompt, requests.length))}, finish_reason: 'stop'}],
        usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
    }}),
    verify: async (files, context) => {
      checks.push({files, phase: context.phase});
      return {valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed\n')};
    }};
  return {config, requests, checks, ledger};
}

test('full-file workers see literal source and compose owned files before verification', async () => {
  const state = setup();
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 10);
  assert.equal(state.requests.length, 2);
  assert.equal(state.checks.length, 1);
  for (const {body, prompt} of state.requests) {
    assert.deepEqual(prompt.editableFiles, [{path: prompt.editableFiles[0].path, content: 'broken\n', sha256: hash('broken\n')}]);
    assert.equal(body.response_format.json_schema.schema.properties.files.minItems, 1);
    assert.equal(body.response_format.json_schema.schema.properties.files.items.properties.content.maxLength, 16000);
  }
});

for (const [name, answer] of [
  ['missing file', () => ({files: []})],
  ['duplicate file', p => ({files: [p.editableFiles[0], p.editableFiles[0]]})],
  ['another worker file', p => ({files: [{path: p.editableFiles[0].path === 'a.js' ? 'b.js' : 'a.js', content: 'fixed\n'}]})],
  ['unknown top-level key', p => ({files: p.editableFiles, notes: 'extra'})],
  ['unknown file key', p => ({files: [{path: p.editableFiles[0].path, content: 'fixed\n', notes: 'extra'}]})],
  ['oversized file', p => ({files: [{path: p.editableFiles[0].path, content: 'x'.repeat(16001)}]})],
  ['anchored response', () => ({edits: []})],
]) test(`full-file admission rejects ${name} without running verification`, async () => {
  const state = setup(answer);
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true});
  assert.equal(result.passed, false);
  assert.equal(result.costMicros, 10);
  assert.equal(state.checks.length, 0);
});

for (const content of ['', 'broken\n', '1|literal\r\n\t keep\n']) {
  test(`full-file preserves exact returned bytes ${JSON.stringify(content)}`, async () => {
    const state = setup(p => ({files: p.editableFiles.map(file => ({path: file.path, content}))}));
    state.config.verify = async files => {
      assert.ok(files.every(file => file.content === content));
      return {valid: true, passed: true, assertions: 2};
    };
    const result = await runGatewayScopedRepair(state.config);
    assert.equal(result.passed, true);
  });
}

test('full-file fallback requires all files and tolerates response order', async () => {
  const state = setup((p, call) => ({files: call <= 2 ? [] : p.editableFiles.toReversed().map(file => ({path: file.path, content: 'fixed\n'}))}));
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 15);
  assert.equal(state.requests[2].body.model, 'example/strong');
  assert.equal(state.requests[2].body.response_format.json_schema.schema.properties.files.minItems, 2);
  assert.deepEqual(state.checks.map(row => row.phase), ['fallback']);
});

for (const change of [
  config => {config.workers[0].sourceWindows = [{startLine: 1, endLine: 1}];},
  config => {config.originals[0].content = ''; config.expectedDigests['a.js'] = hash('');},
  config => {config.originals[0].content = 'x'.repeat(16001); config.expectedDigests['a.js'] = hash(config.originals[0].content);},
  config => {config.expectedDigests['a.js'] = hash('changed');},
  config => {config.completeLineIndentation = true;},
  config => {config.completePartialLineIndentation = true;},
  config => {config.recoverSearchLabels = true;},
  config => {config.relocateUniqueSearch = true;},
  config => {config.preserveLineBoundaries = true;},
]) test('full-file invalid scope and line options fail before dispatch', async () => {
  const state = setup(); change(state.config);
  await assert.rejects(runGatewayScopedRepair(state.config));
  assert.equal(state.requests.length, 0);
  assert.equal(state.ledger.attempts.length, 0);
});

test('full-file repair replaces a failed candidate without replaying successful peers', async () => {
  const state = setup((p, call) => ({files: p.editableFiles.map(file => ({path: file.path, content: call === 1 ? 'bad\n' : 'fixed\n'}))}));
  state.config.verify = async (files, context) => ({valid: true, assertions: 2,
    passed: context.phase !== 'initial', ...(context.phase === 'initial' ? {workerRepair: {path: 'a.js', feedback: 'Fix a.js'}} : {})});
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnTestFailure: true, workerRepairSource: 'candidate'});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 15);
  assert.equal(state.requests.length, 3);
  assert.equal(state.requests[2].prompt.editableFiles[0].content, 'bad\n');
});

test('full-file candidate repair can replace an empty failed draft', async () => {
  const state = setup((p, call) => ({files: p.editableFiles.map(file => ({path: file.path, content: call === 1 ? '' : 'fixed\n'}))}));
  state.config.verify = async (files, context) => ({valid: true, assertions: 2,
    passed: files.every(file => file.content === 'fixed\n'),
    ...(context.phase === 'initial' ? {workerRepair: {path: 'a.js', feedback: 'Restore the required implementation'}} : {})});
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnTestFailure: true, workerRepairSource: 'candidate'});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 15);
  assert.equal(state.requests.length, 3);
  assert.equal(state.requests[2].prompt.editableFiles[0].content, '');
});
