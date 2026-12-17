import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createFileOperationWorkspace, readFileOperationInventory } from '../scripts/fusion-file-workspace.mjs';
import { runGatewayFileRepair } from '../scripts/fusion-gateway-file-repair.mjs';
import { createFileCreationContract } from '../scripts/fusion-file-creations.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const edit = { path: 'src/old.js', startLine: 1, search: 'old', replace: 'fixed' };
const creation = { path: 'src/new.js', content: 'new' };
const response = operations => Response.json({ model: 'upstream', service_tier: 'default',
  choices: [{ message: { role: 'assistant', content: JSON.stringify(operations) }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } });
function setup({ answer, verify } = {}) {
  const requests = [], checked = [];
  const task = { editPaths: ['src/old.js'], createPaths: ['src/new.js'] }, sourceRevision = 'a'.repeat(40);
  const originals = [{ path: 'src/old.js', content: 'old' }], expectedDigests = { 'src/old.js': hash('old') };
  const inventory = [{ path: 'src', kind: 'directory' }, { path: 'src/old.js', kind: 'file', sha256: hash('old') }];
  const creationContract = createFileCreationContract({ sourceRevision, inventory, createPaths: task.createPaths });
  const ledger = new SpendLedger({ trialBudgetMicros: 2000, campaignBudgetMicros: 2000, priorCostMicros: 0 }, async () => {});
  const transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content), call = { body, prompt }; requests.push(call);
    return answer ? answer(call, requests.length) : response({ edits: prompt.editableFiles.length ? [edit] : [], creations: prompt.createPaths.length ? [creation] : [] });
  } });
  const pricing = { costBasis: 'gateway_client_estimate', pins: ['example/cheap', 'example/strong'].map(model => ({ model })), quote: () => 100, estimate: () => 5 };
  const config = { transport, pricing, ledger, trialId: 'file-repair', task, sourceRevision, inventory, creationContract, originals, expectedDigests,
    instruction: 'repair existing behavior and add the helper', workers: [...task.editPaths, ...task.createPaths].map((path, i) => ({ id: `worker-${i}`, path, model: 'example/cheap' })),
    fallbackModel: 'example/strong', expectedTests: 2, verify: async (candidate, context) => {
      checked.push({ candidate: structuredClone(candidate), phase: context.phase });
      return verify ? verify(candidate, context) : { valid: true, assertions: 2,
        passed: candidate.files.some(file => file.path === edit.path && file.content === 'fixed') && candidate.creations[0].content === 'new' };
    } };
  return { config, requests, checked, ledger };
}

test('mixed gateway workers use explicit absence and verify the complete transaction', async () => {
  const state = setup(), result = await runGatewayFileRepair(state.config);
  assert.equal(result.passed, true); assert.equal(result.costMicros, 10); assert.equal(state.ledger.total(), 10);
  assert.equal(state.requests.length, 2); assert.deepEqual(result.candidate.edits, [edit]);
  assert.deepEqual(result.candidate.creations, [creation]);
  assert.deepEqual(state.requests[1].prompt.editableFiles, []);
  assert.deepEqual(state.requests[1].prompt.createPaths, ['src/new.js']);
  assert.equal(state.requests[1].body.response_format.json_schema.schema.properties.edits.maxItems, 0);
  assert.deepEqual(state.requests[0].prompt.createPaths, []);
  assert.equal(state.checked[0].candidate.creationContract.sha256, state.config.creationContract.sha256);
});

test('creation-only tasks require no invented source or source digest', async () => {
  const state = setup({ verify: candidate => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new' }) });
  state.config.task.editPaths = []; state.config.originals = []; state.config.expectedDigests = {}; state.config.workers.shift();
  const result = await runGatewayFileRepair(state.config);
  assert.equal(result.passed, true); assert.equal(state.requests.length, 1);
  assert.deepEqual(result.candidate.files, [creation]);
});

test('an absent creation response triggers a complete joint fallback', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [], creations: number > 2 ? [creation] : [] }) });
  const result = await runGatewayFileRepair(state.config);
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15); assert.equal(state.requests.length, 3);
  assert.deepEqual(state.checked.map(row => row.phase), ['fallback']);
  assert.equal(state.requests[2].body.model, 'example/strong');
});

test('one creation-worker correction preserves the admitted peer edit', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number === 2 ? 'bad' : 'new' }] : [] }),
    verify: (candidate, { phase }) => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new',
      ...(phase === 'initial' ? { workerRepair: { path: creation.path, feedback: 'helper returns the wrong value' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair']);
  assert.deepEqual(result.candidate.edits, [edit]); assert.equal(state.requests[2].body.model, 'example/cheap');
  assert.deepEqual(state.requests[2].prompt.createPaths, [creation.path]);
});

test('malformed creation can receive one admission correction', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length && number !== 2 ? [creation] : [] }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3);
  assert.deepEqual(state.checked.map(row => row.phase), ['worker-repair']);
});

test('one joint fallback correction reuses the original contract and charges every call', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number < 4 ? 'bad' : 'new' }] : [] }),
    verify: (candidate, { phase }) => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new',
      ...(phase === 'fallback' ? { fallbackRepair: { feedback: 'helper must return new' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairFallbackOnFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4); assert.equal(result.costMicros, 20);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'fallback', 'fallback-repair']);
  assert.deepEqual(state.requests[3].prompt, state.requests[2].prompt);
});

test('cross-worker creations are rejected before verification', async () => {
  const state = setup({ answer: () => response({ edits: [], creations: [{ path: 'src/other.js', content: 'no' }] }) });
  const result = await runGatewayFileRepair(state.config);
  assert.equal(result.passed, false); assert.equal(result.candidate, null); assert.equal(state.checked.length, 0);
  assert.equal(result.costMicros, 15);
});

test('stale inventory and contract fail before paid requests', async () => {
  for (const mutate of [config => { config.sourceRevision = 'b'.repeat(40); }, config => { config.originals[0].content = 'stale'; }]) {
    const state = setup(); mutate(state.config);
    await assert.rejects(runGatewayFileRepair(state.config)); assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('incomplete verification and malformed repair hints fail closed', async () => {
  for (const verify of [() => ({ valid: true, assertions: 1, passed: true }),
    () => ({ valid: true, assertions: 2, passed: false, workerRepair: { path: 'other.js', feedback: 'fix it' } })]) {
    const state = setup({ verify });
    await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true }), /verification_incomplete|invalid_gateway_worker_repair/);
    assert.equal(state.ledger.total(), 10);
  }
});

test('verifier mutations do not change accepted files or the creation contract', async () => {
  const state = setup({ verify: candidate => { candidate.creations[0].content = 'mutated'; candidate.creationContract.sha256 = 'mutated'; return { valid: true, assertions: 2, passed: true }; } });
  const result = await runGatewayFileRepair(state.config);
  assert.equal(result.candidate.creations[0].content, 'new');
  assert.equal(result.candidate.creationContract.sha256, state.config.creationContract.sha256);
});

test('worker quota follows task path order even when roster arrival differs', async () => {
  const state = setup();
  state.config.task.createPaths.push('src/third.js');
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory: state.config.inventory, createPaths: state.config.task.createPaths });
  state.config.workers = [state.config.workers[1], { id: 'third', path: 'src/third.js', model: 'example/cheap' }, state.config.workers[0]];
  state.config.transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    state.requests.push({ body, prompt });
    return response({ edits: prompt.editableFiles.length ? [edit] : [], creations: prompt.createPaths.map(path => ({ path, content: 'new' })) });
  } });
  state.config.verify = async () => ({ valid: true, passed: true, assertions: 2 });
  assert.equal((await runGatewayFileRepair(state.config)).passed, true);
  const [second, third, first] = state.requests.map(request => request.body.response_format.json_schema.schema);
  assert.equal(second.properties.edits.maxItems, 0); assert.equal(third.properties.edits.maxItems, 0);
  assert.equal(first.properties.edits.maxItems, 3);
});

