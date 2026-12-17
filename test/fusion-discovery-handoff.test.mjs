import assert from 'node:assert/strict';
import test from 'node:test';
import {SourceDiscovery} from '../scripts/fusion-source-discovery.mjs';
import {createDiscoveryRepairPlan} from '../scripts/fusion-discovery-handoff.mjs';
import {runGatewaySourceDiscovery} from '../scripts/fusion-gateway-discovery.mjs';
import {runGatewayScopedRepair} from '../scripts/fusion-gateway-scoped-repair.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';

function fixture() {
  const sourceRevision = 'a'.repeat(40);
  const files = [{path: 'src/main.go', content: 'broken\n'}, {path: 'src/main_test.go', content: 'original test\n'}];
  const readOnlyPaths = ['src/main_test.go'];
  const action = {action: 'select', editPaths: ['src/main.go'], readOnlyPaths};
  const selection = new SourceDiscovery({files, sourceRevision, readOnlyPaths}).execute(action);
  return {files, readOnlyPaths, sourceRevision, selection, workerModel: 'example/small', action};
}

test('binds full originals, read-only context and worker windows to the selected snapshot', () => {
  const state = fixture();
  state.files[1].evaluatorMetadata = 'private-gold';
  const plan = createDiscoveryRepairPlan(state);
  assert.deepEqual(plan.task.editPaths, ['src/main.go']);
  assert.deepEqual(plan.contextFiles, [{path: 'src/main_test.go', content: 'original test\n'}]);
  assert.doesNotMatch(JSON.stringify(plan), /evaluatorMetadata|private-gold/);
  assert.deepEqual(plan.workers[0].sourceWindows, [{startLine: 1, endLine: 1}]);
  assert.deepEqual(plan.workers[0].readOnlyPaths, ['src/main_test.go']);
  assert.equal(plan.expectedDigests['src/main.go'], state.selection.sourceHashes['src/main.go']);
  assert.equal(plan.binding.sourcePolicySha256, state.selection.sourcePolicySha256);
  state.files[0].content = 'changed'; state.readOnlyPaths.length = 0;
  assert.equal(plan.originals[0].content, 'broken\n');
  assert.ok(Object.isFrozen(plan.workers[0].sourceWindows));
});

test('rejects stale revision, changed content and removed read-only policy', () => {
  for (const mutate of [state => { state.sourceRevision = 'b'.repeat(40); },
    state => { state.files[0].content = 'changed'; }, state => { state.readOnlyPaths = []; }]) {
    const state = fixture(); mutate(state);
    assert.throws(() => createDiscoveryRepairPlan(state), /discovery_handoff_mismatch/);
  }
});

test('rejects forged hashes, windows, policy claims and unknown selection fields', () => {
  for (const mutate of [state => { state.selection.sourceHashes['src/main.go'] = 'b'.repeat(64); },
    state => { state.selection.sourceWindows[0].endLine = 10; },
    state => { state.selection.editPaths = ['src/main_test.go']; state.selection.readOnlyPaths = ['src/main.go']; },
    state => { state.selection.extra = true; }]) {
    const state = fixture(); state.selection = structuredClone(state.selection); mutate(state);
    assert.throws(() => createDiscoveryRepairPlan(state));
  }
});

test('bounds complete fallback and read-only sources even when discovery windows are small', () => {
  const state = fixture(); state.files[1].content = 'x'.repeat(2000) + '\nsmall\n';
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute({...state.action, selectors: ['src/main.go', 'src/main_test.go:2-2']});
  assert.throws(() => createDiscoveryRepairPlan({...state, maxSourceBytes: 1024}), /discovery_handoff_source_limit/);
});

test('preserves full-file windows longer than the ranged selector limit', () => {
  const state = fixture(); state.files[0].content = 'line\n'.repeat(450);
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute(state.action);
  assert.equal(createDiscoveryRepairPlan(state).workers[0].sourceWindows[0].endLine, 450);
});