test('worker failure repair remains opt-in and cannot loop', async () => {
  const state = setup({ answer: () => response({ edits: [], creations: [] }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true });
  assert.equal(result.passed, false); assert.equal(state.requests.length, 4);
  assert.deepEqual(result.attempts.map(row => row.phase), ['initial', 'initial', 'worker-repair', 'fallback']);
  assert.equal(state.ledger.total(), 20);
});

test('ambiguous provider accounting stops before fallback and retains reservations', async () => {
  const state = setup(); state.config.pricing.estimate = () => null;
  await assert.rejects(runGatewayFileRepair(state.config), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 200); assert.equal(state.ledger.blocked, true);
});

test('reservation exhaustion prevents dispatch', async () => {
  const state = setup(); state.config.pricing.quote = () => 1500;
  await assert.rejects(runGatewayFileRepair(state.config), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

test('an already-aborted run dispatches no model call', async () => {
  const state = setup(), controller = new AbortController(); controller.abort();
  await assert.rejects(runGatewayFileRepair({ ...state.config, signal: controller.signal }), /aborted/);
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

test('refusal stops the task without repair or fallback', async () => {
  const state = setup({ answer: () => Response.json({ model: 'upstream', choices: [{ message: { role: 'assistant', refusal: 'cannot comply' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } }) });
  await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true }), /provider_refused/);
  assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
});

test('worker hint accessors are captured once before validation', async () => {
  let outerReads = 0, pathReads = 0, feedbackReads = 0;
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number === 2 ? 'bad' : 'new' }] : [] }),
    verify: (candidate, { phase }) => phase === 'initial' ? { valid: true, passed: false, assertions: 2,
      get workerRepair() { outerReads++; return { get path() { pathReads++; return creation.path; }, get feedback() { feedbackReads++; return feedbackReads === 1 ? 'fix the result' : 'x'.repeat(13000); } }; } }
      : { valid: true, passed: true, assertions: 2 } });
  assert.equal((await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true })).passed, true);
  assert.deepEqual([outerReads, pathReads, feedbackReads], [1, 1, 1]);
  assert.match(state.requests[2].body.messages.at(-1).content, /fix the result/);
});

test('fallback hint accessors are captured once before validation', async () => {
  let outerReads = 0, feedbackReads = 0;
  const state = setup({ verify: (_, { phase }) => {
    const outcome = { valid: true, passed: phase === 'fallback-repair', assertions: 2 };
    if (phase === 'fallback') Object.defineProperty(outcome, 'fallbackRepair', { enumerable: true, get() { outerReads++; return { get feedback() { feedbackReads++; return feedbackReads === 1 ? 'fix the result' : 'x'.repeat(13000); } }; } });
    return outcome;
  } });
  assert.equal((await runGatewayFileRepair({ ...state.config, repairFallbackOnFailure: true })).passed, true);
  assert.deepEqual([outerReads, feedbackReads], [1, 1]);
  assert.match(state.requests[3].body.messages.at(-1).content, /fix the result/);
});

test('gateway candidates execute after native materialization with the baseline preserved', async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-gateway-files-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceRoot = path.join(root, 'source'), parentDir = path.join(root, 'candidates');
  fs.mkdirSync(sourceRoot); fs.mkdirSync(parentDir); fs.mkdirSync(path.join(sourceRoot, 'src'));
  const original = 'export const broken = true;\n', replacement = 'export { value } from "./new.js";\n';
  fs.writeFileSync(path.join(sourceRoot, 'src/old.js'), original);
  const inventory = readFileOperationInventory(sourceRoot);
  const state = setup({ answer: call => response({
    edits: call.prompt.editableFiles.length ? [{ ...edit, search: original, replace: replacement }] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: 'export const value = 42;\n' }] : [],
  }) });
  state.config.inventory = inventory; state.config.originals[0].content = original;
  state.config.expectedDigests[edit.path] = hash(original);
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory, createPaths: state.config.task.createPaths });
  state.config.verify = async candidate => {
    const workspace = createFileOperationWorkspace({ parentDir, sourceRoot, sourceRevision: state.config.sourceRevision,
      task: state.config.task, inventory, candidate });
    try {
      const moduleUrl = pathToFileURL(path.join(workspace.path, 'src/old.js')).href;
      execFileSync(process.execPath, ['--input-type=module', '--eval', `import assert from 'node:assert/strict'; const m = await import(${JSON.stringify(moduleUrl)}); assert.equal(m.value,42); assert.equal(m.broken,undefined);`]);
      return { valid: true, passed: true, assertions: 2 };
    } finally { assert.equal(workspace.close().complete, true); }
  };
  const result = await runGatewayFileRepair(state.config);
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2);
  assert.deepEqual(readFileOperationInventory(sourceRoot), inventory);
  assert.deepEqual(fs.readdirSync(parentDir), []);
});

test('joint control skips all worker calls and verifies the same complete candidate', async () => {
  const state = setup();
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint' });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 1);
  assert.equal(state.requests[0].body.model, 'example/strong');
  assert.deepEqual(state.requests[0].prompt.createPaths, [creation.path]);
  assert.equal(result.costMicros, 5); assert.equal(state.ledger.total(), 5);
  assert.deepEqual(result.attempts.map(row => row.phase), ['fallback']);
  assert.deepEqual(state.checked.map(row => row.phase), ['fallback']);
});

function resumeFor(config, content = 'new') {
  return { sourceRevision: config.sourceRevision, creationContractSha256: config.creationContract.sha256,
    expectedDigests: structuredClone(config.expectedDigests),
    workers: [{ id: 'worker-0', path: edit.path, operations: { edits: [{ ...edit }], creations: [] } },
      { id: 'worker-1', path: creation.path, operations: { edits: [], creations: [{ ...creation, content }] } }] };
}

test('resumed operations verify once without a new paid draft', async () => {
  const state = setup(), resume = resumeFor(state.config);
  const result = await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume });
  assert.equal(result.passed, true); assert.equal(state.checked.length, 1); assert.equal(state.requests.length, 0);
  assert.equal(result.costMicros, 0); assert.equal(state.ledger.total(), 0);
  assert.equal(result.resumedInitialOperations.sha256, hash(JSON.stringify(resume)));
});

test('resume validation binds revision, digests, contract and exact worker ownership', async () => {
  for (const mutate of [value => { value.sourceRevision = 'b'.repeat(40); }, value => { value.creationContractSha256 = 'b'.repeat(64); },
    value => { value.expectedDigests[edit.path] = 'b'.repeat(64); }, value => { value.workers[0].id = 'foreign'; },
    value => { value.workers[0].path = creation.path; }, value => { value.workers[1].operations.creations = []; },
    value => { value.workers[0].operations = null; }]) {
    const state = setup(), resume = resumeFor(state.config); mutate(resume);
    await assert.rejects(runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume }));
    assert.equal(state.requests.length, 0); assert.equal(state.checked.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('resumed worker order does not change ownership or create fresh requests', async () => {
  const state = setup(), resume = resumeFor(state.config); resume.workers.reverse();
  assert.equal((await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume })).passed, true);
  assert.equal(state.requests.length, 0);
});

test('resumed repairs can correct two files and retain an untouched sibling', async () => {
  const state = setup({ verify: (candidate, { phase }) => ({ valid: true, assertions: 2,
    passed: candidate.files.find(file => file.path === edit.path).content === 'fixed' && candidate.creations[0].content === 'new'
      && candidate.files.find(file => file.path === 'src/peer.js').content === 'keep',
    ...(phase === 'initial' ? { workerRepairs: [{ path: edit.path, feedback: 'fix old behavior' }, { path: creation.path, feedback: 'fix new behavior' }] } : {}) }) });
  state.config.task.editPaths.push('src/peer.js'); state.config.originals.push({ path: 'src/peer.js', content: 'keep' });
  state.config.expectedDigests['src/peer.js'] = hash('keep'); state.config.inventory.push({ path: 'src/peer.js', kind: 'file', sha256: hash('keep') });
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory: state.config.inventory, createPaths: state.config.task.createPaths });
  state.config.workers.splice(1, 0, { id: 'peer', path: 'src/peer.js', model: 'example/cheap' });
  const resume = resumeFor(state.config, 'bad'); resume.workers[0].operations.edits[0].replace = 'bad';
  resume.workers.push({ id: 'peer', path: 'src/peer.js', operations: { edits: [], creations: [] } });
  const result = await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume, repairWorkerOnFailure: true, maxWorkerRepairs: 2 });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2); assert.equal(result.costMicros, 10);
  assert.deepEqual(result.attempts.map(row => row.phase), ['worker-repair', 'worker-repair']);
  assert.ok(state.requests.every(row => row.body.messages[2].role === 'user' && row.body.messages[2].content.includes('saved operation batch')));
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair']);
});

test('failed resume may use one normal joint fallback', async () => {
  const state = setup(), resume = resumeFor(state.config, 'bad');
  const result = await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 1); assert.equal(result.costMicros, 5);
  assert.deepEqual(result.attempts.map(row => row.phase), ['fallback']);
});

test('resume cannot be silently ignored by the joint strategy', async () => {
  const state = setup();
  await assert.rejects(runGatewayFileRepair({ ...state.config, resumeInitialOperations: resumeFor(state.config), strategy: 'joint' }), /invalid_gateway_file_resume/);
  assert.equal(state.requests.length, 0);
});

test('line-range workers derive exact anchors before complete-candidate verification', async () => {
  const state = setup({ answer: call => response({ edits: call.prompt.editableFiles.length ? [{ path: edit.path, startLine: 1, endLine: 1, replace: 'fixed' }] : [], creations: call.prompt.createPaths.length ? [creation] : [] }) });
  const result = await runGatewayFileRepair({ ...state.config, editFormat: 'line-range' });
  assert.equal(result.passed, true); assert.deepEqual(result.candidate.edits, [edit]);
  const schema = state.requests[0].body.response_format.json_schema.schema.properties.edits.items;
  assert.deepEqual(schema.required, ['path', 'startLine', 'endLine', 'replace']); assert.equal(schema.properties.search, undefined);
});

test('line-range conversion preserves a CRLF boundary and creation bytes', async () => {
  const state = setup({ answer: call => response({ edits: call.prompt.editableFiles.length ? [{ path: edit.path, startLine: 1, endLine: 1, replace: 'fixed' }] : [], creations: call.prompt.createPaths.length ? [{ ...creation, content: '🦊\r\n' }] : [] }),
    verify: candidate => ({ valid: true, assertions: 2, passed: candidate.files[0].content === 'fixed\r\nkeep\r\n' && candidate.creations[0].content === '🦊\r\n' }) });
  state.config.originals[0].content = 'old\r\nkeep\r\n'; state.config.expectedDigests[edit.path] = hash(state.config.originals[0].content);
  state.config.inventory.find(row => row.path === edit.path).sha256 = state.config.expectedDigests[edit.path];
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory: state.config.inventory, createPaths: state.config.task.createPaths });
  const result = await runGatewayFileRepair({ ...state.config, editFormat: 'line-range', preserveLineBoundaries: true });
  assert.equal(result.passed, true); assert.equal(result.candidate.edits[0].search, 'old\r\n');
  assert.equal(result.candidate.edits[0].replace, 'fixed\r\n');
});

test('invalid line ranges never reach verification', async () => {
  const state = setup({ answer: call => response({ edits: call.prompt.editableFiles.length ? [{ path: edit.path, startLine: 2, endLine: 2, replace: 'fixed' }] : [], creations: call.prompt.createPaths.length ? [creation] : [] }) });
  const result = await runGatewayFileRepair({ ...state.config, editFormat: 'line-range' });
  assert.equal(result.passed, false); assert.equal(state.checked.length, 0); assert.equal(result.costMicros, 15);
});

test('line-range joint fallback verifies a normalized complete transaction', async () => {
  const state = setup({ answer: (call, count) => response({ edits: call.prompt.editableFiles.length ? [{ path: edit.path, startLine: 1, endLine: 1, replace: 'fixed' }] : [], creations: count > 2 ? [creation] : [] }) });
  const result = await runGatewayFileRepair({ ...state.config, editFormat: 'line-range' });
  assert.equal(result.passed, true); assert.deepEqual(result.candidate.edits, [edit]);
  assert.deepEqual(state.checked.map(row => row.phase), ['fallback']);
});

test('normalized saved anchors can be corrected with line-range responses', async () => {
  const state = setup({ answer: call => response({ edits: call.prompt.editableFiles.length ? [{ path: edit.path, startLine: 1, endLine: 1, replace: 'fixed' }] : [], creations: [] }),
    verify: (candidate, { phase }) => ({ valid: true, assertions: 2, passed: candidate.files[0].content === 'fixed',
      ...(phase === 'initial' ? { workerRepair: { path: edit.path, feedback: 'repair old value' } } : {}) }) });
  const resume = resumeFor(state.config); resume.workers[0].operations.edits[0].replace = 'bad';
  const result = await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume, editFormat: 'line-range', repairWorkerOnFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 1);
  assert.match(state.requests[0].body.messages[2].content, /normalized anchors for context only/);
  assert.deepEqual(result.candidate.edits, [edit]);
});

test('line-range-only options fail before any model calls when inconsistent', async () => {
  for (const options of [{ editFormat: 'unknown' }, { preserveLineBoundaries: true }, { editFormat: 'line-range', preserveLineBoundaries: 1 }]) {
    const state = setup(); await assert.rejects(runGatewayFileRepair({ ...state.config, ...options }), /invalid_gateway_file_repair/);
    assert.equal(state.requests.length, 0);
  }
});

test('two compiler-guided rounds preserve the peer and use the latest response', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number === 2 ? 'bad' : number === 3 ? 'still-bad' : 'new' }] : [] }),
    verify: candidate => candidate.creations[0].content === 'new'
      ? { valid: true, passed: true, assertions: 2 }
      : { valid: true, passed: false, assertions: 0, kind: 'compile-failed', workerRepair: { path: creation.path, feedback: 'fix the syntax' } } });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 2 });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 20);
  assert.deepEqual(result.candidate.edits, [edit]); assert.equal(state.requests.length, 4);
  assert.deepEqual(result.attempts.slice(2).map(row => row.id), ['fusion-worker-repair-1', 'fusion-worker-repair-1-2']);
  assert.equal(state.requests[3].body.messages[2].role, 'assistant');
  assert.equal(JSON.parse(state.requests[3].body.messages[2].content).creations[0].content, 'still-bad');
});