test('runs issue discovery through a verified handoff to the existing repair and accounting path', async () => {
  const state = fixture(), requests = [];
  const ledger = new SpendLedger({trialBudgetMicros: 1000, campaignBudgetMicros: 1000, priorCostMicros: 0}, async () => {});
  const pricing = {costBasis: 'gateway_client_estimate', pins: [{model: 'example/small'}, {model: 'example/strong'}],
    quote: () => 50, estimate: () => 5};
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'test-key', fetcher: async (_url, options) => {
    const body = JSON.parse(options.body); requests.push(body);
    const content = requests.length === 1 ? state.action : {edits: [{path: 'src/main.go', startLine: 1, search: 'broken\n', replace: 'fixed\n'}]};
    return Response.json({model: 'example/small', choices: [{message: {role: 'assistant', content: JSON.stringify(content)}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }});
  const discovered = await runGatewaySourceDiscovery({transport, pricing, ledger, trialId: 'discovery', model: 'example/small',
    modelInput: {instanceId: 'example__repo-1', repository: 'example/repo', baseCommit: state.sourceRevision,
      issues: [{number: 1, title: 'Fix result', body: 'Return the corrected value.'}]}, files: state.files, readOnlyPaths: state.readOnlyPaths});
  const plan = createDiscoveryRepairPlan({...state, selection: discovered.selection});
  const result = await runGatewayScopedRepair({...plan, transport, pricing, ledger, trialId: 'repair',
    instruction: 'Return the corrected value.', fallbackModel: 'example/strong', expectedTests: 1,
    verify: async files => ({valid: true, assertions: 1, passed: files[0].content === 'fixed\n'})});
  assert.equal(result.passed, true); assert.equal(requests.length, 2); assert.equal(ledger.total(), 10);
  const prompt = JSON.parse(requests[1].messages[1].content);
  assert.deepEqual(prompt.editableFiles.map(file => file.path), ['src/main.go']);
  assert.deepEqual(prompt.readOnlyFiles, [{path: 'src/main_test.go', content: 'original test\n'}]);
});


test('rejects editable files beyond the downstream per-file limit even with small windows', () => {
  const state = fixture(); state.files[0].content = 'small\n' + 'x'.repeat(300 * 1024);
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute({...state.action, selectors: ['src/main.go:1-1', 'src/main_test.go']});
  assert.throws(() => createDiscoveryRepairPlan({...state, maxSourceBytes: 512 * 1024}), /invalid_edit_path_or_size/);
});

test('opt-in read-only windows omit unrelated bytes while retaining original coordinates and source hashes', () => {
  const state = fixture();
  state.files[1].content = 'unrelated\nfirst\nomitted\nlast\n';
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute({...state.action,
    selectors: ['src/main.go', 'src/main_test.go:4-4', 'src/main_test.go:2-2']});
  const plan = createDiscoveryRepairPlan({...state, readOnlyContext: 'selected-windows'});
  assert.equal(plan.contextFiles[0].content,
    '// Original source lines 2-2 (read-only excerpt)\n2|first\n\n// Original source lines 4-4 (read-only excerpt)\n4|last\n');
  assert.deepEqual(plan.originals, [state.files[0]]);
  assert.equal(plan.expectedDigests['src/main.go'], state.selection.sourceHashes['src/main.go']);
  assert.equal(plan.binding.sourceManifestSha256, state.selection.sourceManifestSha256);
  assert.equal(plan.binding.readOnlyContext, 'selected-windows');
  assert.match(plan.binding.contextSha256, /^[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(plan.contextFiles[0]));
});

test('projected limits include labels and keep fallback originals complete', () => {
  const state = fixture(); state.files[1].content = 'x'.repeat(2000) + '\nsmall\n';
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute({...state.action, selectors: ['src/main.go', 'src/main_test.go:2-2']});
  assert.doesNotThrow(() => createDiscoveryRepairPlan({...state, readOnlyContext: 'selected-windows', maxSourceBytes: 1024}));
  assert.throws(() => createDiscoveryRepairPlan({...state, readOnlyContext: 'unknown'}), /invalid_discovery_handoff/);
  state.files[0].content = 'x'.repeat(2000) + '\nsmall\n';
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute({...state.action, selectors: ['src/main.go:2-2', 'src/main_test.go:2-2']});
  assert.throws(() => createDiscoveryRepairPlan({...state, readOnlyContext: 'selected-windows', maxSourceBytes: 1024}), /discovery_handoff_source_limit/);
});

test('source budget includes rendered line-label overhead', () => {
  const state = fixture(); state.files[1].content = 'x\n'.repeat(200);
  state.selection = new SourceDiscovery({files: state.files, sourceRevision: state.sourceRevision,
    readOnlyPaths: state.readOnlyPaths}).execute(state.action);
  assert.doesNotThrow(() => createDiscoveryRepairPlan({...state, maxSourceBytes: 1024}));
  assert.throws(() => createDiscoveryRepairPlan({...state, readOnlyContext: 'selected-windows', maxSourceBytes: 1024}), /discovery_handoff_source_limit/);
});