test('repeated native compiler failures repair only the helper and preserve the source', async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-gateway-rounds-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceRoot = path.join(root, 'source'), parentDir = path.join(root, 'candidates');
  fs.mkdirSync(sourceRoot); fs.mkdirSync(parentDir); fs.mkdirSync(path.join(sourceRoot, 'src'));
  const original = 'export const broken = true;\n', replacement = 'export { value } from "./new.js";\n';
  fs.writeFileSync(path.join(sourceRoot, edit.path), original);
  const inventory = readFileOperationInventory(sourceRoot);
  const state = setup({ answer: (call, number) => response({
    edits: call.prompt.editableFiles.length ? [{ ...edit, search: original, replace: replacement }] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number === 2 ? 'export const = ;' : number === 3 ? 'export const value = ;' : 'export const value = 42;\n' }] : [],
  }) });
  state.config.inventory = inventory; state.config.originals[0].content = original;
  state.config.expectedDigests[edit.path] = hash(original);
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory, createPaths: state.config.task.createPaths });
  state.config.verify = async candidate => {
    const workspace = createFileOperationWorkspace({ parentDir, sourceRoot, sourceRevision: state.config.sourceRevision, task: state.config.task, inventory, candidate });
    try {
      try { execFileSync(process.execPath, ['--check', path.join(workspace.path, creation.path)], { stdio: 'pipe' }); }
      catch (error) {
        assert.match(error.stderr.toString(), /SyntaxError/);
        return { valid: true, passed: false, assertions: 0, kind: 'compile-failed', workerRepair: { path: creation.path, feedback: 'helper must compile' } };
      }
      const moduleUrl = pathToFileURL(path.join(workspace.path, edit.path)).href;
      execFileSync(process.execPath, ['--input-type=module', '--eval', `import assert from 'node:assert/strict'; const m = await import(${JSON.stringify(moduleUrl)}); assert.equal(m.value,42); assert.equal(m.broken,undefined);`]);
      return { valid: true, passed: true, assertions: 2 };
    } finally { assert.equal(workspace.close().complete, true); }
  };
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 2 });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(result.verifications.map(row => row.assertions), [0, 0, 2]);
  assert.deepEqual(readFileOperationInventory(sourceRoot), inventory); assert.deepEqual(fs.readdirSync(parentDir), []);
});

test('alternating resumed repairs keep per-worker saved and real response context', async () => {
  let checks = 0;
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [{ ...edit, replace: number === 1 ? 'intermediate-a' : 'fixed' }] : [],
    creations: call.prompt.createPaths.length ? [creation] : [] }),
    verify: candidate => {
      checks++;
      return { valid: true, passed: checks === 4, assertions: 2,
        ...(checks < 4 ? { workerRepair: { path: checks === 2 ? creation.path : edit.path, feedback: 'fix this file' } } : {}) };
    } });
  const resume = resumeFor(state.config, 'bad-b'); resume.workers[0].operations.edits[0].replace = 'bad-a';
  const result = await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15); assert.equal(state.requests.length, 3);
  assert.deepEqual(result.candidate.edits, [edit]); assert.deepEqual(result.candidate.creations, [creation]);
  assert.ok(state.requests.slice(0, 2).every(row => row.body.messages[2].role === 'user' && row.body.messages[2].content.includes('saved operation batch')));
  assert.equal(state.requests[2].body.messages[2].role, 'assistant');
  assert.equal(JSON.parse(state.requests[2].body.messages[2].content).edits[0].replace, 'intermediate-a');
  assert.deepEqual(result.attempts.map(row => row.id), ['fusion-worker-repair-0', 'fusion-worker-repair-1-2', 'fusion-worker-repair-0-3']);
});

test('missing fresh hints stop worker rounds before the normal fallback', async () => {
  const state = setup({ verify: (_, { phase }) => ({ valid: true, passed: false, assertions: 2,
    ...(phase === 'initial' ? { workerRepair: { path: creation.path, feedback: 'fix it' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 });
  assert.equal(result.passed, false);
  assert.deepEqual(result.attempts.map(row => row.phase), ['initial', 'initial', 'worker-repair', 'fallback']);
});

test('a rejected correction cannot reuse a previous round hint', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length && number !== 3 ? [creation] : [] }),
    verify: (_, { phase }) => ({ valid: true, passed: phase === 'fallback', assertions: 2,
      ...(phase === 'initial' ? { workerRepair: { path: creation.path, feedback: 'fix it' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'fallback']);
});

test('the worker round cap still permits only one joint fallback', async () => {
  const state = setup({ verify: (_, { phase }) => ({ valid: true, passed: false, assertions: 2,
    ...(phase !== 'fallback' ? { workerRepair: { path: creation.path, feedback: 'try again' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 });
  assert.equal(result.passed, false); assert.equal(result.costMicros, 30); assert.equal(state.requests.length, 6);
  assert.deepEqual(result.attempts.slice(2).map(row => row.id), ['fusion-worker-repair-1', 'fusion-worker-repair-1-2', 'fusion-worker-repair-1-3', 'fusion-fallback']);
});

test('later repair groups reserve budget before sending', async () => {
  const state = setup({ verify: () => ({ valid: true, passed: false, assertions: 2, workerRepair: { path: creation.path, feedback: 'try again' } }) });
  state.config.ledger = new SpendLedger({ trialBudgetMicros: 350, campaignBudgetMicros: 350, priorCostMicros: 0 }, async () => {});
  state.config.pricing.estimate = () => 100;
  await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 }), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 3); assert.equal(state.config.ledger.total(), 300);
});

test('later repair refusal stops without another round or fallback', async () => {
  const state = setup({ answer: (call, number) => number === 4
    ? Response.json({ model: 'upstream', choices: [{ message: { role: 'assistant', refusal: 'cannot comply' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } })
    : response({ edits: call.prompt.editableFiles.length ? [edit] : [], creations: call.prompt.createPaths.length ? [creation] : [] }),
    verify: () => ({ valid: true, passed: false, assertions: 2, workerRepair: { path: creation.path, feedback: 'try again' } }) });
  await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 }), /provider_refused/);
  assert.equal(state.requests.length, 4); assert.equal(state.ledger.total(), 20);
});

test('unknown later repair usage retains its reservation and stops', async () => {
  let estimates = 0;
  const state = setup({ verify: () => ({ valid: true, passed: false, assertions: 2, workerRepair: { path: creation.path, feedback: 'try again' } }) });
  state.config.pricing.estimate = () => ++estimates === 4 ? null : 5;
  await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 }), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 4); assert.equal(state.ledger.blocked, true); assert.equal(state.ledger.total(), 115);
});

test('abort after a correction prevents the next round', async () => {
  const controller = new AbortController();
  const state = setup({ verify: (_, { phase }) => {
    if (phase === 'worker-repair') controller.abort();
    return { valid: true, passed: false, assertions: 2, workerRepair: { path: creation.path, feedback: 'try again' } };
  } });
  await assert.rejects(runGatewayFileRepair({ ...state.config, signal: controller.signal, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 }), /aborted/);
  assert.equal(state.requests.length, 3); assert.equal(state.ledger.total(), 15);
});

test('invalid later hints and round limits fail before another call', async () => {
  const state = setup({ verify: (_, { phase }) => ({ valid: true, passed: false, assertions: 2,
    workerRepair: { path: phase === 'initial' ? creation.path : 'foreign.js', feedback: 'try again' } }) });
  await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairRounds: 3 }), /invalid_gateway_worker_repair/);
  assert.equal(state.requests.length, 3);
  for (const maxWorkerRepairRounds of [0, 4, 1.5, null]) {
    const invalid = setup();
    await assert.rejects(runGatewayFileRepair({ ...invalid.config, maxWorkerRepairRounds }), /invalid_gateway_file_repair/);
    assert.equal(invalid.requests.length, 0); assert.equal(invalid.ledger.total(), 0);
  }
});

test('joint schemas reserve required creation slots in the shared operation budget', async () => {
  for (const editFormat of ['anchored', 'line-range']) {
    for (const count of [1, 2, 7]) {
      const state = setup({ answer: call => response({
        edits: call.prompt.editableFiles.length ? [editFormat === 'line-range' ? { path: edit.path, startLine: 1, endLine: 1, replace: 'fixed' } : edit] : [],
        creations: call.body.model === 'example/strong' ? call.prompt.createPaths.map(path => ({ path, content: 'new' })) : [],
      }) });
      state.config.task.createPaths = Array.from({ length: count }, (_, index) => index ? `src/new-${index}.js` : creation.path);
      state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory: state.config.inventory, createPaths: state.config.task.createPaths });
      state.config.workers = [...state.config.task.editPaths, ...state.config.task.createPaths].map((path, index) => ({ id: 'worker-' + index, path, model: 'example/cheap' }));
      const result = await runGatewayFileRepair({ ...state.config, editFormat });
      assert.equal(result.passed, true);
      const request = state.requests.at(-1), properties = request.body.response_format.json_schema.schema.properties;
      assert.equal(request.body.model, 'example/strong');
      assert.equal(properties.edits.maxItems, 8 - count);
      assert.equal(properties.creations.minItems, count); assert.equal(properties.creations.maxItems, count);
      assert.equal(properties.edits.maxItems + properties.creations.maxItems, 8);
      assert.match(request.body.messages[0].content, /at most 8 operations across edits and creations combined/);
      for (const row of state.requests.slice(0, -1).filter(row => row.prompt.createPaths.length)) {
        assert.equal(row.body.response_format.json_schema.schema.properties.edits.maxItems, 0);
        assert.equal(row.body.response_format.json_schema.schema.properties.creations.maxItems, 1);
      }
    }
  }
});

function peerContext(request) {
  for (const message of request.body.messages) {
    try { const value = JSON.parse(message.content); if (value.repairPeerSnapshot) return value.repairPeerSnapshot; }
    catch {}
  }
  return undefined;
}

test('repair context includes current peer edits without expanding edit authority', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number === 2 ? 'bad' : 'new' }] : [] }),
    verify: candidate => ({ valid: true, passed: candidate.creations[0].content === 'new', assertions: 2,
      ...(candidate.creations[0].content !== 'new' ? { workerRepair: { path: creation.path, feedback: 'match the peer interface' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, repairPeerContext: true });
  assert.equal(result.passed, true);
  const context = peerContext(state.requests[2]);
  assert.deepEqual(context.readOnlyFiles, [{ path: edit.path, content: 'fixed' }]);
  assert.equal(context.sha256, hash(JSON.stringify(context.manifest)));
  assert.deepEqual(result.repairPeerSnapshots, [{ round: 1, sha256: context.sha256, manifest: context.manifest }]);
  assert.deepEqual(context.manifest.files, state.checked[0].candidate.files.map(file => ({ path: file.path, sha256: hash(file.content) })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  assert.equal(state.requests[2].body.response_format.json_schema.schema.properties.edits.maxItems, 0);
  assert.equal(state.config.originals[0].content, 'old');
  assert.equal(JSON.stringify(result.repairPeerSnapshots).includes('fixed'), false);
});

test('repair context exposes an admitted new peer file', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [{ ...edit, replace: number === 1 ? 'bad' : 'fixed' }] : [],
    creations: call.prompt.createPaths.length ? [creation] : [] }),
    verify: candidate => ({ valid: true, passed: candidate.files[0].content === 'fixed', assertions: 2,
      ...(candidate.files[0].content !== 'fixed' ? { workerRepair: { path: edit.path, feedback: 'use the new helper' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, repairPeerContext: true });
  assert.equal(result.passed, true);
  assert.deepEqual(peerContext(state.requests[2]).readOnlyFiles, [creation]);
  assert.deepEqual(state.requests[2].prompt.createPaths, []);
});

test('parallel repairs share one snapshot before either result changes peers', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [{ ...edit, replace: number <= 2 ? 'bad-edit' : 'fixed' }] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number <= 2 ? 'bad-create' : 'new' }] : [] }),
    verify: (candidate, { phase }) => ({ valid: true, passed: phase === 'worker-repair', assertions: 2,
      ...(phase === 'initial' ? { workerRepairs: [{ path: edit.path, feedback: 'fix it' }, { path: creation.path, feedback: 'fix it' }] } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairs: 2, repairPeerContext: true });
  const first = peerContext(state.requests[2]), second = peerContext(state.requests[3]);
  assert.equal(result.passed, true); assert.equal(first.sha256, second.sha256);
  assert.deepEqual(first.readOnlyFiles, [{ ...creation, content: 'bad-create' }]);
  assert.deepEqual(second.readOnlyFiles, [{ path: edit.path, content: 'bad-edit' }]);
  assert.equal(result.repairPeerSnapshots.length, 1);
});

test('later peer snapshots reflect completed earlier repair rounds', async () => {
  let checks = 0;
  const state = setup({ verify: () => ({ valid: true, passed: ++checks === 3, assertions: 2,
    ...(checks < 3 ? { workerRepair: { path: checks === 1 ? edit.path : creation.path, feedback: 'fix it' } } : {}) }) });
  const resume = resumeFor(state.config, 'bad-create'); resume.workers[0].operations.edits[0].replace = 'bad-edit';
  const result = await runGatewayFileRepair({ ...state.config, resumeInitialOperations: resume, repairWorkerOnFailure: true, maxWorkerRepairRounds: 2, repairPeerContext: true });
  assert.equal(result.passed, true);
  assert.deepEqual(peerContext(state.requests[0]).readOnlyFiles, [{ ...creation, content: 'bad-create' }]);
  assert.deepEqual(peerContext(state.requests[1]).readOnlyFiles, [{ path: edit.path, content: 'fixed' }]);
  assert.notEqual(result.repairPeerSnapshots[0].sha256, result.repairPeerSnapshots[1].sha256);
});

test('rejected peer batches are unavailable rather than fabricated source', async () => {
  const state = setup({ answer: (call, number) => number <= 2 ? response({ edits: [], creations: [] })
    : response({ edits: call.prompt.editableFiles.length ? [edit] : [], creations: call.prompt.createPaths.length ? [creation] : [] }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, maxWorkerRepairs: 2, repairPeerContext: true });
  assert.equal(result.passed, true);
  assert.deepEqual(result.repairPeerSnapshots[0].manifest.unavailablePaths, [creation.path]);
  assert.deepEqual(peerContext(state.requests[2]).readOnlyFiles, [{ path: edit.path, content: 'old' }]);
});

test('peer context respects the transport byte cap before repair dispatch', async () => {
  const state = setup({ verify: () => ({ valid: true, passed: false, assertions: 2, workerRepair: { path: creation.path, feedback: 'fix it' } }) });
  state.config.transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', maxRequestBytes: 8192, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content); state.requests.push({ body, prompt });
    return response({ edits: prompt.editableFiles.length ? [{ ...edit, replace: 'x'.repeat(9000) }] : [], creations: prompt.createPaths.length ? [{ ...creation, content: 'bad' }] : [] });
  } });
  await assert.rejects(runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true, repairPeerContext: true }), /gateway_group_preflight_failed/);
  assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
});

test('peer context stays opt-in and rejects invalid configuration before calls', async () => {
  const state = setup({ verify: (_, { phase }) => ({ valid: true, passed: phase === 'worker-repair', assertions: 2,
    ...(phase === 'initial' ? { workerRepair: { path: creation.path, feedback: 'fix it' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, repairWorkerOnFailure: true });
  assert.equal(result.passed, true); assert.equal(result.repairPeerSnapshots, undefined);
  assert.ok(state.requests.every(request => peerContext(request) === undefined));
  const invalid = setup();
  await assert.rejects(runGatewayFileRepair({ ...invalid.config, repairPeerContext: 'yes' }), /invalid_gateway_file_repair/);
  assert.equal(invalid.requests.length, 0);
});

function jointCheckpoint(config, operations = { edits: [edit], creations: [creation] }) {
  return { sourceRevision: config.sourceRevision, creationContractSha256: config.creationContract.sha256,
    expectedDigests: structuredClone(config.expectedDigests), operations: structuredClone(operations) };
}

function checkpointContext(request) {
  return request.body.messages.map(message => {
    try { return JSON.parse(message.content).jointCheckpoint; } catch { return undefined; }
  }).find(Boolean);
}

test('joint checkpoint materializes admitted files while preserving original edit coordinates', async () => {
  for (const editFormat of ['anchored', 'line-range']) {
    const state = setup({ answer: () => response({ edits: editFormat === 'anchored' ? [edit]
      : [{ path: edit.path, startLine: 1, endLine: 1, replace: 'fixed' }], creations: [creation] }) });
    const saved = jointCheckpoint(state.config, { edits: [{ ...edit, replace: 'draft' }], creations: [{ ...creation, content: 'draft helper' }] });
    const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', editFormat, jointCheckpoint: saved });
    assert.equal(result.passed, true); assert.equal(state.requests.length, 1);
    const context = checkpointContext(state.requests[0]);
    assert.deepEqual(context.files, [{ ...creation, content: 'draft helper' }, { path: edit.path, content: 'draft' }]);
    assert.equal(context.sha256, hash(JSON.stringify(context.manifest)));
    assert.deepEqual(result.jointCheckpoint, { sha256: context.sha256, manifest: context.manifest });
    assert.equal(JSON.stringify(result.jointCheckpoint).includes('draft'), false);
    assert.equal(state.requests[0].prompt.editableFiles[0].content, '1|old');
    assert.equal(state.checked[0].candidate.files.find(file => file.path === edit.path).content, 'fixed');
    saved.operations.edits[0].replace = 'mutated';
    assert.equal(context.files.find(file => file.path === edit.path).content, 'draft');
  }
});

test('passing checkpoint bytes cannot substitute for a new admitted and verified answer', async () => {
  const state = setup({ answer: () => response({ edits: [], creations: [] }) });
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', jointCheckpoint: jointCheckpoint(state.config) });
  assert.equal(result.passed, false); assert.equal(result.candidate, null);
  assert.equal(state.checked.length, 0); assert.equal(state.requests.length, 1);
  assert.equal(result.costMicros, 5);
});

test('joint correction retains the same checkpoint and original coordinates', async () => {
  const state = setup({ answer: (_, number) => response({ edits: [edit], creations: [{ ...creation, content: number === 1 ? 'wrong' : 'new' }] }),
    verify: candidate => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new',
      ...(candidate.creations[0].content !== 'new' ? { fallbackRepair: { feedback: 'repair the helper' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true,
    jointCheckpoint: jointCheckpoint(state.config) });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 10);
  assert.equal(state.requests.length, 2);
  assert.deepEqual(checkpointContext(state.requests[0]), checkpointContext(state.requests[1]));
  assert.equal(state.requests[1].prompt.editableFiles[0].content, '1|old');
});

test('joint checkpoint rejects mismatched identity and inadmissible operations before calls', async () => {
  const mutations = [
    value => { value.sourceRevision = 'b'.repeat(40); },
    value => { value.creationContractSha256 = 'b'.repeat(64); },
    value => { value.expectedDigests[edit.path] = 'b'.repeat(64); },
    value => { value.extra = true; },
    value => { value.operations.extra = true; },
    value => { value.operations.creations = []; },
    value => { value.operations.creations.push(creation); },
    value => { value.operations.creations[0].path = 'src/foreign.js'; },
    value => { value.operations.edits[0].path = 'src/foreign.js'; },
    value => { value.operations.edits[0].search = 'foreign'; },
    value => { value.operations.edits = Array.from({ length: 8 }, () => ({ ...edit })); },
    value => { value.operations.creations[0].content = 'x'.repeat(16001); },
  ];
  for (const mutate of mutations) {
    const state = setup(), saved = jointCheckpoint(state.config); mutate(saved);
    await assert.rejects(runGatewayFileRepair({ ...state.config, strategy: 'joint', jointCheckpoint: saved }));
    assert.equal(state.requests.length, 0); assert.equal(state.checked.length, 0); assert.equal(state.ledger.total(), 0);
  }
  for (const saved of [null, [], 'checkpoint']) {
    const state = setup();
    await assert.rejects(runGatewayFileRepair({ ...state.config, strategy: 'joint', jointCheckpoint: saved }), /invalid_gateway_joint_checkpoint/);
    assert.equal(state.requests.length, 0);
  }
  const scoped = setup();
  await assert.rejects(runGatewayFileRepair({ ...scoped.config, jointCheckpoint: jointCheckpoint(scoped.config) }), /invalid_gateway_joint_checkpoint/);
  assert.equal(scoped.requests.length, 0);
});

test('checkpoint bytes count toward request limits before any joint dispatch', async () => {
  const state = setup(), saved = jointCheckpoint(state.config, { edits: [{ ...edit, replace: 'x'.repeat(9000) }], creations: [creation] });
  let sent = 0;
  state.config.transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fixture', maxRequestBytes: 8192,
    fetcher: () => { sent++; throw Error('unexpected dispatch'); } });
  await assert.rejects(runGatewayFileRepair({ ...state.config, strategy: 'joint', jointCheckpoint: saved }), /gateway_request_limit/);
  assert.equal(sent, 0); assert.equal(state.ledger.total(), 0);
});

test('joint checkpoints accept empty edits and full creation-only checkpoints', async () => {
  const state = setup({ verify: candidate => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new' }) });
  state.config.task.editPaths = []; state.config.originals = []; state.config.expectedDigests = {}; state.config.workers.shift();
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint',
    jointCheckpoint: jointCheckpoint(state.config, { edits: [], creations: [creation] }) });
  assert.equal(result.passed, true);
  assert.deepEqual(checkpointContext(state.requests[0]).files, [creation]);
});

test('joint checkpoint context and metadata remain absent unless requested', async () => {
  const state = setup();
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint' });
  assert.equal(result.passed, true); assert.equal(result.jointCheckpoint, undefined);
  assert.equal(checkpointContext(state.requests[0]), undefined);
});

test('joint checkpoints use the shared quota rather than each worker quota', async () => {
  const operations = { edits: 'abcde'.split('').map((line, index) => ({ path: edit.path, startLine: index + 1,
    search: line + '\n', replace: line.toUpperCase() + '\n' })), creations: [creation] };
  const state = setup({ answer: () => response(operations), verify: () => ({ valid: true, assertions: 2, passed: true }) });
  state.config.originals[0].content = 'a\nb\nc\nd\ne\nf\n';
  state.config.expectedDigests[edit.path] = hash(state.config.originals[0].content);
  state.config.inventory[1].sha256 = state.config.expectedDigests[edit.path];
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory: state.config.inventory, createPaths: state.config.task.createPaths });
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', jointCheckpoint: jointCheckpoint(state.config, operations) });
  assert.equal(result.passed, true);
  assert.equal(checkpointContext(state.requests[0]).files.find(file => file.path === edit.path).content, 'A\nB\nC\nD\nE\nf\n');
});

test('checkpoint edits cannot expand to an unassigned file in the inventory', async () => {
  const state = setup();
  state.config.inventory.push({ path: 'src/foreign.js', kind: 'file', sha256: hash('old') });
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory: state.config.inventory, createPaths: state.config.task.createPaths });
  const saved = jointCheckpoint(state.config, { edits: [{ ...edit, path: 'src/foreign.js' }], creations: [creation] });
  await assert.rejects(runGatewayFileRepair({ ...state.config, strategy: 'joint', jointCheckpoint: saved }));
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

function cappedCheckpointSetup(maxRequestBytes, firstContent = 'bad') {
  const state = setup({ verify: candidate => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new',
    ...(candidate.creations[0].content !== 'new' ? { fallbackRepair: { feedback: 'repair the helper' } } : {}) }) });
  state.config.transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fixture', maxRequestBytes,
    fetcher: async (_, options) => {
      const body = JSON.parse(options.body); state.requests.push({ body, prompt: JSON.parse(body.messages[1].content) });
      return response({ edits: [edit], creations: [{ ...creation, content: state.requests.length === 1 ? firstContent : 'new' }] });
    } });
  return state;
}

test('oversized checkpoint corrections compact metadata before dropping file text', async () => {
  const baseline = cappedCheckpointSetup(65536);
  await runGatewayFileRepair({ ...baseline.config, strategy: 'joint', repairFallbackOnFailure: true, jointCheckpoint: jointCheckpoint(baseline.config) });
  const limit = Buffer.byteLength(JSON.stringify(baseline.requests[1].body)) - 1;
  const state = cappedCheckpointSetup(limit);
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true, jointCheckpoint: jointCheckpoint(state.config) });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2); assert.equal(result.costMicros, 10);
  assert.equal(result.jointCheckpoint.correctionContext, 'compact');
  assert.deepEqual(checkpointContext(state.requests[1]).files, checkpointContext(state.requests[0]).files);
  assert.equal(checkpointContext(state.requests[1]).manifest, undefined);
  assert.equal(checkpointContext(state.requests[1]).sha256, result.jointCheckpoint.sha256);
});

test('checkpoint correction can retain only its manifest while preserving the latest answer', async () => {
  const state = cappedCheckpointSetup(11000, 'bad'.repeat(2000));
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true,
    jointCheckpoint: jointCheckpoint(state.config, { edits: [edit], creations: [{ ...creation, content: 'checkpoint'.repeat(700) }] }) });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2);
  assert.equal(result.jointCheckpoint.correctionContext, 'manifest');
  const context = checkpointContext(state.requests[1]);
  assert.equal(context.files, undefined); assert.equal(context.filesOmitted, true);
  assert.deepEqual(context.manifest, result.jointCheckpoint.manifest);
  assert(state.requests[1].body.messages.some(message => message.role === 'assistant' && message.content.includes('bad'.repeat(2000))));
  assert.equal(state.requests[1].prompt.editableFiles[0].content, '1|old');
});

test('checkpoint compaction cannot bypass a remaining request limit or swallow other preparation failures', async () => {
  const state = cappedCheckpointSetup(8192, 'bad'.repeat(4000));
  await assert.rejects(runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true,
    jointCheckpoint: jointCheckpoint(state.config) }), /gateway_group_preflight_failed/);
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 5); assert.equal(state.ledger.blocked, false);
  const unrelated = cappedCheckpointSetup(65536), base = unrelated.config.transport;
  unrelated.config.transport = { ...base, prepare: body => {
    if (body.messages.some(message => message.role === 'assistant')) throw Error('transport-sentinel');
    return base.prepare(body);
  } };
  await assert.rejects(runGatewayFileRepair({ ...unrelated.config, strategy: 'joint', repairFallbackOnFailure: true,
    jointCheckpoint: jointCheckpoint(unrelated.config) }), /transport-sentinel/);
  assert.equal(unrelated.requests.length, 1); assert.equal(unrelated.ledger.total(), 5);
});

test('candidate-coordinate joint repairs preserve earlier edits and rebase their new edits', async () => {
  for (const editFormat of ['anchored', 'line-range']) {
    const state = setup({ answer: (_, number) => response({ edits: number === 1
      ? [editFormat === 'anchored' ? { ...edit, replace: 'prefix\nbroken' } : { path: edit.path, startLine: 1, endLine: 1, replace: 'prefix\nbroken' }]
      : [editFormat === 'anchored' ? { path: edit.path, startLine: 2, search: 'broken', replace: 'fixed' }
        : { path: edit.path, startLine: 2, endLine: 2, replace: 'fixed' }],
      creations: [{ ...creation, content: number === 1 ? 'draft helper' : 'new' }] }),
    verify: candidate => ({ valid: true, assertions: 2, passed: candidate.files[0].content === 'prefix\nfixed',
      ...(candidate.files[0].content !== 'prefix\nfixed' ? { fallbackRepair: { feedback: 'fix the current broken line' } } : {}) }) });
    const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', editFormat, repairFallbackOnFailure: true,
      fallbackRepairSource: 'candidate', jointCheckpoint: jointCheckpoint(state.config) });
    assert.equal(result.passed, true); assert.equal(state.requests.length, 2);
    assert.deepEqual(result.candidate.edits, [{ ...edit, replace: 'prefix\nfixed' }]);
    assert.equal(result.candidate.creations[0].content, 'new');
    assert.equal(state.requests[1].prompt.editableFiles[0].content, '1|prefix\n2|broken');
    assert.match(state.requests[1].body.messages[0].content, /current candidate/);
    assert.doesNotMatch(state.requests[1].body.messages[0].content, /frozen original/);
    assert.equal(state.requests[1].body.messages.some(message => message.role === 'assistant'), false);
    const current = state.requests[1].body.messages.map(message => { try { return JSON.parse(message.content); } catch { return {}; } })
      .find(message => message.currentCreations);
    assert.deepEqual(current.currentCreations, [{ ...creation, content: 'draft helper' }]);
    assert.deepEqual(current.currentSourceDigests, { [edit.path]: hash('prefix\nbroken') });
    assert.equal(checkpointContext(state.requests[1]), undefined);
    assert.equal(result.jointCheckpoint.correctionContext, 'candidate');
    assert.equal(result.admissions.at(-1).repairSource, 'candidate');
    assert.deepEqual(result.admissions.at(-1).sourceDigests, current.currentSourceDigests);
  }
});

test('candidate-coordinate repair keeps earlier existing-file edits when only the creation changes', async () => {
  const state = setup({ answer: (_, number) => response({ edits: number === 1 ? [edit] : [],
    creations: [{ ...creation, content: number === 1 ? 'bad' : 'new' }] }),
  verify: candidate => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new',
    ...(candidate.creations[0].content !== 'new' ? { fallbackRepair: { feedback: 'fix only the helper' } } : {}) }) });
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true, fallbackRepairSource: 'candidate' });
  assert.equal(result.passed, true); assert.deepEqual(result.candidate.edits, [edit]);
  assert.equal(result.candidate.files.find(file => file.path === edit.path).content, 'fixed');
});

test('candidate-coordinate repairs reject an anchor that only matches the frozen original', async () => {
  const state = setup({ answer: (_, number) => response({ edits: number === 1 ? [{ ...edit, replace: 'changed' }] : [edit], creations: [creation] }),
    verify: () => ({ valid: true, assertions: 2, passed: false, fallbackRepair: { feedback: 'repair the current candidate' } }) });
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true, fallbackRepairSource: 'candidate' });
  assert.equal(result.passed, false); assert.equal(state.checked.length, 1); assert.equal(state.requests.length, 2);
  assert.equal(result.admissions.at(-1).status, 'rejected'); assert.equal(result.costMicros, 10);
});

test('candidate-coordinate repair also supports creation-only tasks', async () => {
  const state = setup({ answer: (_, number) => response({ edits: [], creations: [{ ...creation, content: number === 1 ? 'bad' : 'new' }] }),
    verify: candidate => ({ valid: true, assertions: 2, passed: candidate.creations[0].content === 'new',
      ...(candidate.creations[0].content !== 'new' ? { fallbackRepair: { feedback: 'repair the creation' } } : {}) }) });
  state.config.task.editPaths = []; state.config.originals = []; state.config.expectedDigests = {}; state.config.workers.shift();
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true, fallbackRepairSource: 'candidate' });
  assert.equal(result.passed, true); assert.deepEqual(result.candidate.edits, []); assert.deepEqual(result.candidate.creations, [creation]);
});

test('invalid fallback coordinate modes fail before dispatch', async () => {
  const state = setup();
  await assert.rejects(runGatewayFileRepair({ ...state.config, fallbackRepairSource: 'latest' }), /invalid_gateway_file_repair/);
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

test('candidate-coordinate requests still stop at the transport byte limit', async () => {
  const state = setup({ verify: () => ({ valid: true, assertions: 2, passed: false, fallbackRepair: { feedback: 'repair the candidate' } }) });
  let sent = 0;
  state.config.transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fixture', maxRequestBytes: 8192,
    fetcher: async () => { sent++; return response({ edits: [{ ...edit, replace: 'x'.repeat(9000) }], creations: [creation] }); } });
  await assert.rejects(runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true,
    fallbackRepairSource: 'candidate' }), /gateway_group_preflight_failed/);
  assert.equal(sent, 1); assert.equal(state.ledger.total(), 5); assert.equal(state.ledger.blocked, false);
});

test('rebased candidate repairs cannot exceed the original operation payload limits', async () => {
  const state = setup({ answer: (_, number) => response({ edits: number === 1
    ? [{ path: edit.path, startLine: 1, search: 'a\n', replace: 'x'.repeat(15999) + '\n' }]
    : [{ path: edit.path, startLine: 2, search: 'b\n', replace: 'c\n' }], creations: [creation] }),
  verify: () => ({ valid: true, assertions: 2, passed: false, fallbackRepair: { feedback: 'repair the final line' } }) });
  state.config.originals[0].content = 'a\nb\n';
  state.config.expectedDigests[edit.path] = hash('a\nb\n'); state.config.inventory[1].sha256 = hash('a\nb\n');
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision,
    inventory: state.config.inventory, createPaths: state.config.task.createPaths });
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', repairFallbackOnFailure: true,
    fallbackRepairSource: 'candidate' });
  assert.equal(result.passed, false); assert.equal(state.checked.length, 1);
  assert.equal(result.admissions.at(-1).status, 'rejected'); assert.equal(result.costMicros, 10);
});

test('native current-candidate correction repairs a shifted line and preserves its import', async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-current-candidate-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceRoot = path.join(root, 'source'), parentDir = path.join(root, 'candidates');
  fs.mkdirSync(sourceRoot); fs.mkdirSync(parentDir); fs.mkdirSync(path.join(sourceRoot, 'src'));
  const original = 'export const broken = true;\n';
  fs.writeFileSync(path.join(sourceRoot, edit.path), original);
  const inventory = readFileOperationInventory(sourceRoot);
  const state = setup({ answer: (_, number) => response({ edits: [{ path: edit.path,
    startLine: number === 1 ? 1 : 2, endLine: number === 1 ? 1 : 2,
    replace: number === 1 ? 'import { value } from "./new.js";\nexport const result = value + ;\n' : 'export const result = value + 1;\n' }],
    creations: [{ ...creation, content: 'export const value = 41;\n' }] }) });
  state.config.inventory = inventory; state.config.originals[0].content = original;
  state.config.expectedDigests[edit.path] = hash(original);
  state.config.creationContract = createFileCreationContract({ sourceRevision: state.config.sourceRevision, inventory, createPaths: state.config.task.createPaths });
  state.config.verify = async candidate => {
    const workspace = createFileOperationWorkspace({ parentDir, sourceRoot, sourceRevision: state.config.sourceRevision, task: state.config.task, inventory, candidate });
    try {
      try { execFileSync(process.execPath, ['--check', path.join(workspace.path, edit.path)], { stdio: 'pipe' }); }
      catch (error) {
        assert.match(error.stderr.toString(), /SyntaxError/);
        return { valid: true, passed: false, assertions: 0, kind: 'compile-failed', fallbackRepair: { feedback: 'repair the syntax error on current line 2' } };
      }
      const moduleUrl = pathToFileURL(path.join(workspace.path, edit.path)).href;
      execFileSync(process.execPath, ['--input-type=module', '--eval', `import assert from 'node:assert/strict'; const m = await import(${JSON.stringify(moduleUrl)}); assert.equal(m.result,42); assert.equal(m.broken,undefined);`]);
      return { valid: true, passed: true, assertions: 2 };
    } finally { assert.equal(workspace.close().complete, true); }
  };
  const result = await runGatewayFileRepair({ ...state.config, strategy: 'joint', editFormat: 'line-range',
    repairFallbackOnFailure: true, fallbackRepairSource: 'candidate' });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2);
  assert.deepEqual(result.verifications.map(row => row.assertions), [0, 2]);
  assert.deepEqual(readFileOperationInventory(sourceRoot), inventory); assert.deepEqual(fs.readdirSync(parentDir), []);
});

test('required compiler evidence rejects runtime-only file verification without fallback', async () => {
  const state = setup();
  await assert.rejects(runGatewayFileRepair({ ...state.config, requireCompilerVerification: true }), /gateway_verification_incomplete/);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
});

test('required compiler evidence survives file verification and compiler rejection', async () => {
  const state = setup({ verify: (_candidate, { phase }) => phase === 'initial'
    ? { valid: true, passed: false, assertions: 0, kind: 'compile-failed' }
    : { valid: true, passed: true, assertions: 2, compilerPassed: true } });
  const result = await runGatewayFileRepair({ ...state.config, requireCompilerVerification: true });
  assert.equal(result.passed, true);
  assert.equal(result.verifications[0].compilerPassed, false);
  assert.equal(result.verifications[1].compilerPassed, true);
  assert.equal(state.requests.length, 3);
});

test('required compiler verification preserves a targeted creation repair', async () => {
  const state = setup({ answer: (call, number) => response({ edits: call.prompt.editableFiles.length ? [edit] : [],
    creations: call.prompt.createPaths.length ? [{ ...creation, content: number === 2 ? 'bad' : 'new' }] : [] }),
    verify: candidate => candidate.creations[0].content === 'new'
      ? { valid: true, passed: true, compilerPassed: true, assertions: 2 }
      : { valid: true, passed: false, kind: 'compile-failed', assertions: 0, workerRepair: { path: creation.path, feedback: 'fix the syntax' } } });
  const result = await runGatewayFileRepair({ ...state.config, requireCompilerVerification: true, repairWorkerOnFailure: true });
  assert.equal(result.passed, true);
  assert.equal(state.requests.length, 3);
  assert.equal(result.costMicros, 15);
});
