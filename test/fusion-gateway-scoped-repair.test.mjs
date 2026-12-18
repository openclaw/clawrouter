import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { preflightGatewayScopedRepair, runGatewayScopedRepair, verificationOutcome } from '../scripts/fusion-gateway-scoped-repair.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const edit = (path, replace = 'fixed') => ({ path, startLine: 1, search: 'broken', replace });
const response = (content, changes = {}) => Response.json({ model: 'upstream', service_tier: 'default',
  choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 }, ...changes });

function setup({ answer, verify } = {}) {
  const requests = [], checked = [];
  const task = { editPaths: ['first.js', 'second.js'] };
  const originals = task.editPaths.map(path => ({ path, content: 'broken' }));
  const ledger = new SpendLedger({ trialBudgetMicros: 1000, campaignBudgetMicros: 1000, priorCostMicros: 0 }, async () => {});
  const transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    const request = { body, prompt }; requests.push(request);
    return answer ? answer(request, requests.length) : response(JSON.stringify({ edits: prompt.editableFiles.map(file => edit(file.path)) }));
  } });
  const pricing = { costBasis: 'gateway_client_estimate', pins: ['example/cheap', 'example/strong'].map(model => ({ model })),
    quote: () => 100, estimate: () => 5 };
  const config = { transport, pricing, ledger, trialId: 'repair', task, originals,
    expectedDigests: Object.fromEntries(originals.map(file => [file.path, hash(file.content)])),
    instruction: 'repair both functions', workers: task.editPaths.map((path, i) => ({ id: 'worker-' + i, path, model: 'example/cheap' })),
    fallbackModel: 'example/strong', expectedTests: 2,
    verify: async (files, context) => {
      checked.push({ files: structuredClone(files), phase: context.phase });
      return verify ? verify(files, context) : { valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed') };
    } };
  return { config, requests, checked, ledger };
}

test('scoped preflight quotes per-file completion caps and the full fallback', async () => {
  const {config, requests, ledger} = setup();
  config.maxCompletionTokens = 32;
  config.workers[0].maxCompletionTokens = 12;
  config.pricing.quote = handle => handle.maxCompletionTokens;
  const plan = await preflightGatewayScopedRepair(config);
  assert.deepEqual(plan.requests.map(row => row.reservationMicros), [12, 32, 32]);
  await assert.rejects(preflightGatewayScopedRepair({...config, initialStrategy: 'joint'}), /invalid_gateway_joint_config/);
  for (const cap of [0, null, 1.5, '12', 33]) {
    config.workers[0].maxCompletionTokens = cap;
    await assert.rejects(runGatewayScopedRepair(config), /invalid_gateway_worker_token_limit/);
  }
  assert.equal(requests.length, 0);
  assert.equal(ledger.attempts.length, 0);
});

test('startup failure retains the initial candidate and its actual zero assertion count', async () => {
  const state = setup({verify: () => ({kind: 'runtime-failed', valid: true, passed: false, compilerPassed: true, assertions: 0})});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true, requireCompilerVerification: true});
  assert.equal(result.passed, false);
  assert.equal(result.costMicros, 10);
  assert.equal(state.requests.length, 2);
  assert.deepEqual(result.failedCandidate.files, state.config.originals.map(file => ({...file, content: 'fixed'})));
  assert.deepEqual(result.failedCandidate.verification, {phase: 'initial', kind: 'runtime-failed', valid: true,
    passed: false, compilerPassed: true, assertions: 0});
});

test('startup failure can reach fallback without pretending compilation failed', async () => {
  const state = setup({verify: (_files, {phase}) => phase === 'initial'
    ? {kind: 'runtime-failed', valid: true, passed: false, compilerPassed: true, assertions: 0}
    : {valid: true, passed: true, compilerPassed: true, assertions: 2}});
  const result = await runGatewayScopedRepair({...state.config, requireCompilerVerification: true});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 15);
  assert.equal(state.requests.length, 3);
  assert.equal(result.verifications[0].compilerPassed, true);
  assert.equal(result.verifications[0].assertions, 0);
  assert.equal(result.verifications[1].assertions, 2);
});

test('compile-only worker repair does not repair a runtime failure', async () => {
  const state = setup({verify: (_files, {phase}) => phase === 'initial'
    ? {kind: 'runtime-failed', valid: true, passed: false, compilerPassed: true, assertions: 0}
    : {valid: true, passed: true, compilerPassed: true, assertions: 2}});
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true);
  assert.deepEqual(result.verifications.map(v => v.phase), ['initial', 'fallback']);
  assert.deepEqual(state.requests[2].prompt.editableFiles.map(file => file.path), state.config.task.editPaths);
});

test('runtime feedback uses test-repair permission and preserves the peer edit', async () => {
  const state = setup({answer: (request, call) => response(JSON.stringify({edits: request.prompt.editableFiles.map(file =>
    edit(file.path, call === 1 ? 'duplicate flag' : 'fixed'))})),
    verify: (files, {phase}) => phase === 'initial'
      ? {kind: 'runtime-failed', valid: true, passed: false, compilerPassed: true, assertions: 0,
        workerRepair: {path: 'first.js', feedback: 'duplicate flag during startup'}}
      : {valid: true, passed: files.every(file => file.content === 'fixed'), assertions: 2, compilerPassed: true}});
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnTestFailure: true, requireCompilerVerification: true});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 15);
  assert.deepEqual(state.requests[2].prompt.editableFiles.map(file => file.path), ['first.js']);
  assert.match(state.requests[2].body.messages.at(-1).content, /runtime feedback/);
  assert.deepEqual(result.verifications.map(v => v.phase), ['initial', 'worker-repair']);
});

test('startup receipts require conclusive compiler evidence and cannot hide incomplete checks', async () => {
  for (const fields of [{valid: false}, {passed: true}, {compilerPassed: false}, {compilerPassed: undefined},
    {assertions: 1}, {skipped: 1}, {cancelled: 1}, {todo: 1}, {kind: 'unknown'}]) {
    const state = setup({verify: () => ({kind: 'runtime-failed', valid: true, passed: false, compilerPassed: true, assertions: 0, ...fields})});
    await assert.rejects(runGatewayScopedRepair({...state.config, repairWorkerOnTestFailure: true}), /gateway_verification_incomplete/);
    assert.equal(state.requests.length, 2);
    assert.equal(state.ledger.total(), 10);
  }
});

test('joint initial draft edits the full task with one accounted request', async () => {
  const state = setup();
  state.config.contextFiles = [{path: 'context.txt', content: 'read only'}];
  const result = await runGatewayScopedRepair({...state.config, initialStrategy: 'joint', initialOnly: true});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 5);
  assert.equal(result.attempts.length, 1);
  assert.equal(result.attempts[0].phase, 'initial');
  assert.equal(result.attempts[0].id, 'fusion-joint');
  assert.equal(state.requests[0].body.model, 'example/cheap');
  assert.deepEqual(state.requests[0].prompt.editableFiles.map(file => file.path), state.config.task.editPaths);
  assert.deepEqual(state.requests[0].prompt.readOnlyFiles, state.config.contextFiles);
  assert.deepEqual(state.checked.map(check => check.phase), ['initial']);
});

test('joint draft failure reaches the pinned fallback with both calls accounted', async () => {
  const state = setup({answer: (request, call) => response(JSON.stringify({edits:
    call === 1 ? [] : request.prompt.editableFiles.map(file => edit(file.path))}))});
  const result = await runGatewayScopedRepair({...state.config, initialStrategy: 'joint'});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 10);
  assert.deepEqual(state.requests.map(request => request.body.model), ['example/cheap', 'example/strong']);
  assert.deepEqual(state.checked.map(check => check.phase), ['initial', 'fallback']);
});

test('joint draft preserves full-file and line-range admission', async () => {
  for (const editFormat of ['full-file', 'line-range']) {
    const state = setup({answer: request => response(JSON.stringify(editFormat === 'full-file'
      ? {files: request.prompt.editableFiles.map(file => ({path: file.path, content: 'fixed'}))}
      : {edits: request.prompt.editableFiles.map(file => ({path: file.path, startLine: 1, endLine: 1, replace: 'fixed'}))}))});
    const result = await runGatewayScopedRepair({...state.config, initialStrategy: 'joint', initialOnly: true, editFormat});
    assert.equal(result.passed, true);
    assert.equal(state.requests.length, 1);
  }
});

test('joint draft rejects incompatible worker settings before reserving or dispatching', async () => {
  const mutations = [
    config => {config.workers[1].model = 'example/strong';},
    config => {config.workers[1].reasoningEffort = 'low';},
    config => {config.workers[0].readOnlyPaths = [];},
    config => {config.workers[0].sourceWindows = [];},
    config => {config.repairWorkerOnCompileFailure = true;},
    config => {config.repairWorkerOnTestFailure = true;},
    config => {config.repairWorkerOnAdmissionFailure = true;},
    config => {config.workerRepairModel = 'example/strong';},
    config => {config.workerRepairReasoningEffort = null;},
    config => {config.workerRepairSource = 'candidate';},
    config => {config.resumeInitialCandidate = {};},
  ];
  for (const mutate of mutations) {
    const state = setup();
    mutate(state.config);
    await assert.rejects(runGatewayScopedRepair({...state.config, initialStrategy: 'joint'}), /invalid_gateway_joint_config/);
    assert.equal(state.requests.length, 0);
    assert.equal(state.checked.length, 0);
  }
});

test('joint draft keeps a shared null effort and rejects invalid strategy', async () => {
  const state = setup();
  state.config.workers.forEach(worker => {worker.reasoningEffort = null;});
  await runGatewayScopedRepair({...state.config, initialStrategy: 'joint'});
  assert.equal(Object.hasOwn(state.requests[0].body, 'reasoning_effort'), false);
  const invalid = setup();
  await assert.rejects(runGatewayScopedRepair({...invalid.config, initialStrategy: true}), /invalid_gateway_repair/);
  assert.equal(invalid.requests.length, 0);
});

test('joint draft still requires complete verification and admitted edits', async () => {
  const incomplete = setup({verify: () => ({valid: true, passed: true, assertions: 1})});
  await assert.rejects(runGatewayScopedRepair({...incomplete.config, initialStrategy: 'joint'}), /gateway_verification_incomplete/);
  const invalid = setup({answer: () => response(JSON.stringify({edits: [edit('outside.js')]}))});
  const result = await runGatewayScopedRepair({...invalid.config, initialStrategy: 'joint', initialOnly: true});
  assert.equal(result.passed, false);
  assert.equal(result.costMicros, 5);
  assert.equal(invalid.checked.length, 0);
});

test('joint draft unknown usage retains its reservation and blocks fallback', async () => {
  const state = setup({answer: () => response('bad', {usage: null})});
  await assert.rejects(runGatewayScopedRepair({...state.config, initialStrategy: 'joint'}), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.checked.length, 0);
  assert.equal(state.ledger.total(), 100);
  assert.equal(state.ledger.blocked, true);
});

test('joint draft reserves its cost before dispatch', async () => {
  const state = setup();
  const ledger = new SpendLedger({trialBudgetMicros: 99, campaignBudgetMicros: 99, priorCostMicros: 0}, async () => {});
  await assert.rejects(runGatewayScopedRepair({...state.config, ledger, initialStrategy: 'joint'}), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 0);
  assert.equal(ledger.total(), 0);
});

test('cancelled joint draft retains its reservation without fallback', async () => {
  const state = setup(), controller = new AbortController();
  let ready;
  const started = new Promise(resolve => {ready = resolve;});
  state.config.transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: () => {
    ready(); return new Promise(() => {});
  }});
  const running = runGatewayScopedRepair({...state.config, initialStrategy: 'joint', signal: controller.signal});
  await started;
  controller.abort();
  await assert.rejects(running);
  assert.equal(state.ledger.total(), 100);
  assert.equal(state.ledger.blocked, true);
});

function workerRepairSetup({ hint = { path: 'first.js', feedback: 'first.js: unexpected closing brace' }, repair, failureKind = 'compile' } = {}) {
  return setup({ answer: (request, call) => {
    if (call === 1) return response(JSON.stringify({ edits: [edit('first.js', 'bad-first')] }));
    if (call === 2) return response(JSON.stringify({ edits: [edit('second.js', 'peer-fixed')] }));
    if (call === 3 && repair) return repair(request);
    return response(JSON.stringify({ edits: request.prompt.editableFiles.map(file => edit(file.path, file.path === 'first.js' ? 'fixed' : 'peer-fixed')) }));
  }, verify: (files, { phase }) => phase === 'initial'
    ? { ...(failureKind === 'compile' ? { kind: 'compile-failed' } : {}), valid: true, passed: false,
      assertions: failureKind === 'compile' ? 0 : 2, ...(hint === undefined ? {} : { workerRepair: hint }) }
    : { valid: true, assertions: 2, passed: files[0].content === 'fixed' && files[1].content === 'peer-fixed' } });
}

function fallbackRepairSetup({ failureKind = 'compile', repaired = true, hint = { feedback: 'first.js: duplicate declaration; preserve the second file' } } = {}) {
  return setup({ answer: (request, call) => response(JSON.stringify({ edits: call <= 2 ? []
    : request.prompt.editableFiles.map(file => edit(file.path, call === 3 || !repaired ? 'still-broken' : 'fixed')) })),
  verify: (files, { phase }) => phase === 'fallback'
    ? { valid: true, passed: false, assertions: failureKind === 'compile' ? 0 : 2,
      ...(failureKind === 'compile' ? { kind: 'compile-failed' } : {}), ...(hint === undefined ? {} : { fallbackRepair: hint }) }
    : { valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed'),
      ...(phase === 'fallback-repair' ? { fallbackRepair: { feedback: 'do not start a second correction' } } : {}) } });
}

test('completed workers can pass whole-task verification after a peer truncates', async () => {
  const options = {
    answer: request => request.prompt.editableFiles[0].path === 'first.js'
      ? response('', {choices: [{finish_reason: 'length', message: {role: 'assistant', content: ''}}]})
      : response(JSON.stringify({edits: [edit('second.js')]})),
    verify: files => ({valid: true, assertions: 2,
      passed: files[0].content === 'kept' && files[1].content === 'fixed'}),
  };
  const disabled = setup(options), enabled = setup(options);
  for (const state of [disabled, enabled]) {
    state.config.originals[0].content = 'kept';
    state.config.expectedDigests['first.js'] = hash('kept');
  }
  assert.equal((await runGatewayScopedRepair({...disabled.config, initialOnly: true})).passed, false);
  assert.equal(disabled.checked.length, 0);
  const result = await runGatewayScopedRepair({...enabled.config, initialOnly: true,
    verifyCompletedWorkersOnTruncation: true});
  assert.equal(result.passed, true);
  assert.deepEqual(result.files.map(file => file.content), ['kept', 'fixed']);
  assert.equal(result.costMicros, 10);
  assert.equal(result.attempts.length, 2);
  assert.deepEqual(enabled.requests.map(request => request.body), disabled.requests.map(request => request.body));
  assert.deepEqual(result.verifications[0].omittedWorkerIds, ['worker-0']);
  assert.equal(result.admissions[0].reason, 'response_truncated');
});

test('completed worker verification preserves a failed whole-task verdict', async () => {
  const state = setup({answer: request => request.prompt.editableFiles[0].path === 'first.js'
    ? response('', {choices: [{finish_reason: 'length', message: {role: 'assistant', content: ''}}]})
    : response(JSON.stringify({edits: [edit('second.js')]}))});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true,
    verifyCompletedWorkersOnTruncation: true});
  assert.equal(result.passed, false);
  assert.equal(result.files, null);
  assert.deepEqual(state.checked[0].files.map(file => file.content), ['broken', 'fixed']);
  assert.deepEqual(result.failedCandidate.verification.omittedWorkerIds, ['worker-0']);
  assert.equal(result.costMicros, 10);
  assert.equal(state.requests.length, 2);
});

test('completed full-file workers retain untouched source after peer truncation', async () => {
  const state = setup({answer: request => request.prompt.editableFiles[0].path === 'first.js'
    ? response('', {choices: [{finish_reason: 'length', message: {role: 'assistant', content: ''}}]})
    : response(JSON.stringify({files: [{path: 'second.js', content: 'fixed'}]})),
  verify: files => ({valid: true, assertions: 2,
    passed: files[0].content === 'kept' && files[1].content === 'fixed'})});
  state.config.originals[0].content = 'kept';
  state.config.expectedDigests['first.js'] = hash('kept');
  const result = await runGatewayScopedRepair({...state.config, editFormat: 'full-file', initialOnly: true,
    verifyCompletedWorkersOnTruncation: true});
  assert.equal(result.passed, true);
  assert.deepEqual(result.files.map(file => file.content), ['kept', 'fixed']);
  assert.equal(state.requests.length, 2);
});

test('completed worker verification excludes other incomplete responses and invalid edits', async () => {
  for (const [rejected, error] of [[response('{}'), null],
    [response('', {choices: [{finish_reason: 'content_filter', message: {role: 'assistant', content: ''}}]}), /provider_refused/],
    [response('', {choices: [{finish_reason: 'context_length', message: {role: 'assistant', content: ''}}]}), null]]) {
    const state = setup({answer: request => request.prompt.editableFiles[0].path === 'first.js'
      ? rejected : response(JSON.stringify({edits: [edit('second.js')]}))});
    const run = runGatewayScopedRepair({...state.config, initialOnly: true, verifyCompletedWorkersOnTruncation: true});
    if (error) await assert.rejects(run, error);
    else await run;
    assert.equal(state.checked.length, 0);
    assert.equal(state.requests.length, 2);
  }
});

test('completed worker verification requires at least one changed admitted edit', async () => {
  for (const complete of [null, [], [edit('second.js', 'broken')]]) {
    const state = setup({answer: request => request.prompt.editableFiles[0].path === 'first.js' || complete === null
      ? response('', {choices: [{finish_reason: 'length', message: {role: 'assistant', content: ''}}]})
      : response(JSON.stringify({edits: complete}))});
    const result = await runGatewayScopedRepair({...state.config, initialOnly: true,
      verifyCompletedWorkersOnTruncation: true});
    assert.equal(result.passed, false);
    assert.equal(state.checked.length, 0);
  }
});

test('invalid completed worker verification options stop before dispatch', async () => {
  const state = setup();
  await assert.rejects(runGatewayScopedRepair({...state.config, verifyCompletedWorkersOnTruncation: 'yes'}),
    /invalid_gateway_repair/);
  assert.equal(state.requests.length, 0);
});

test('completed worker recovery cannot bypass unknown charges', async () => {
  const state = setup({answer: request => request.prompt.editableFiles[0].path === 'first.js'
    ? response('', {choices: [{finish_reason: 'length', message: {role: 'assistant', content: ''}}]})
    : response(JSON.stringify({edits: [edit('second.js')]}))});
  state.config.pricing.estimate = (_, id) => id === 'worker-0' ? null : 5;
  await assert.rejects(runGatewayScopedRepair({...state.config, initialOnly: true,
    verifyCompletedWorkersOnTruncation: true}), /gateway_group_accounting_failed/);
  assert.equal(state.ledger.blocked, true);
  assert.equal(state.ledger.attempts[0].costMicros, null);
  assert.equal(state.ledger.attempts[0].reservationMicros, 100);
  assert.equal(state.ledger.attempts[1].costMicros, 5);
  assert.equal(state.checked.length, 0);
  assert.equal(state.requests.length, 2);
});

test('completed worker recovery still requires every expected assertion', async () => {
  const state = setup({answer: request => request.prompt.editableFiles[0].path === 'first.js'
    ? response('', {choices: [{finish_reason: 'length', message: {role: 'assistant', content: ''}}]})
    : response(JSON.stringify({edits: [edit('second.js')]})),
  verify: () => ({valid: true, passed: true, assertions: 1})});
  await assert.rejects(runGatewayScopedRepair({...state.config, initialOnly: true,
    verifyCompletedWorkersOnTruncation: true}), /gateway_verification_incomplete/);
  assert.equal(state.requests.length, 2);
});

for (const separator of ['', ' ']) test('search-label recovery is opt-in without extra calls, separator ' + JSON.stringify(separator), async () => {
  const answer = request => response(JSON.stringify({ edits: request.prompt.editableFiles.map(file =>
    ({ ...edit(file.path), search: '1|' + separator + 'broken' })) }));
  const disabled = setup({ answer }), enabled = setup({ answer });
  const rejected = await runGatewayScopedRepair({ ...disabled.config, initialOnly: true });
  const accepted = await runGatewayScopedRepair({ ...enabled.config, initialOnly: true, recoverSearchLabels: true });
  assert.equal(rejected.passed, false); assert.equal(disabled.checked.length, 0);
  assert.equal(accepted.passed, true); assert.equal(accepted.costMicros, 10);
  assert.equal(enabled.requests.length, 2);
  assert.deepEqual(enabled.requests.map(x => x.body), disabled.requests.map(x => x.body));
  assert.ok(accepted.admissions.every(row => row.recoveredSearchLabels === 1));
});

test('search-label recovery preserves replacement bytes and validates the resulting candidate', async () => {
  const state = setup({ answer: request => response(JSON.stringify({ edits: request.prompt.editableFiles.map(file =>
    ({ ...edit(file.path), search: '1|broken', replace: '1|fixed' })) })),
    verify: () => ({kind: 'compile-failed', valid: true, passed: false, compilerPassed: false, assertions: 0}) });
  const result = await runGatewayScopedRepair({ ...state.config, initialOnly: true, recoverSearchLabels: true });
  assert.equal(result.passed, false);
  assert.ok(state.checked[0].files.every(file => file.content === '1|fixed'));
  assert.equal(state.requests.length, 2);
});

test('search-label recovery composes with exact leading-indentation completion', async () => {
  const state = setup({ answer: request => response(JSON.stringify({ edits: request.prompt.editableFiles.map(file =>
    ({ ...edit(file.path), search: file.path === 'first.js' ? '1|\tbroken' : 'broken',
      replace: file.path === 'first.js' ? '\tfixed' : 'fixed' })) })),
    verify: files => ({valid: true, passed: files.every(file => file.content === '\tfixed'), assertions: 2}) });
  state.config.originals = state.config.originals.map(file => ({...file, content: '\tbroken'}));
  state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
  assert.equal((await runGatewayScopedRepair({ ...state.config, initialOnly: true,
    recoverSearchLabels: true, completeLineIndentation: true })).passed, true);
});

for (const separator of ['', ' ']) test('search labels match the current candidate during worker repair, separator ' + JSON.stringify(separator), async () => {
  const state = workerRepairSetup({repair: () => response(JSON.stringify({edits: [
    {path: 'first.js', startLine: 1, search: '1|' + separator + 'bad-first', replace: 'fixed'},
  ]}))});
  const result = await runGatewayScopedRepair({ ...state.config, recoverSearchLabels: true,
    repairWorkerOnCompileFailure: true, workerRepairSource: 'candidate' });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15);
  assert.equal(result.admissions.find(row => row.phase === 'worker-repair').recoveredSearchLabels, 1);
});

test('invalid search-label recovery configuration stops before dispatch', async () => {
  for (const options of [{recoverSearchLabels: 'yes'}, {recoverSearchLabels: true, editFormat: 'line-range'}]) {
    const state = setup();
    await assert.rejects(runGatewayScopedRepair({...state.config, ...options}), /invalid_gateway_repair/);
    assert.equal(state.requests.length, 0);
  }
});

for (const failureKind of ['compile', 'test']) test(`joint fallback can make one explicit ${failureKind} correction`, async () => {
  const state = fallbackRepairSetup({ failureKind });
  state.config.reasoningEffort = 'low';
  const result = await runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure: true });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 20); assert.equal(state.ledger.total(), 20);
  assert.equal(state.requests.length, 4);
  assert.deepEqual(result.attempts.map(row => [row.phase, row.id]), [
    ['initial', 'worker-0'], ['initial', 'worker-1'], ['fallback', 'fusion-fallback'], ['fallback-repair', 'fusion-fallback-repair'],
  ]);
  const original = state.requests[2].body, correction = state.requests[3].body;
  assert.equal(correction.model, 'example/strong'); assert.equal(correction.reasoning_effort, 'low');
  assert.deepEqual(correction.messages.slice(0, 2), original.messages);
  assert.deepEqual(correction.response_format, original.response_format);
  assert.deepEqual(state.requests[3].prompt.editableFiles.map(file => file.path), state.config.task.editPaths);
  assert.equal(correction.messages[2].role, 'assistant');
  assert.equal(correction.messages[2].content, JSON.stringify({ edits: state.config.task.editPaths.map(path => edit(path, 'still-broken')) }));
  assert.match(correction.messages[3].content, /coordinates still refer to the frozen original/);
  assert.match(correction.messages[3].content, /duplicate declaration/);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'fallback', 'fallback-repair']);
});

test('joint fallback feedback is inert without opt-in or absent feedback', async () => {
  const disabled = fallbackRepairSetup();
  assert.equal((await runGatewayScopedRepair(disabled.config)).passed, false);
  assert.equal(disabled.requests.length, 3);
  const absent = fallbackRepairSetup();
  const verify = absent.config.verify;
  absent.config.verify = async (...args) => { const result = await verify(...args); delete result.fallbackRepair; return result; };
  assert.equal((await runGatewayScopedRepair({ ...absent.config, repairFallbackOnFailure: true })).passed, false);
  assert.equal(absent.requests.length, 3);
});

test('a failed joint correction stops after one paid attempt', async () => {
  const state = fallbackRepairSetup({ repaired: false });
  const result = await runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure: true });
  assert.equal(result.passed, false); assert.equal(state.requests.length, 4);
  assert.equal(result.costMicros, 20); assert.equal(state.ledger.total(), 20);
});

test('joint correction validates the entire feedback before another reservation', async () => {
  for (const hint of [null, [], {}, { feedback: '' }, { feedback: ' ' }, { feedback: 'ok', path: 'first.js' }, { feedback: 'é'.repeat(6001) }]) {
    const state = fallbackRepairSetup({ hint });
    await assert.rejects(runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure: true }), /invalid_gateway_fallback_repair/);
    assert.equal(state.requests.length, 3); assert.equal(state.ledger.total(), 15); assert.equal(state.ledger.blocked, false);
  }
});

test('joint correction does not bypass the next-call budget', async () => {
  const state = fallbackRepairSetup();
  const ledger = new SpendLedger({ trialBudgetMicros: 110, campaignBudgetMicros: 110, priorCostMicros: 0 }, async () => {});
  await assert.rejects(runGatewayScopedRepair({ ...state.config, ledger, repairFallbackOnFailure: true,
    pricing: { ...state.config.pricing, quote: handle => handle.model === 'example/cheap' ? 20 : 100 } }), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 3); assert.equal(ledger.total(), 15); assert.equal(ledger.blocked, false);
});

test('joint correction retains a failed dispatch reservation as unknown', async () => {
  const state = fallbackRepairSetup(), base = state.config.transport;
  let calls = 0;
  const transport = { ...base, send: (...args) => { if (++calls === 4) throw new Error('connection lost'); return base.send(...args); } };
  await assert.rejects(runGatewayScopedRepair({ ...state.config, transport, repairFallbackOnFailure: true }), /gateway_group_accounting_failed/);
  assert.equal(calls, 4); assert.equal(state.ledger.total(), 115); assert.equal(state.ledger.blocked, true);
});

test('joint correction option rejects non-boolean values before dispatch', async () => {
  for (const repairFallbackOnFailure of ['true', 1, null]) {
    const state = fallbackRepairSetup();
    await assert.rejects(runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure }), /invalid_gateway_repair/);
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.attempts.length, 0);
  }
});

test('joint correction uses the validated feedback snapshot', async () => {
  let reads = 0, hintReads = 0;
  const hint = { get feedback() { return ++reads === 1 ? 'fix the duplicate declaration' : 'x'.repeat(12001); } };
  const state = fallbackRepairSetup({ hint }), verify = state.config.verify;
  state.config.verify = async (files, context) => {
    const result = await verify(files, context);
    return context.phase === 'fallback' ? { ...result, get fallbackRepair() { hintReads++; return hint; } } : result;
  };
  const result = await runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure: true });
  assert.equal(result.passed, true); assert.equal(reads, 1); assert.equal(hintReads, 1);
  assert.ok(state.requests[3].body.messages.at(-1).content.endsWith('fix the duplicate declaration'));
});

test('joint correction cannot turn incomplete verification into another call', async () => {
  for (const verdict of [{ valid: false, assertions: 2, passed: false }, { valid: true, assertions: 1, passed: false },
    { kind: 'compile-failed', valid: true, assertions: 1, passed: false }]) {
    const state = fallbackRepairSetup(), verify = state.config.verify;
    state.config.verify = (files, context) => context.phase === 'fallback'
      ? { ...verdict, fallbackRepair: { feedback: 'try again' } } : verify(files, context);
    await assert.rejects(runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure: true }), /gateway_verification_incomplete/);
    assert.equal(state.requests.length, 3); assert.equal(state.ledger.total(), 15);
  }
});

test('joint correction refusal stops after accounting for the response', async () => {
  const state = setup({ answer: (request, call) => call === 4
    ? response('', { choices: [{ message: { role: 'assistant', refusal: 'declined' }, finish_reason: 'stop' }] })
    : response(JSON.stringify({ edits: call <= 2 ? [] : request.prompt.editableFiles.map(file => edit(file.path)) })),
  verify: (_files, { phase }) => ({ valid: true, assertions: 2, passed: false,
    ...(phase === 'fallback' ? { fallbackRepair: { feedback: 'repair the rejected result' } } : {}) }) });
  await assert.rejects(runGatewayScopedRepair({ ...state.config, repairFallbackOnFailure: true }), /provider_refused/);
  assert.equal(state.requests.length, 4); assert.equal(state.ledger.total(), 20); assert.equal(state.ledger.blocked, false);
});

test('cancellation after fallback verification prevents the correction dispatch', async () => {
  const state = fallbackRepairSetup(), controller = new AbortController(), verify = state.config.verify;
  state.config.verify = async (files, context) => {
    const result = await verify(files, context);
    if (context.phase === 'fallback') controller.abort();
    return result;
  };
  await assert.rejects(runGatewayScopedRepair({ ...state.config, signal: controller.signal,
    repairFallbackOnFailure: true }), /aborted/);
  assert.equal(state.requests.length, 3); assert.equal(state.ledger.total(), 15); assert.equal(state.ledger.blocked, false);
});

test('worker schemas share the eight-edit limit while the fallback retains all eight', async () => {
  for (const count of [1, 3, 8]) {
    const state = setup();
    const paths = Array.from({length: count}, (_, i) => `file-${i}.js`);
    state.config.task = {editPaths: paths};
    state.config.originals = paths.map(path => ({path, content: 'broken'}));
    state.config.expectedDigests = Object.fromEntries(paths.map(path => [path, hash('broken')]));
    state.config.workers = paths.map((path, i) => ({id: `worker-${i}`, path, model: 'example/cheap'}));
    const prepared = [], base = state.config.transport;
    state.config.transport = {...base, prepare: body => { prepared.push(body); return base.prepare(body); }};
    assert.equal((await runGatewayScopedRepair(state.config)).passed, true);
    const limits = state.requests.map(r => r.body.response_format.json_schema.schema.properties.edits.maxItems);
    assert.equal(limits.reduce((sum, limit) => sum + limit, 0), 8);
    assert.ok(Math.max(...limits) - Math.min(...limits) <= 1);
    assert.equal(prepared.find(body => body.model === 'example/strong').response_format.json_schema.schema.properties.edits.maxItems, 8);
  }
});

for (const rejectRepair of [false, true]) test(`worker edit quota applies to initial and repair batches (${rejectRepair})`, async () => {
  const original = Array.from({length: 5}, (_, i) => `broken${i}\n`).join('');
  const fixed = 'fixed\n'.repeat(5);
  const edits = Array.from({length: 5}, (_, i) => ({path: 'first.js', startLine: i + 1, search: `broken${i}\n`, replace: 'fixed\n'}));
  const whole = {path: 'first.js', startLine: 1, search: original, replace: fixed};
  const state = setup({answer: (request, call) => {
    if (call === 1 || call === 3 && rejectRepair) return response(JSON.stringify({edits}));
    if (call === 2) return response(JSON.stringify({edits: [edit('second.js')]}));
    return response(JSON.stringify({edits: call === 3 ? [whole] : [whole, edit('second.js')]}));
  }, verify: files => ({valid: true, assertions: 2, passed: files[0].content === fixed && files[1].content === 'fixed'})});
  state.config.originals[0].content = original;
  state.config.expectedDigests['first.js'] = hash(original);
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true});
  assert.equal(result.passed, true);
  assert.equal(state.requests.length, rejectRepair ? 4 : 3);
  assert.equal(result.admissions[0].reason, 'too_many_edits');
  assert.equal(state.requests[2].body.response_format.json_schema.schema.properties.edits.maxItems, 4);
  assert.deepEqual(state.checked.map(row => row.phase), [rejectRepair ? 'fallback' : 'worker-repair']);
  if (rejectRepair) assert.equal(result.admissions[2].reason, 'too_many_edits');
});

for (const failureKind of ['compile', 'test']) test(`a pinned repair model preserves scope after ${failureKind} failure`, async () => {
  const state = workerRepairSetup({ failureKind });
  state.config.workers[0].reasoningEffort = 'low';
  state.config.workers[0].readOnlyPaths = [];
  state.config.pricing.estimate = receipt => receipt.model === 'example/strong' ? 17 : 5;
  const result = await runGatewayScopedRepair({ ...state.config, workerRepairModel: 'example/strong',
    repairWorkerOnCompileFailure: true, repairWorkerOnTestFailure: true });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 27); assert.equal(state.ledger.total(), 27);
  assert.equal(state.requests.length, 3);
  const initial = state.requests[0].body, repair = state.requests[2].body;
  assert.equal(repair.model, 'example/strong'); assert.equal(repair.reasoning_effort, 'low');
  assert.deepEqual(repair.messages.slice(0, 2), initial.messages);
  assert.deepEqual(repair.response_format, initial.response_format);
  assert.deepEqual(state.requests[2].prompt.readOnlyFiles, []);
  assert.deepEqual(state.checked[1].files.map(file => file.content), ['fixed', 'peer-fixed']);
  assert.deepEqual(result.attempts.map(row => [row.phase, row.model]),
    [['initial', 'example/cheap'], ['initial', 'example/cheap'], ['worker-repair', 'example/strong']]);
});

for (const failureKind of ['compile', 'test']) test(`repair effort overrides only the localized ${failureKind} request`, async () => {
  const state = workerRepairSetup({failureKind});
  for (const worker of state.config.workers) worker.reasoningEffort = 'low';
  const prepared = [], base = state.config.transport;
  state.config.transport = {...base, prepare: body => { prepared.push(structuredClone(body)); return base.prepare(body); }};
  const result = await runGatewayScopedRepair({...state.config, workerRepairModel: 'example/strong',
    workerRepairReasoningEffort: 'medium', repairWorkerOnCompileFailure: true, repairWorkerOnTestFailure: true});
  assert.equal(result.passed, true);
  assert.deepEqual(state.requests.map(r => [r.body.model, r.body.reasoning_effort]),
    [['example/cheap', 'low'], ['example/cheap', 'low'], ['example/strong', 'medium']]);
  const preflight = prepared.find(body => body.model === 'example/strong' && body.messages.length === 2
    && JSON.parse(body.messages[1].content).editableFiles.map(f => f.path).join(',') === 'first.js');
  assert.equal(preflight.reasoning_effort, state.requests[2].body.reasoning_effort);
  assert.deepEqual(state.requests[2].body.messages.slice(0, 2), state.requests[0].body.messages);
  assert.deepEqual(state.checked.at(-1).files.map(f => f.content), ['fixed', 'peer-fixed']);
});

test('repair effort supports the current transport values without requiring a model override', async () => {
  for (const effort of ['none', 'minimal', 'low', 'medium', 'high', 'xhigh']) {
    const state = workerRepairSetup();
    const result = await runGatewayScopedRepair({...state.config, repairWorkerOnCompileFailure: true,
      workerRepairReasoningEffort: effort});
    assert.equal(result.passed, true);
    assert.equal(state.requests[2].body.model, 'example/cheap');
    assert.equal(state.requests[2].body.reasoning_effort, effort);
  }
});

test('repair effort neither enables repair nor changes the whole-task fallback effort', async () => {
  const disabled = workerRepairSetup();
  await runGatewayScopedRepair({...disabled.config, reasoningEffort: 'high', workerRepairReasoningEffort: 'low'});
  assert.deepEqual(disabled.requests.map(r => r.body.reasoning_effort), ['high', 'high', 'high']);
  const state = workerRepairSetup({repair: () => response(JSON.stringify({edits: [edit('first.js', 'still-bad')]}))});
  for (const worker of state.config.workers) worker.reasoningEffort = 'low';
  await runGatewayScopedRepair({...state.config, reasoningEffort: 'high', workerRepairReasoningEffort: 'medium',
    repairWorkerOnCompileFailure: true});
  assert.deepEqual(state.requests.map(r => r.body.reasoning_effort), ['low', 'low', 'medium', 'high']);
  assert.equal(state.requests.filter(r => r.body.messages.length === 4).length, 1);
});

test('invalid repair effort is rejected before preparation or reservation', async () => {
  for (const effort of ['', 'invalid', 0, {}, [], new String('medium')]) {
    const state = workerRepairSetup(); let prepared = 0;
    const base = state.config.transport;
    state.config.transport = {...base, prepare: body => { prepared++; return base.prepare(body); }};
    await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairReasoningEffort: effort}), /invalid_gateway_repair/);
    assert.equal(prepared, 0); assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('the overridden repair effort must pass pricing preflight before any worker dispatch', async () => {
  const state = workerRepairSetup();
  for (const worker of state.config.workers) worker.reasoningEffort = 'low';
  const prepared = new Map(), base = state.config.transport;
  state.config.transport = {...base, prepare: body => { const handle = base.prepare(body); prepared.set(handle, body); return handle; }};
  state.config.pricing.quote = handle => {
    const body = prepared.get(handle), paths = JSON.parse(body.messages[1].content).editableFiles;
    return body.model === 'example/strong' && body.reasoning_effort === 'medium' && paths.length === 1 ? NaN : 100;
  };
  await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairModel: 'example/strong',
    workerRepairReasoningEffort: 'medium', repairWorkerOnCompileFailure: true}), /gateway_repair_quote_invalid/);
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

test('a repair model cannot expand file ownership or buy a second repair', async () => {
  const state = workerRepairSetup({ repair: () => response(JSON.stringify({ edits: [edit('second.js', 'foreign')] })) });
  const result = await runGatewayScopedRepair({ ...state.config, workerRepairModel: 'example/strong', repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'fallback']);
  assert.equal(result.attempts.filter(row => row.phase === 'worker-repair').length, 1);
  assert.equal(result.costMicros, 20);
});

test('a configured repair model does not enable localized repair', async () => {
  const state = workerRepairSetup();
  await runGatewayScopedRepair({ ...state.config, workerRepairModel: 'example/strong' });
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'fallback']);
  assert.equal(state.requests.length, 3);
});

test('repair model pins and quotes are checked before any dispatch', async () => {
  for (const defect of ['unpinned', 'invalid-model', 'invalid-quote']) {
    const state = workerRepairSetup();
    let model = 'example/repair';
    if (defect === 'invalid-model') model = 'invalid model';
    if (defect !== 'unpinned') state.config.pricing.pins.push({ model });
    if (defect === 'invalid-quote') state.config.pricing.quote = call => call.model === model ? NaN : 100;
    await assert.rejects(runGatewayScopedRepair({ ...state.config, workerRepairModel: model, repairWorkerOnCompileFailure: true }));
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('a complete failed test suite can trigger one opt-in localized repair', async () => {
  const state = workerRepairSetup({ failureKind: 'test', hint: {path: 'first.js', feedback: 'expected the item before the destination'} });
  const result = await runGatewayScopedRepair({ ...state.config, repairWorkerOnTestFailure: true });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15);
  assert.equal(state.requests.length, 3); assert.equal(state.requests[2].body.model, 'example/cheap');
  assert.match(state.requests[2].body.messages[3].content, /public test feedback/);
  assert.deepEqual(state.checked[1].files.map(file => file.content), ['fixed', 'peer-fixed']);
  assert.deepEqual(result.verifications.map(row => [row.phase, row.passed, row.assertions]),
    [['initial', false, 2], ['worker-repair', true, 2]]);
});

test('test and compiler repair permissions remain independent', async () => {
  const disabled = workerRepairSetup({ failureKind: 'test' });
  await runGatewayScopedRepair(disabled.config);
  assert.equal(disabled.requests[2].body.model, 'example/strong');
  for (const [failureKind, flags] of [['test', {repairWorkerOnCompileFailure: true}], ['compile', {repairWorkerOnTestFailure: true}]]) {
    const state = workerRepairSetup({ failureKind });
    await assert.rejects(runGatewayScopedRepair({ ...state.config, ...flags }), /invalid_gateway_worker_repair/);
    assert.equal(state.requests.length, 2);
  }
});

test('passing, partial or invalid test receipts cannot authorize local repair', async () => {
  for (const changes of [{passed: true}, {assertions: 1}, {valid: false}, {skipped: 1}]) {
    const state = workerRepairSetup({ failureKind: 'test' });
    state.config.verify = () => ({valid: true, passed: false, assertions: 2,
      workerRepair: {path: 'first.js', feedback: 'failed assertion'}, ...changes});
    await assert.rejects(runGatewayScopedRepair({ ...state.config, repairWorkerOnTestFailure: true }));
    assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
  }
});

test('enabling both failure classes never buys a second local repair', async () => {
  const state = workerRepairSetup({ failureKind: 'test' });
  const verify = state.config.verify;
  state.config.verify = async (files, context) => {
    const outcome = await verify(files, context);
    return context.phase === 'worker-repair'
      ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0,
        workerRepair: {path: 'first.js', feedback: 'new compiler error'}} : outcome;
  };
  const result = await runGatewayScopedRepair({ ...state.config, repairWorkerOnTestFailure: true, repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4); assert.equal(result.costMicros, 20);
  assert.equal(result.attempts.filter(row => row.phase === 'worker-repair').length, 1);
});

test('one compiler-localized repair preserves the successful sibling and original coordinates', async () => {
  const state = workerRepairSetup();
  const result = await runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15);
  assert.deepEqual(state.checked.map(check => check.phase), ['initial', 'worker-repair']);
  assert.deepEqual(state.checked[1].files.map(file => file.content), ['fixed', 'peer-fixed']);
  assert.deepEqual(result.attempts.map(attempt => attempt.phase), ['initial', 'initial', 'worker-repair']);
  assert.equal(result.verifications[0].repairPath, 'first.js');
  const request = state.requests[2];
  assert.equal(request.body.model, state.requests[0].body.model);
  assert.deepEqual(request.body.messages.slice(0, 2), state.requests[0].body.messages);
  assert.deepEqual(request.body.response_format, state.requests[0].body.response_format);
  assert.match(request.body.messages[2].content, /bad-first/);
  assert.doesNotMatch(request.body.messages[2].content, /peer-fixed/);
  assert.match(request.body.messages[3].content, /frozen original/);
});

test('compiler hints do not change default behavior and absent hints use the fresh fallback', async () => {
  const disabled = workerRepairSetup();
  await runGatewayScopedRepair(disabled.config);
  assert.equal(disabled.requests[2].body.model, 'example/strong');
  const absent = workerRepairSetup();
  const verify = absent.config.verify;
  absent.config.verify = async (...args) => { const result = await verify(...args); delete result.workerRepair; return result; };
  await runGatewayScopedRepair({ ...absent.config, repairWorkerOnCompileFailure: true });
  assert.equal(absent.requests[2].body.model, 'example/strong');
});

for (const defect of ['bad-result', 'foreign-edit', 'invalid-json']) test(`failed localized ${defect} gets only one fresh fallback`, async () => {
  const state = workerRepairSetup({ repair: () => response(defect === 'invalid-json' ? 'invalid'
    : JSON.stringify({ edits: [edit(defect === 'foreign-edit' ? 'second.js' : 'first.js', 'wrong')] })) });
  const result = await runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true); assert.equal(result.costMicros, 20); assert.equal(state.requests.length, 4);
  assert.equal(state.requests[3].body.model, 'example/strong');
  assert.equal(state.requests[3].body.messages.length, 2);
  assert.doesNotMatch(state.requests[3].body.messages[1].content, /bad-first|peer-fixed|unexpected closing/);
});

test('a repeated compiler rejection cannot start another worker repair', async () => {
  const state = workerRepairSetup();
  const initialVerify = state.config.verify;
  state.config.verify = async (files, context) => {
    const result = await initialVerify(files, context);
    return context.phase === 'worker-repair'
      ? { kind: 'compile-failed', valid: true, passed: false, assertions: 0, workerRepair: { path: 'first.js', feedback: 'still bad' } }
      : result;
  };
  const result = await runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.checked.map(check => check.phase), ['initial', 'worker-repair', 'fallback']);
  assert.equal(result.verifications.filter(check => check.phase === 'worker-repair').length, 1);
});

test('invalid localized compiler hints stop before another paid request', async () => {
  for (const hint of [null, [], { path: 'missing.js', feedback: 'bad' }, { path: 'first.js', feedback: '' },
    { path: 'first.js', feedback: 'x'.repeat(12001) }, { path: 'first.js', feedback: 'bad', extra: true }]) {
    const state = workerRepairSetup({ hint });
    await assert.rejects(runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true }), /invalid_gateway_worker_repair/);
    assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
  }
  const state = workerRepairSetup();
  state.config.verify = () => ({ valid: true, passed: true, assertions: 2, workerRepair: { path: 'first.js', feedback: 'bad' } });
  await assert.rejects(runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true }), /invalid_gateway_worker_repair/);
  assert.equal(state.requests.length, 2);
});

test('localized refusal and unknown usage stop after settling the repair attempt', async () => {
  for (const unknown of [false, true]) {
    const state = workerRepairSetup({ repair: () => unknown ? response('bad', { usage: null }) : response('refused', {
      choices: [{ message: { role: 'assistant', refusal: 'refused' }, finish_reason: 'stop' }],
    }) });
    await assert.rejects(runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true }),
      unknown ? /gateway_group_accounting_failed/ : /provider_refused/);
    assert.equal(state.requests.length, 3); assert.equal(state.ledger.total(), unknown ? 110 : 15);
    assert.equal(state.ledger.blocked, unknown);
  }
});

test('cancelling a localized repair retains its reservation and does not invoke fallback', async () => {
  let ready; const started = new Promise(resolve => { ready = resolve; });
  const controller = new AbortController();
  const state = workerRepairSetup({ repair: () => { ready(); return new Promise(() => {}); } });
  const running = runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true, signal: controller.signal });
  await started; controller.abort(new Error('cancelled'));
  await assert.rejects(running); assert.equal(state.requests.length, 3);
  assert.equal(state.ledger.total(), 110); assert.equal(state.ledger.blocked, true);
});

test('a localized repair still requires a reservation before dispatch', async () => {
  const state = workerRepairSetup();
  state.config.ledger = new SpendLedger({ trialBudgetMicros: 205, campaignBudgetMicros: 205, priorCostMicros: 0 }, async () => {});
  // Initial group reserves 200, settles for 10; a 200 repair quote no longer fits.
  const bodies = new WeakMap(), transport = state.config.transport;
  state.config.transport = { ...transport, prepare: body => {
    const handle = transport.prepare(body); bodies.set(handle, body); return handle;
  } };
  state.config.pricing = { ...state.config.pricing, quote: handle => bodies.get(handle).messages.length > 2 ? 200 : 100 };
  await assert.rejects(runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true }));
  assert.equal(state.requests.length, 2); assert.equal(state.config.ledger.total(), 10);
});

test('oversized recomposed repair batches fall through without a second repair', async () => {
  const original = 'x'.repeat(12000);
  const state = setup({ answer: ({ prompt }, call) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => ({
    path: file.path, startLine: 1, search: original,
    replace: call === 1 ? 'bad-first' : call <= 3 ? 'y'.repeat(12000) : 'fixed',
  })) })), verify: (_, { phase }) => phase === 'initial'
    ? { kind: 'compile-failed', valid: true, passed: false, assertions: 0, workerRepair: { path: 'first.js', feedback: 'bad syntax' } }
    : { valid: true, passed: true, assertions: 2 } });
  state.config.originals = state.config.task.editPaths.map(path => ({ path, content: original }));
  state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
  const result = await runGatewayScopedRepair({ ...state.config, repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.checked.map(check => check.phase), ['initial', 'fallback']);
  assert.equal(result.costMicros, 20); assert.equal(state.ledger.total(), 20);
});

test('composes useful scoped workers and verifies only the complete task', async () => {
  const state = setup();
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(result.costMicros, 10);
  assert.deepEqual(result.files, state.config.originals.map(file => ({ ...file, content: 'fixed' })));
  assert.equal(state.requests.length, 2); assert.equal(state.checked.length, 1);
  assert.equal(result.attempts.length, 2); assert.equal(result.admissions.length, 2);
  for (const request of state.requests) {
    assert.equal(request.prompt.editableFiles.length, 1);
    assert.equal(request.prompt.readOnlyFiles.length, 1);
    assert.equal(request.body.response_format.json_schema.schema.properties.edits.minItems, 0);
  }
  assert.equal(result.costBasis, 'gateway_client_estimate');
});

test('workers can restrict read-only context while the fallback retains the whole task', async () => {
  const state = setup({ answer: ({ body, prompt }) => response(JSON.stringify({
    edits: prompt.editableFiles.map(file => edit(file.path, body.model === 'example/strong' ? 'fixed' : 'wrong')),
  })) });
  state.config.contextFiles = [{ path: 'shared.js', content: 'shared context' }, { path: 'notes.txt', content: 'notes' }];
  state.config.workers[0].readOnlyPaths = [];
  state.config.workers[1].readOnlyPaths = ['shared.js'];
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3);
  assert.deepEqual(state.requests.map(request => request.prompt.readOnlyFiles.map(file => file.path)), [
    [], ['shared.js'], ['shared.js', 'notes.txt'],
  ]);
  assert.deepEqual(state.requests[2].prompt.editableFiles.map(file => file.path), state.config.task.editPaths);
  assert.deepEqual(state.checked.map(check => check.phase), ['initial', 'fallback']);
  assert.equal(result.costMicros, 15);
});

test('worker context selections are copied before asynchronous work begins', async () => {
  const state = setup(); state.config.workers[0].readOnlyPaths = [];
  const run = runGatewayScopedRepair(state.config);
  state.config.workers[0].readOnlyPaths.push('second.js');
  await run;
  assert.deepEqual(state.requests[0].prompt.readOnlyFiles, []);
});

test('an omitted worker context selection preserves all sibling and supplied files', async () => {
  const state = setup(); state.config.contextFiles = [{ path: 'shared.js', content: 'shared context' }];
  await runGatewayScopedRepair(state.config);
  assert.deepEqual(state.requests.map(request => request.prompt.readOnlyFiles.map(file => file.path)), [
    ['second.js', 'shared.js'], ['first.js', 'shared.js'],
  ]);
});

test('invalid worker context selections stop before reservation or dispatch', async () => {
  for (const paths of [null, 'second.js', ['first.js'], ['unknown.js'], ['../second.js'], ['second.js', 'second.js']]) {
    const state = setup(); state.config.workers[0].readOnlyPaths = paths;
    await assert.rejects(runGatewayScopedRepair(state.config), /invalid_gateway_worker_context/);
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.attempts.length, 0);
  }
});

test('line-range workers omit copied search text and still require complete-task verification', async () => {
  const state = setup({ answer: ({ prompt }) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => ({
    path: file.path, startLine: 1, endLine: 1, replace: 'fixed',
  })) })) });
  const result = await runGatewayScopedRepair({ ...state.config, editFormat: 'line-range' });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2);
  assert.equal(state.checked.length, 1); assert.equal(result.costMicros, 10);
  for (const { body } of state.requests) {
    const properties = body.response_format.json_schema.schema.properties.edits.items.properties;
    assert.equal(properties.search, undefined); assert.equal(properties.endLine.type, 'integer');
    assert.match(body.messages[0].content, /including their line endings/);
  }
});

test('optional whole-line boundary completion avoids joining a following statement', async () => {
  for (const preserveLineBoundaries of [false, true]) {
    const state = setup({ answer: ({ prompt }) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => ({
      path: file.path, startLine: 1, endLine: 1, replace: 'fixed',
    })) })), verify: files => ({ valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed\nnext') }) });
    state.config.originals = state.config.task.editPaths.map(path => ({ path, content: 'broken\nnext' }));
    state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
    const result = await runGatewayScopedRepair({ ...state.config, editFormat: 'line-range', preserveLineBoundaries });
    assert.equal(result.passed, preserveLineBoundaries);
    assert.equal(state.requests.length, preserveLineBoundaries ? 2 : 3);
    assert.ok(result.admissions.every(row => row.completedLineEndings === Number(preserveLineBoundaries)));
  }
});

for (const defect of ['range', 'scope', 'wrong-result']) test(`line-range ${defect} uses the same bounded fresh fallback`, async () => {
  const state = setup({ answer: ({ body, prompt }, call) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => ({
    path: call === 1 && defect === 'scope' ? 'second.js' : file.path,
    startLine: call === 1 && defect === 'range' ? 2 : 1, endLine: call === 1 && defect === 'range' ? 2 : 1,
    replace: body.model !== 'example/strong' && defect === 'wrong-result' ? 'wrong' : 'fixed',
  })) })) });
  const result = await runGatewayScopedRepair({ ...state.config, editFormat: 'line-range' });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3); assert.equal(result.costMicros, 15);
  assert.deepEqual(state.checked.map(check => check.phase), defect === 'wrong-result' ? ['initial', 'fallback'] : ['fallback']);
  assert.equal(state.requests[2].body.response_format.json_schema.schema.properties.edits.items.properties.search, undefined);
});

for (const defect of ['json', 'scope', 'wrong-edit']) test(`fresh fallback after ${defect} never receives failed draft content`, async () => {
  const state = setup({ answer: ({ body, prompt }, call) => {
    if (body.model === 'example/strong') return response(JSON.stringify({ edits: prompt.editableFiles.map(file => edit(file.path)) }));
    if (call === 1) {
      if (defect === 'json') return response('private_failed_draft');
      if (defect === 'scope') return response(JSON.stringify({ edits: [edit('second.js', 'private_failed_draft')] }));
      return response(JSON.stringify({ edits: [edit('first.js', 'private_failed_draft')] }));
    }
    return response(JSON.stringify({ edits: [edit('second.js')] }));
  } });
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15);
  assert.equal(state.requests.length, 3); assert.equal(state.requests[2].body.model, 'example/strong');
  assert.equal(state.requests[2].prompt.editableFiles.length, 2);
  assert.doesNotMatch(state.requests[2].body.messages[1].content, /private_failed_draft/);
  assert.deepEqual(state.checked.map(item => item.phase), defect === 'wrong-edit' ? ['initial', 'fallback'] : ['fallback']);
});

test('does not return failed fallback files or dispatch a fourth request', async () => {
  const state = setup({ answer: ({ prompt }) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => edit(file.path, 'wrong')) })) });
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, false); assert.equal(result.files, null);
  assert.equal(state.requests.length, 3); assert.equal(result.costMicros, 15);
});

test('missing indentation stays rejected and the fallback must preserve the exact source anchor', async () => {
  const state = setup({ answer: ({ body, prompt }) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => ({
    path: file.path, startLine: 1, search: body.model === 'example/strong' ? '\tbroken' : 'broken', replace: '\tfixed',
  })) })), verify: files => ({ valid: true, assertions: 2, passed: files.every(file => file.content === '\tfixed') }) });
  state.config.originals = state.config.task.editPaths.map(path => ({ path, content: '\tbroken' }));
  state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
  const result = await runGatewayScopedRepair({ ...state.config, relocateUniqueSearch: true });
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3);
  assert.deepEqual(result.admissions.map(row => row.status), ['rejected', 'rejected', 'admitted']);
});

test('individually valid batches exceeding the union payload limit get one fresh fallback', async () => {
  const original = 'a'.repeat(12000);
  const state = setup({ answer: ({ body, prompt }) => response(JSON.stringify({ edits: prompt.editableFiles.map(file => ({
    path: file.path, startLine: 1, search: original, replace: body.model === 'example/strong' ? 'fixed' : 'b'.repeat(12000),
  })) })) });
  state.config.originals = state.config.task.editPaths.map(path => ({ path, content: original }));
  state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15);
  assert.equal(state.requests.length, 3); assert.deepEqual(state.checked.map(check => check.phase), ['fallback']);
});

test('preflights sources, ownership, model pins and fallback options before dispatch', async () => {
  const mutations = [
    config => { config.workers.pop(); },
    config => { config.workers[0].path = 'second.js'; },
    config => { config.expectedDigests['first.js'] = '0'.repeat(64); },
    config => { config.contextFiles = [{ path: 'first.js', content: 'conflict' }]; },
    config => { config.fallbackModel = 'example/unpriced'; },
    config => { config.reasoningEffort = 'invalid'; },
    config => { config.editFormat = 'unknown'; },
    config => { config.repairWorkerOnCompileFailure = 'true'; },
    config => { config.repairWorkerOnTestFailure = 'true'; },
    config => { config.preserveLineBoundaries = true; },
    config => { config.editFormat = 'line-range'; config.preserveLineBoundaries = 'true'; },
    config => { config.task.editPaths[0] = '../first.js'; },
    config => { config.goImportInspections = [{ path: 'a.go', sha256: 'bad', declarations: [] }]; },
  ];
  for (const mutate of mutations) {
    const state = setup(); mutate(state.config);
    await assert.rejects(runGatewayScopedRepair(state.config));
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.attempts.length, 0);
  }
});

test('an incomplete verifier stops rather than buying a fallback', async () => {
  for (const tests of [{ valid: false, assertions: 2, passed: false }, { valid: true, assertions: 1, passed: false },
    { valid: true, assertions: 2, passed: false, skipped: 1 }]) {
    const state = setup({ verify: () => tests });
    await assert.rejects(runGatewayScopedRepair(state.config), /gateway_verification_incomplete/);
    assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
  }
});

test('a conclusive compiler rejection permits one fallback without fabricating test results', async () => {
  const state = setup({ verify: (_files, { phase }) => phase === 'initial'
    ? { kind: 'compile-failed', valid: true, passed: false, assertions: 0 }
    : { valid: true, passed: true, assertions: 2 } });
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3); assert.equal(result.costMicros, 15);
  assert.deepEqual(result.verifications, [
    { phase: 'initial', kind: 'compile-failed', valid: true, passed: false, assertions: 0 },
    { phase: 'fallback', valid: true, passed: true, assertions: 2 },
  ]);
});

test('compiler rejection of the fallback ends the run without another model call', async () => {
  const state = setup({ verify: (_files, { phase }) => phase === 'initial'
    ? { valid: true, passed: false, assertions: 2 }
    : { kind: 'compile-failed', valid: true, passed: false, assertions: 0 } });
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, false); assert.equal(result.files, null); assert.equal(state.requests.length, 3);
  assert.equal(result.costMicros, 15); assert.equal(result.verifications[1].assertions, 0);
});

test('an unqualified or contradictory compiler receipt still stops before fallback', async () => {
  for (const fields of [{ valid: false }, { passed: true }, { assertions: 2 }, { cancelled: 1 }, { skipped: 1 }]) {
    const state = setup({ verify: () => ({ kind: 'compile-failed', valid: true, passed: false, assertions: 0, ...fields }) });
    await assert.rejects(runGatewayScopedRepair(state.config), /gateway_verification_incomplete/);
    assert.equal(state.requests.length, 2);
  }
});

test('complete test receipts keep accepting unrelated verifier metadata', async () => {
  const state = setup({ verify: () => ({ kind: 'native-test-suite', valid: true, passed: true, assertions: 2 }) });
  assert.equal((await runGatewayScopedRepair(state.config)).passed, true);
});

test('refusal and safety notices stop after sibling settlement without another model', async () => {
  for (const notice of [false, true]) {
    const state = setup({ answer: (_, call) => call === 1
      ? response(notice ? "This content can't be shown" : 'refused', notice ? {} : {
        choices: [{ message: { role: 'assistant', refusal: 'refused' }, finish_reason: 'stop' }],
      }) : response(JSON.stringify({ edits: [edit('second.js')] })) });
    await assert.rejects(runGatewayScopedRepair(state.config), /provider_refused/);
    assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
    assert.equal(state.checked.length, 0);
  }
});

test('unknown usage stays reserved and forbids verification and fallback', async () => {
  const state = setup({ answer: (_, call) => call === 1 ? response('bad', { usage: null })
    : response(JSON.stringify({ edits: [edit('second.js')] })) });
  await assert.rejects(runGatewayScopedRepair(state.config), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 2); assert.equal(state.checked.length, 0);
  assert.equal(state.ledger.total(), 105); assert.equal(state.ledger.blocked, true);
});

test('drains both attempted reservations before returning a cancelled run', async () => {
  const state = setup(); const controller = new AbortController(); let ready;
  const started = new Promise(resolve => { ready = resolve; });
  let calls = 0;
  state.config.transport = createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fake-key', fetcher: () => {
    if (++calls === 2) ready(); return new Promise(() => {});
  } });
  const run = runGatewayScopedRepair({ ...state.config, signal: controller.signal });
  await started; controller.abort(new Error('cancelled'));
  await assert.rejects(run);
  assert.equal(state.ledger.total(), 200); assert.equal(state.ledger.blocked, true);
});

test('isolates original and verifier mutations from the accepted result', async () => {
  const state = setup({ verify: files => {
    files[0].content = 'verifier mutation'; return { valid: true, assertions: 2, passed: true };
  } });
  const run = runGatewayScopedRepair(state.config);
  state.config.originals[0].content = 'caller mutation';
  const result = await run;
  assert.equal(result.files[0].content, 'fixed');
  assert.match(state.requests[0].prompt.editableFiles[0].content, /broken/);
});

test('optionally recovers only source-bound Go import blank lines', async () => {
  const source = 'package p\n\nimport (\n\t"io"\n\t"sync"\n)\n\nfunc f() {}\n';
  const state = setup({ answer: () => response(JSON.stringify({ edits: [{ path: 'a.go', startLine: 3,
    search: 'import (\n\t"io"\n\n\t"sync"', replace: 'import (\n\t"errors"\n\t"io"\n\t"sync"' }] })),
  verify: files => ({ valid: true, assertions: 2, passed: files[0].content.includes('"errors"') }) });
  Object.assign(state.config, { task: { editPaths: ['a.go'] }, originals: [{ path: 'a.go', content: source }],
    expectedDigests: { 'a.go': hash(source) }, workers: [{ id: 'imports', path: 'a.go', model: 'example/cheap' }],
    relocateUniqueSearch: true, goImportInspections: [{ path: 'a.go', sha256: hash(source),
      declarations: [{ start: Buffer.byteLength(source.slice(0, source.indexOf('import ('))),
        end: Buffer.byteLength(source.slice(0, source.indexOf(')', source.indexOf('import (')) + 1)) }] }] });
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(state.requests.length, 1);
  assert.equal(result.admissions[0].recoveredEdits, 1);
});

test('rejected worker responses expose bounded reasons while preserving fallback and accounting', async t => {
  for (const [name, bad, reason] of [
    ['truncated', () => response('partial private-output', {choices: [{message: {role: 'assistant', content: 'partial private-output'}, finish_reason: 'length'}]}), 'response_truncated'],
    ['invalid JSON', () => response('private-output-not-json'), 'invalid_json'],
    ['invalid envelope', () => response(JSON.stringify({edits: [], privateField: 'private-output'})), 'invalid_edit_payload'],
    ['too many edits', () => response(JSON.stringify({edits: Array.from({length: 9}, () => edit('first.js'))})), 'too_many_edits'],
    ['anchor mismatch', () => response(JSON.stringify({edits: [{...edit('first.js'), search: 'private-output'}]})), 'source_anchor_mismatch'],
    ['invalid edit shape', () => response(JSON.stringify({edits: [{...edit('first.js'), extra: 'private-output'}]})), 'invalid_anchored_edit_keys'],
  ]) await t.test(name, async () => {
    const state = setup({answer: ({prompt}, call) => call === 1 ? bad()
      : response(JSON.stringify({edits: prompt.editableFiles.map(file => edit(file.path))}))});
    const result = await runGatewayScopedRepair(state.config);
    assert.equal(result.passed, true); assert.equal(state.requests.length, 3); assert.equal(result.costMicros, 15);
    assert.equal(result.admissions[0].status, 'rejected'); assert.equal(result.admissions[0].reason, reason);
    assert.ok(result.admissions.filter(row => row.status === 'admitted').every(row => !Object.hasOwn(row, 'reason')));
    assert.equal(JSON.stringify(result).includes('private-output'), false);
  });
});

test('line-range validation exposes its reason without accepting an invalid worker range', async t => {
  for (const [value, reason] of [
    [{path: 'first.js', startLine: 1, endLine: 2, replace: 'fixed'}, 'invalid_line_range'],
    [{path: 'first.js', startLine: 1, endLine: 1, replace: 'fixed', extra: true}, 'invalid_line_edit_keys'],
  ]) await t.test(reason, async () => {
    const state = setup({answer: ({prompt}, call) => response(JSON.stringify({edits: call === 1 ? [value]
      : prompt.editableFiles.map(file => ({path: file.path, startLine: 1, endLine: 1, replace: 'fixed'}))}))});
    const result = await runGatewayScopedRepair({...state.config, editFormat: 'line-range'});
    assert.equal(result.passed, true); assert.equal(result.admissions[0].reason, reason);
    assert.equal(state.requests.length, 3); assert.equal(state.checked.length, 1);
  });
});

test('unknown response dispositions cannot become arbitrary diagnostic text', async () => {
  const state = setup(), base = state.config.transport; let calls = 0;
  state.config.transport = {prepare: base.prepare, send: async (...args) => {
    const receipt = await base.send(...args);
    return ++calls === 1 ? {...receipt, disposition: 'private arbitrary error', content: null} : receipt;
  }};
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(result.admissions[0].reason, 'response_incomplete');
  assert.equal(JSON.stringify(result).includes('private arbitrary error'), false);
});

test('a rejected local repair retains its reason and still permits only the existing fallback', async () => {
  const state = workerRepairSetup({repair: () => response('private repair text')});
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  const repair = result.admissions.find(row => row.phase === 'worker-repair');
  assert.equal(repair.status, 'rejected'); assert.equal(repair.reason, 'invalid_json');
  assert.equal(JSON.stringify(result).includes('private repair text'), false);
});

test('worker source windows retain original coordinates and full-file digests', async () => {
  const state = setup({answer: ({prompt}) => response(JSON.stringify({edits: prompt.editableFiles.map(file => ({
    path: file.path, startLine: 2, search: 'broken', replace: 'fixed',
  }))})), verify: files => ({valid: true, assertions: 2, passed: files.every(file => file.content === 'before\nfixed\nafter\n')})});
  state.config.originals = state.config.task.editPaths.map(path => ({path, content: 'before\nbroken\nafter\n'}));
  state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
  state.config.workers[0].sourceWindows = [{startLine: 2, endLine: 2}];
  state.config.workers[0].readOnlyPaths = [];
  const pending = runGatewayScopedRepair(state.config);
  state.config.workers[0].sourceWindows[0].endLine = 999;
  const result = await pending;
  assert.equal(result.passed, true); assert.equal(state.requests.length, 2);
  const focused = state.requests[0].prompt.editableFiles[0], complete = state.requests[1].prompt.editableFiles[0];
  assert.equal(focused.content, '2|broken\n'); assert.equal(focused.lineCount, 3);
  assert.deepEqual(focused.windows, [{startLine: 2, endLine: 2}]);
  assert.equal(focused.sha256, hash('before\nbroken\nafter\n'));
  assert.equal(complete.content, '1|before\n2|broken\n3|after\n');
  assert.ok(!Object.hasOwn(complete, 'windows'));
  assert.match(state.requests[0].body.messages[0].content, /complete frozen original/);
  assert.equal(state.config.originals[0].content, 'before\nbroken\nafter\n');
});

test('source windows survive local repair while the whole-task fallback keeps full source', async () => {
  const state = workerRepairSetup({repair: () => response('invalid')});
  state.config.workers[0].sourceWindows = [{startLine: 1, endLine: 1}];
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.requests[0].prompt.editableFiles, state.requests[2].prompt.editableFiles);
  assert.deepEqual(state.requests[2].prompt.editableFiles[0].windows, [{startLine: 1, endLine: 1}]);
  assert.ok(state.requests[3].prompt.editableFiles.every(file => !Object.hasOwn(file, 'windows')));
  assert.equal(state.requests[3].prompt.editableFiles.length, 2);
});

test('invalid worker source windows fail before any reservation or request', async t => {
  for (const windows of [[], null, {}, [{startLine: 0, endLine: 1}], [{startLine: 2, endLine: 1}],
    [{startLine: 1, endLine: 2}], [{startLine: 1, endLine: 1, extra: true}],
    [{startLine: 1, endLine: 1}, {startLine: 1, endLine: 1}]]) {
    await t.test(JSON.stringify(windows), async () => {
      const state = setup(); state.config.workers[0].sourceWindows = windows;
      await assert.rejects(runGatewayScopedRepair(state.config), /invalid_source_window/);
      assert.equal(state.requests.length, 0); assert.equal(state.ledger.attempts.length, 0);
    });
  }
});

function admissionRepairSetup({ initial, repair, verify } = {}) {
  return setup({ answer: (request, call) => {
    if (call <= 2) return initial ? initial(request, call)
      : call === 1 ? response('invalid') : response(JSON.stringify({edits: [edit('second.js', 'peer-fixed')]}));
    if (request.body.model === 'example/cheap' && repair) return repair(request);
    return response(JSON.stringify({edits: request.prompt.editableFiles.map(file =>
      edit(file.path, file.path === 'first.js' ? 'fixed' : 'peer-fixed'))}));
  }, verify: verify ?? (files => ({valid: true, assertions: 2,
    passed: files[0].content === 'fixed' && files[1].content === 'peer-fixed'})) });
}

test('one complete rejected batch can be repaired while preserving its sibling and source view', async () => {
  const state = admissionRepairSetup();
  state.config.workers[0].sourceWindows = [{startLine: 1, endLine: 1}];
  state.config.workers[0].readOnlyPaths = [];
  state.config.workers[0].reasoningEffort = 'low';
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true});
  assert.equal(result.passed, true); assert.equal(result.costMicros, 15); assert.equal(state.requests.length, 3);
  assert.deepEqual(state.requests[2].body.messages.slice(0, 2), state.requests[0].body.messages);
  assert.equal(state.requests[2].body.reasoning_effort, 'low');
  assert.match(state.requests[2].body.messages[3].content, /Edit admission rejected the batch: invalid_json/);
  assert.deepEqual(state.checked.map(row => row.phase), ['worker-repair']);
  assert.deepEqual(state.checked[0].files.map(file => file.content), ['fixed', 'peer-fixed']);
  assert.deepEqual(result.admissions.map(row => row.status), ['rejected', 'admitted', 'admitted']);
});

test('admission repair is opt-in and skips multiple rejections and incomplete responses', async () => {
  const disabled = admissionRepairSetup();
  await runGatewayScopedRepair(disabled.config);
  assert.equal(disabled.requests.length, 3); assert.equal(disabled.requests[2].body.model, 'example/strong');
  for (const defect of ['multiple', 'truncated', 'empty']) {
    const state = admissionRepairSetup({initial: (_, call) => call === 2 && defect !== 'multiple'
      ? response(JSON.stringify({edits: [edit('second.js', 'peer-fixed')]}))
      : defect === 'truncated' ? response('invalid', {choices: [{message: {role: 'assistant', content: 'invalid'}, finish_reason: 'length'}]})
        : response(defect === 'empty' ? '' : 'invalid')});
    await runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true});
    assert.equal(state.requests.length, 3); assert.equal(state.requests[2].body.model, 'example/strong');
  }
});

test('admission repair shares the single attempt with compiler and test repair', async () => {
  for (const defect of ['foreign', 'invalid', 'compile', 'test']) {
    const state = admissionRepairSetup({repair: () => response(defect === 'invalid' ? 'invalid'
      : JSON.stringify({edits: [edit(defect === 'foreign' ? 'second.js' : 'first.js')]})),
    verify: (_, {phase}) => phase === 'worker-repair'
      ? {...(defect === 'compile' ? {kind: 'compile-failed'} : {}), valid: true, passed: false,
        assertions: defect === 'compile' ? 0 : 2, workerRepair: {path: 'first.js', feedback: 'still broken'}}
      : {valid: true, assertions: 2, passed: true}});
    const result = await runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true,
      repairWorkerOnCompileFailure: true, repairWorkerOnTestFailure: true});
    assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
    assert.equal(result.attempts.filter(row => row.phase === 'worker-repair').length, 1);
    assert.equal(state.requests[3].body.model, 'example/strong');
  }
});

test('admission repair supports a pinned replacement model', async () => {
  const state = admissionRepairSetup();
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true,
    workerRepairModel: 'example/strong'});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3);
  assert.equal(state.requests[2].body.model, 'example/strong');
  assert.equal(state.requests[2].prompt.editableFiles.length, 1);
});

test('admission repair preserves reservation, refusal and unknown-usage stops', async () => {
  for (const defect of ['budget', 'refusal', 'usage']) {
    const state = admissionRepairSetup({repair: () => defect === 'usage' ? response('invalid', {usage: null})
      : response('', {choices: [{message: {role: 'assistant', content: null, refusal: 'refused'}, finish_reason: 'stop'}]})});
    if (defect === 'budget') {
      state.config.ledger = new SpendLedger({trialBudgetMicros: 205, campaignBudgetMicros: 205, priorCostMicros: 0}, async () => {});
      const bodies = new WeakMap(), transport = state.config.transport;
      state.config.transport = {...transport, prepare: body => {
        const handle = transport.prepare(body); bodies.set(handle, body); return handle;
      }};
      state.config.pricing.quote = handle => bodies.get(handle).messages.length > 2 ? 200 : 100;
    }
    await assert.rejects(runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true}));
    assert.equal(state.requests.length, defect === 'budget' ? 2 : 3);
    assert.equal(state.requests.some(row => row.body.model === 'example/strong'), false);
    assert.equal(state.config.ledger.attempts.length, defect === 'budget' ? 2 : 3);
  }
});

test('admission repair option is validated before dispatch', async () => {
  const state = admissionRepairSetup();
  await assert.rejects(runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: 'true'}), /invalid_gateway_repair/);
  assert.equal(state.requests.length, 0);
});

test('an ambiguous anchor gets bounded correction guidance rather than verifier feedback', async () => {
  const state = admissionRepairSetup({initial: (_, call) => response(JSON.stringify({edits: [
    call === 1 ? {path: 'first.js', startLine: 2, search: 'broken', replace: 'fixed'} : edit('second.js', 'peer-fixed')]}))});
  state.config.originals[0].content = 'broken\nx\nbroken';
  state.config.expectedDigests['first.js'] = hash('broken\nx\nbroken');
  state.config.relocateUniqueSearch = true;
  state.config.verify = files => ({valid: true, assertions: 2, passed: files[0].content === 'fixed\nx\nbroken'});
  const result = await runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true});
  assert.equal(result.passed, true);
  assert.equal(result.admissions[0].reason, 'source_anchor_not_unique');
  assert.match(state.requests[2].body.messages[3].content, /source_anchor_not_unique/);
});

test('cancelling admission repair retains its reservation without fallback', async () => {
  const controller = new AbortController();
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  const state = admissionRepairSetup({repair: () => { ready(); return new Promise(() => {}); }});
  const running = runGatewayScopedRepair({...state.config, repairWorkerOnAdmissionFailure: true, signal: controller.signal});
  await started; controller.abort();
  await assert.rejects(running);
  assert.equal(state.requests.length, 3);
  assert.equal(state.ledger.attempts[2].costMicros, null);
});

test('two localized repairs run together after full reservation and preserve the passing sibling', {timeout: 3000}, async () => {
  let release, pending = 0, state;
  const ready = new Promise(resolve => { release = resolve; });
  state = setup({answer: async ({body, prompt}) => {
    const path = prompt.editableFiles[0].path;
    if (body.messages.length === 4) {
      assert.equal(state.ledger.attempts.length, 5);
      if (++pending === 2) release();
      await ready;
      return response(JSON.stringify({edits: [edit(path)]}));
    }
    return response(JSON.stringify({edits: [edit(path, path === 'third.js' ? 'fixed' : 'bad')]}));
  }, verify: (files, {phase}) => phase === 'initial'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0,
      workerRepairs: ['first.js', 'second.js'].map(path => ({path, feedback: `${path}: compiler rejection`}))}
    : {valid: true, passed: files.every(file => file.content === 'fixed'), assertions: 3}});
  state.config.task.editPaths.push('third.js');
  state.config.originals.push({path: 'third.js', content: 'broken'});
  state.config.expectedDigests['third.js'] = hash('broken');
  state.config.workers.push({id: 'worker-2', path: 'third.js', model: 'example/cheap'});
  state.config.expectedTests = 3;
  const result = await runGatewayScopedRepair({...state.config, maxWorkerRepairs: 2, repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 5); assert.equal(state.ledger.total(), 25);
  assert.deepEqual(result.verifications[0].repairPaths, ['first.js', 'second.js']);
  assert.deepEqual(result.attempts.slice(3).map(row => row.id), ['fusion-worker-repair-0', 'fusion-worker-repair-1']);
  assert.equal(state.checked[1].files[2].content, state.checked[0].files[2].content);
  for (const [i, request] of state.requests.slice(3).entries()) assert.deepEqual(request.body.messages.slice(0, 2), state.requests[i].body.messages);
});

test('multiple complete admission rejections share one bounded repair batch', async () => {
  const state = setup({answer: (request, call) => call <= 2 ? response('invalid')
    : response(JSON.stringify({edits: [edit(request.prompt.editableFiles[0].path)]}))});
  const result = await runGatewayScopedRepair({...state.config, maxWorkerRepairs: 2, repairWorkerOnAdmissionFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.checked.map(row => row.phase), ['worker-repair']);
  assert.deepEqual(result.admissions.map(row => row.status), ['rejected', 'rejected', 'admitted', 'admitted']);
});

test('multi-repair hints reject excess, duplicate, foreign and over-budget feedback before repair dispatch', async () => {
  const hints = ['first.js', 'second.js'].map(path => ({path, feedback: 'compiler rejection'}));
  for (const changes of [
    {maxWorkerRepairs: 1, hints},
    {hints: [hints[0], hints[0]]},
    {hints: [hints[0], {...hints[1], path: 'other.js'}]},
    {hints: hints.map(hint => ({...hint, feedback: 'x'.repeat(6001)}))},
    {hints: [], single: hints[0]},
  ]) {
    const state = setup({verify: () => ({kind: 'compile-failed', valid: true, passed: false, assertions: 0,
      workerRepairs: changes.hints, ...(changes.single ? {workerRepair: changes.single} : {})})});
    await assert.rejects(runGatewayScopedRepair({...state.config, maxWorkerRepairs: changes.maxWorkerRepairs ?? 2,
      repairWorkerOnCompileFailure: true}), /invalid_gateway_worker_repair/);
    assert.equal(state.requests.length, 2);
  }
});

test('a repair group that cannot fit its reservation dispatches neither repair', async () => {
  const state = setup({verify: () => ({kind: 'compile-failed', valid: true, passed: false, assertions: 0,
    workerRepairs: ['first.js', 'second.js'].map(path => ({path, feedback: 'compiler rejection'}))})});
  const ledger = new SpendLedger({trialBudgetMicros: 205, campaignBudgetMicros: 205, priorCostMicros: 0}, async () => {});
  await assert.rejects(runGatewayScopedRepair({...state.config, ledger, maxWorkerRepairs: 2,
    repairWorkerOnCompileFailure: true}), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 2); assert.equal(ledger.total(), 10); assert.equal(ledger.blocked, false);
});

test('invalid repair group limits fail before any request', async () => {
  for (const maxWorkerRepairs of [0, 9, -1, 1.5, '2', null]) {
    const state = setup();
    await assert.rejects(runGatewayScopedRepair({...state.config, maxWorkerRepairs}), /invalid_gateway_repair/);
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('an unsuccessful repair group falls back once without another repair round', async () => {
  const state = setup({answer: (request, call) => call <= 2 || call === 4 ? response('invalid')
    : response(JSON.stringify({edits: request.prompt.editableFiles.map(file => edit(file.path))}))});
  const result = await runGatewayScopedRepair({...state.config, maxWorkerRepairs: 2,
    repairWorkerOnAdmissionFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 5); assert.equal(result.costMicros, 25);
  assert.equal(result.attempts.filter(row => row.phase === 'worker-repair').length, 2);
  assert.deepEqual(state.checked.map(row => row.phase), ['fallback']);
  assert.equal(state.requests.at(-1).body.model, 'example/strong');
});

for (const editFormat of ['anchored', 'line-range']) for (const workerRepairOriginalContext of [false, true]) test(`candidate-state ${editFormat} repair uses current coordinates with original context ${workerRepairOriginalContext}`, async () => {
  const state = setup({answer: ({body, prompt}, call) => {
    const path = prompt.editableFiles[0].path;
    if (call === 3) {
      assert.equal(body.messages.length, workerRepairOriginalContext ? 4 : 3);
      if (workerRepairOriginalContext) {
        const comparison = JSON.parse(body.messages[2].content);
        assert.equal(comparison.readOnlyOriginalFiles.length, 1);
        assert.equal(comparison.readOnlyOriginalFiles[0].sha256, hash('broken\n'));
        assert.equal(comparison.readOnlyOriginalFiles[0].path, 'first.js');
        assert.match(comparison.readOnlyOriginalFiles[0].content, /1\|broken/);
        assert.deepEqual(comparison.readOnlyOriginalFiles[0].windows, [{startLine: 1, endLine: 1}]);
      }
      assert.equal(body.model, 'example/strong'); assert.equal(body.reasoning_effort, 'medium');
      assert.ok(body.messages.every(message => message.role !== 'assistant'));
      assert.equal(prompt.editableFiles[0].sha256, hash('header\nbad\n'));
      assert.equal(prompt.editableFiles[0].content, '1|header\n2|bad\n');
      assert.equal(prompt.editableFiles[0].windows, undefined);
      assert.equal(prompt.readOnlyFiles[0].content, 'fixed');
      assert.match(body.messages.at(-1).content, /coordinates refer to the candidate source/);
    }
    const replace = call === 1 ? 'header\nbad\n' : call === 2 ? 'fixed' : 'fixed\n';
    const startLine = call === 3 ? 2 : 1;
    return response(JSON.stringify({edits: [editFormat === 'anchored'
      ? {path, startLine, search: call === 1 ? 'broken\n' : call === 2 ? 'broken' : 'bad\n', replace}
      : {path, startLine, endLine: startLine, replace}]}));
  }, verify: (files, {phase}) => phase === 'initial'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0, workerRepair: {path: 'first.js', feedback: 'first.js:2: error'}}
    : {valid: true, assertions: 2, passed: files[0].content === 'header\nfixed\n' && files[1].content === 'fixed'}});
  state.config.originals[0].content = 'broken\n'; state.config.expectedDigests['first.js'] = hash('broken\n');
  state.config.workers[0].sourceWindows = [{startLine: 1, endLine: 1}];
  state.config.workers[0].reasoningEffort = 'low';
  const result = await runGatewayScopedRepair({...state.config, editFormat, workerRepairOriginalContext, workerRepairSource: 'candidate', workerRepairModel: 'example/strong', workerRepairReasoningEffort: 'medium', repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 3); assert.equal(result.costMicros, 15);
  assert.equal(result.admissions[2].repairSource, 'candidate');
  assert.equal(result.admissions[2].sourceSha256, hash('header\nbad\n'));
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair']);
});

test('candidate source option leaves admission repair on the original source', async () => {
  const state = admissionRepairSetup();
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', repairWorkerOnAdmissionFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests[2].body.messages.length, 4);
  assert.deepEqual(state.requests[2].body.messages.slice(0, 2), state.requests[0].body.messages);
  assert.equal(result.admissions[2].repairSource, undefined);
});

test('invalid candidate source options reject before requests or reservations', async () => {
  for (const workerRepairSource of [null, 0, '', 'current', {}, []]) {
    const state = setup();
    await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairSource}), /invalid_gateway_repair/);
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('parallel candidate repairs use one frozen failed state for both workers', async () => {
  const state = setup({answer: ({prompt}, call) => {
    const path = prompt.editableFiles[0].path;
    if (call > 2) {
      assert.equal(prompt.editableFiles[0].sha256, hash('head\nbad\n'));
      assert.equal(prompt.readOnlyFiles[0].content, 'head\nbad\n');
    }
    return response(JSON.stringify({edits: [{path, startLine: call <= 2 ? 1 : 2,
      search: call <= 2 ? 'broken\n' : 'bad\n', replace: call <= 2 ? 'head\nbad\n' : 'fixed\n'}]}));
  }, verify: (files, {phase}) => phase === 'initial'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0,
      workerRepairs: files.map(file => ({path: file.path, feedback: 'line 2 failed'}))}
    : {valid: true, passed: files.every(file => file.content === 'head\nfixed\n'), assertions: 2}});
  state.config.originals.forEach(file => { file.content = 'broken\n'; state.config.expectedDigests[file.path] = hash(file.content); });
  const result = await runGatewayScopedRepair({...state.config, maxWorkerRepairs: 2, workerRepairSource: 'candidate', repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.ok(result.admissions.slice(2).every(row => row.repairSource === 'candidate'));
});

test('a candidate repair that cannot rebase within anchor bounds uses the single fallback', async () => {
  const middle = 'x'.repeat(25000) + '\n', original = 'first\n' + middle + 'last\n';
  const final = 'fixed-first\n' + middle + 'fixed-last\n';
  const state = setup({answer: ({prompt}, call) => {
    if (call === 1) return response(JSON.stringify({edits: [{path: 'first.js', startLine: 1, search: 'first\n', replace: 'bad\n'}]}));
    if (call === 2) return response(JSON.stringify({edits: [edit('second.js')]}));
    const first = {path: 'first.js', startLine: 1, search: call === 3 ? 'bad\n' : 'first\n', replace: 'fixed-first\n'};
    const last = {path: 'first.js', startLine: 3, search: 'last\n', replace: 'fixed-last\n'};
    return response(JSON.stringify({edits: call === 3 ? [first, last] : [first, last, edit('second.js')]}));
  }, verify: (files, {phase}) => phase === 'initial'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0, workerRepair: {path: 'first.js', feedback: 'bad boundaries'}}
    : {valid: true, passed: files[0].content === final && files[1].content === 'fixed', assertions: 2}});
  state.config.originals[0].content = original; state.config.expectedDigests['first.js'] = hash(original);
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.equal(result.admissions[2].reason, 'invalid_anchored_edit_text');
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'fallback']);
});

function sequentialRepairSetup({sourceMode = 'candidate', editFormat = 'anchored', repeatFailure = false, omitFeedback = false, answerSecond} = {}) {
  const state = setup({answer: (request, call) => {
    const path = request.prompt.editableFiles[0].path;
    if (request.body.model === 'example/strong') return response(JSON.stringify({edits: [
      {path: 'first.js', startLine: 1, search: 'broken\n', replace: 'head\nintro\nfixed\n'}, edit('second.js'),
    ]}));
    if (call === 4) {
      if (sourceMode === 'candidate') {
        assert.equal(request.prompt.editableFiles[0].sha256, hash('head\nintro\nalmost\n'));
        assert.equal(request.prompt.editableFiles[0].content, '1|head\n2|intro\n3|almost\n');
      } else {
        assert.equal(request.prompt.editableFiles[0].sha256, hash('broken\n'));
        assert.match(request.body.messages[2].content, /intro/);
        assert.match(request.body.messages[2].content, /almost/);
      }
      assert.match(request.body.messages.at(-1).content, /payload failure/);
      if (answerSecond) return answerSecond(request);
    }
    const replacement = call === 1 ? 'head\nbad\n' : call === 2 ? 'fixed'
      : call === 3 ? 'intro\nalmost\n' : 'fixed\n';
    const source = sourceMode === 'candidate' && call >= 3 && call <= 4;
    const edits = call > 4 ? [edit('first.js', 'head\nintro\nfixed\n'), edit('second.js')]
      : [{path, startLine: source ? call === 3 ? 2 : 3 : 1,
        search: source ? call === 3 ? 'bad\n' : 'almost\n' : path === 'first.js' ? 'broken\n' : 'broken',
        replace: source || call <= 2 ? replacement : `head\n${call === 3 ? 'intro\nalmost\n' : 'intro\nfixed\n'}`}];
    return response(JSON.stringify({edits: editFormat === 'line-range'
      ? edits.map(({path, startLine, replace}) => ({path, startLine, endLine: startLine, replace})) : edits}));
  }, verify: (_, {phase}) => phase === 'initial'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0,
      workerRepair: {path: 'first.js', feedback: 'compiler failure'}}
    : phase === 'worker-repair' || phase === 'worker-repair-2' && repeatFailure
      ? {valid: true, passed: false, assertions: 2,
        ...(omitFeedback ? {} : {workerRepair: {path: 'first.js', feedback: 'payload failure'}})}
      : {valid: true, passed: true, assertions: 2}});
  state.config.originals[0].content = 'broken\n';
  state.config.expectedDigests['first.js'] = hash('broken\n');
  Object.assign(state.config, {workerRepairSource: sourceMode, editFormat, maxWorkerRepairRounds: 2,
    repairWorkerOnCompileFailure: true, repairWorkerOnTestFailure: true});
  return state;
}

for (const sourceMode of ['candidate', 'original']) for (const editFormat of ['anchored', 'line-range']) test(`a second repair uses fresh feedback and ${sourceMode} ${editFormat} coordinates`, async () => {
  const state = sequentialRepairSetup({sourceMode, editFormat});
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true);
  assert.deepEqual(result.files.map(file => file.content), ['head\nintro\nfixed\n', 'fixed']);
  assert.deepEqual(result.attempts.map(row => row.id), ['worker-0', 'worker-1', 'fusion-worker-repair', 'fusion-worker-repair-round-2-0']);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair', 'worker-repair-2']);
  assert.ok(state.requests.every(row => row.body.model === 'example/cheap'));
  assert.equal(result.costMicros, 20); assert.equal(state.ledger.total(), 20);
});

test('repair rounds stop at the configured bound before one fresh fallback', async () => {
  const state = sequentialRepairSetup({repeatFailure: true});
  const result = await runGatewayScopedRepair(state.config);
  assert.equal(result.passed, true); assert.equal(state.requests.length, 5);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair', 'worker-repair-2', 'fallback']);
  assert.equal(state.requests.at(-1).body.model, 'example/strong');
  assert.equal(state.requests.at(-1).body.messages.length, 2);
  assert.equal(result.costMicros, 25);
});

test('a failed repair without new feedback does not replay the previous hint', async () => {
  const state = sequentialRepairSetup({omitFeedback: true});
  const result = await runGatewayScopedRepair({...state.config, maxWorkerRepairRounds: 3});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair', 'fallback']);
  assert.equal(state.requests.at(-1).body.model, 'example/strong');
});

test('the next repair reserves its own quote and stops without fallback when it cannot fit', async () => {
  const state = sequentialRepairSetup();
  state.config.ledger = new SpendLedger({trialBudgetMicros: 210, campaignBudgetMicros: 210, priorCostMicros: 0}, async () => {});
  state.config.pricing.quote = (_, id) => id === 'fusion-worker-repair-round-2-0' ? 200 : 100;
  await assert.rejects(runGatewayScopedRepair(state.config), /gateway_group_reservation_failed/);
  assert.equal(state.requests.length, 3); assert.equal(state.config.ledger.total(), 15);
});

test('unknown usage in the second repair remains reserved and stops the cascade', async () => {
  const state = sequentialRepairSetup({answerSecond: () => response('{}', {usage: null})});
  await assert.rejects(runGatewayScopedRepair(state.config), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 4); assert.equal(state.ledger.blocked, true);
  assert.equal(state.ledger.total(), 115);
});

test('invalid repair round bounds reject before requests or reservations', async () => {
  for (const maxWorkerRepairRounds of [0, 4, 1.5, NaN, null, '2']) {
    const state = setup();
    await assert.rejects(runGatewayScopedRepair({...state.config, maxWorkerRepairRounds}), /invalid_gateway_repair/);
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});


test('cancelling the second repair preserves its reservation and prevents fallback', {timeout: 3000}, async () => {
  const controller = new AbortController();
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  const state = sequentialRepairSetup({answerSecond: () => { ready(); return new Promise(() => {}); }});
  const running = runGatewayScopedRepair({...state.config, signal: controller.signal});
  await started; controller.abort();
  await assert.rejects(running);
  assert.equal(state.requests.length, 4);
  assert.equal(state.ledger.attempts[3].costMicros, null);
});

test('a later round can repair a different file using the latest successful sibling', async () => {
  const state = setup({answer: ({prompt}, call) => {
    const path = prompt.editableFiles[0].path;
    if (call === 4) {
      assert.equal(path, 'second.js');
      assert.equal(prompt.readOnlyFiles[0].path, 'first.js');
      assert.equal(prompt.readOnlyFiles[0].content, 'fixed');
    }
    return response(JSON.stringify({edits: [{path, startLine: 1,
      search: call <= 2 ? 'broken' : 'bad', replace: call <= 2 ? 'bad' : 'fixed'}]}));
  }, verify: (files, {phase}) => phase === 'initial'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0,
      workerRepair: {path: 'first.js', feedback: 'first file compiler failure'}}
    : phase === 'worker-repair'
      ? {valid: true, passed: false, assertions: 2,
        workerRepair: {path: 'second.js', feedback: 'second file test failure'}}
      : {valid: true, passed: files.every(file => file.content === 'fixed'), assertions: 2}});
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', maxWorkerRepairRounds: 2,
    repairWorkerOnCompileFailure: true, repairWorkerOnTestFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 4);
  assert.deepEqual(result.admissions.map(row => row.path), ['first.js', 'second.js', 'first.js', 'second.js']);
  assert.equal(result.verifications[1].repairPath, 'second.js');
});

for (const sourceMode of ['candidate', 'original']) test(`three ${sourceMode} rounds retain each worker's latest state across A-B-A repair`, async () => {
  const state = setup({answer: ({body, prompt}, call) => {
    const path = prompt.editableFiles[0].path;
    if (call === 4) {
      assert.equal(path, 'second.js');
      assert.equal(prompt.readOnlyFiles[0].content, sourceMode === 'candidate' ? 'almost-a' : 'broken');
    }
    if (call === 5) {
      assert.equal(path, 'first.js');
      if (sourceMode === 'candidate') {
        assert.equal(prompt.editableFiles[0].sha256, hash('almost-a'));
        assert.equal(prompt.readOnlyFiles[0].content, 'fixed');
      } else {
        assert.equal(prompt.editableFiles[0].sha256, hash('broken'));
        assert.match(body.messages[2].content, /almost-a/);
      }
    }
    const search = call <= 2 || sourceMode === 'original' ? 'broken' : call === 3 ? 'bad-a' : call === 4 ? 'bad-b' : 'almost-a';
    const replace = call === 1 ? 'bad-a' : call === 2 ? 'bad-b' : call === 3 ? 'almost-a' : 'fixed';
    return response(JSON.stringify({edits: [{path, startLine: 1, search, replace}]}));
  }, verify: files => files[0].content === 'bad-a'
    ? {kind: 'compile-failed', valid: true, passed: false, assertions: 0,
      workerRepair: {path: 'first.js', feedback: 'compile A'}}
    : files[1].content === 'bad-b'
      ? {valid: true, passed: false, assertions: 2, workerRepair: {path: 'second.js', feedback: 'test B'}}
      : files[0].content === 'almost-a'
        ? {valid: true, passed: false, assertions: 2, workerRepair: {path: 'first.js', feedback: 'test A'}}
        : {valid: true, passed: true, assertions: 2}});
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: sourceMode, maxWorkerRepairRounds: 3,
    repairWorkerOnCompileFailure: true, repairWorkerOnTestFailure: true});
  assert.equal(result.passed, true); assert.equal(state.requests.length, 5);
  assert.deepEqual(result.files.map(file => file.content), ['fixed', 'fixed']);
  assert.deepEqual(result.attempts.slice(2).map(row => row.id), ['fusion-worker-repair', 'fusion-worker-repair-round-2-1', 'fusion-worker-repair-round-3-0']);
});

function initialCandidate(contents = ['fixed', 'fixed']) {
  const files = ['first.js', 'second.js'].map((path, i) => ({path, content: contents[i]}));
  return {files, expectedDigests: Object.fromEntries(files.map(file => [file.path, hash(file.content)]))};
}

test('resumes a passing initial candidate without provider calls or costs', async () => {
  const state = setup();
  const candidate = initialCandidate();
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', resumeInitialCandidate: candidate});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 0);
  assert.equal(state.requests.length, 0);
  assert.deepEqual(result.attempts, []);
  assert.deepEqual(result.resumedInitialCandidate.expectedDigests, candidate.expectedDigests);
  assert.equal(state.checked.length, 1);
  assert.ok(result.admissions.every(row => row.phase === 'resumed-initial'));
});

test('resumed compiler failure uses one candidate-source correction with new-only accounting', async () => {
  const state = setup({answer: request => {
    assert.deepEqual(request.prompt.editableFiles.map(file => file.path), ['first.js']);
    assert.match(request.prompt.editableFiles[0].content, /bad-first/);
    return response(JSON.stringify({edits: [{...edit('first.js'), search: 'bad-first'}]}));
  }, verify: (files, {phase}) => phase === 'initial'
    ? {valid: true, kind: 'compile-failed', passed: false, assertions: 0,
      workerRepair: {path: 'first.js', feedback: 'first.js: invalid token'}}
    : {valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed')} });
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate',
    repairWorkerOnCompileFailure: true, resumeInitialCandidate: initialCandidate(['bad-first', 'fixed'])});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 5);
  assert.equal(result.attempts.length, 1);
  assert.equal(result.attempts[0].phase, 'worker-repair');
  assert.deepEqual(state.checked.map(row => row.phase), ['initial', 'worker-repair']);
  assert.ok(state.config.originals.every(file => file.content === 'broken'));
});

test('resumed original-source repairs can hand off to a worker with no previous response', async () => {
  const state = setup({answer: ({body, prompt}, call) => {
    const file = call === 1 ? 'first.js' : 'second.js';
    assert.deepEqual(prompt.editableFiles.map(input => input.path), [file]);
    assert.match(prompt.editableFiles[0].content, /broken/);
    assert.deepEqual(body.messages.map(message => message.role), ['system', 'user', 'user']);
    assert.match(body.messages.at(-1).content, /last verified candidate/);
    assert.ok(body.messages.at(-1).content.endsWith('repair ' + file));
    return response(JSON.stringify({edits: [edit(file)]}));
  }, verify: files => {
    const next = files.find(file => file.content !== 'fixed');
    return {valid: true, passed: !next, assertions: 2,
      ...(next ? {workerRepair: {path: next.path, feedback: 'repair ' + next.path}} : {})};
  }});
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'original',
    resumeInitialCandidate: initialCandidate(['bad-a', 'bad-b']), repairWorkerOnTestFailure: true,
    initialOnly: true, maxWorkerRepairRounds: 2});
  assert.deepEqual(state.checked.map(row => row.files.map(file => file.content)), [
    ['bad-a', 'bad-b'], ['fixed', 'bad-b'], ['fixed', 'fixed'],
  ]);
  assert.equal(result.passed, true);
  assert.equal(result.attempts.length, 2);
});

test('exhausted resumed correction falls back from frozen originals', async () => {
  const state = setup({answer: (request, call) => {
    if (call === 1) return response(JSON.stringify({edits: [{...edit('first.js', 'still-bad'), search: 'bad-first'}]}));
    assert.equal(request.body.model, 'example/strong');
    assert.ok(request.prompt.editableFiles.every(file => /broken/.test(file.content)));
    return response(JSON.stringify({edits: [edit('first.js'), edit('second.js')]}));
  }, verify: (files, {phase}) => phase !== 'fallback'
    ? {valid: true, kind: 'compile-failed', passed: false, assertions: 0,
      workerRepair: {path: 'first.js', feedback: 'first.js: invalid token'}}
    : {valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed')} });
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate',
    repairWorkerOnCompileFailure: true, resumeInitialCandidate: initialCandidate(['bad-first', 'fixed'])});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 10);
  assert.deepEqual(result.attempts.map(row => row.phase), ['worker-repair', 'fallback']);
  assert.equal(state.requests.length, 2);
});

test('rejects changed resume hashes, inventory and repair mode before calls', async () => {
  for (const change of [
    value => {value.expectedDigests['first.js'] = '0'.repeat(64);},
    value => {value.files.pop();},
    value => {value.files[1].path = 'read-only.js';},
    value => {value.files[1] = value.files[0];},
    value => {value.expectedDigests['read-only.js'] = hash('fixed');},
  ]) {
    const state = setup(), candidate = initialCandidate(); change(candidate);
    await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', resumeInitialCandidate: candidate}));
    assert.equal(state.requests.length, 0);
    assert.equal(state.checked.length, 0);
  }
  const state = setup();
  await assert.rejects(runGatewayScopedRepair({...state.config, resumeInitialCandidate: initialCandidate()}), /invalid_gateway_resume_candidate/);
  assert.equal(state.requests.length, 0);
});

test('resume validation keeps normal edit payload limits', async () => {
  const state = setup();
  state.config.originals[0].content = 'a'.repeat(17000);
  state.config.expectedDigests['first.js'] = hash(state.config.originals[0].content);
  await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', resumeInitialCandidate: initialCandidate()}), /invalid_anchored_edit_text/);
  assert.equal(state.requests.length, 0);
});

test('snapshots the resumed candidate before verification', async () => {
  const candidate = initialCandidate();
  const state = setup({verify: files => {
    candidate.files[0].content = 'changed-by-caller';
    return {valid: true, assertions: 2, passed: files.every(file => file.content === 'fixed')};
  }});
  const result = await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', resumeInitialCandidate: candidate});
  assert.equal(result.passed, true);
  assert.equal(result.files[0].content, 'fixed');
  assert.equal(result.resumedInitialCandidate.expectedDigests['first.js'], hash('fixed'));
});

test('abort during resumed verification stops without dispatching a worker', async () => {
  const controller = new AbortController();
  const state = setup({verify: async (_, {signal}) => {
    controller.abort(new Error('stopped'));
    signal.throwIfAborted();
  }});
  await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate',
    resumeInitialCandidate: initialCandidate(), signal: controller.signal}));
  assert.equal(state.requests.length, 0);
  assert.equal(state.ledger.total(), 0);
});

test('incomplete resumed verification does not buy a fallback', async () => {
  const state = setup({verify: () => ({valid: false, assertions: 2, passed: false})});
  await assert.rejects(runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate',
    resumeInitialCandidate: initialCandidate()}), /gateway_verification_incomplete/);
  assert.equal(state.requests.length, 0);
  assert.equal(state.ledger.total(), 0);
});

test('candidate repair hints can show a validated window while preserving the complete source', async () => {
  const candidate = [
    {path:'first.js',content:'before\nbad\nafter\n'},
    {path:'second.js',content:'fixed'},
  ];
  const state = setup({answer: request => {
    const shown = request.prompt.editableFiles[0];
    assert.equal(shown.content,'2|bad\n');
    assert.equal(shown.lineCount,3);
    assert.equal(shown.sha256,hash(candidate[0].content));
    assert.deepEqual(shown.windows,[{startLine:2,endLine:2}]);
    assert.equal(request.prompt.readOnlyFiles.find(file=>file.path==='second.js').content,'fixed');
    return response(JSON.stringify({edits:[{path:'first.js',startLine:2,search:'bad\n',replace:'fixed\n'}]}));
  },verify: (files,{phase}) => phase==='initial'
    ? {valid:true,passed:false,assertions:2,workerRepair:{path:'first.js',feedback:'fix the middle line',sourceWindows:[{startLine:2,endLine:2}]}}
    : {valid:true,assertions:2,passed:files[0].content==='before\nfixed\nafter\n'&&files[1].content==='fixed'}});
  state.config.originals[0].content='before\nbroken\nafter\n';
  state.config.expectedDigests['first.js']=hash(state.config.originals[0].content);
  const result=await runGatewayScopedRepair({...state.config,workerRepairSource:'candidate',repairWorkerOnTestFailure:true,
    resumeInitialCandidate:{files:candidate,expectedDigests:Object.fromEntries(candidate.map(f=>[f.path,hash(f.content)]))}});
  assert.equal(result.passed,true);
  assert.equal(result.files[0].content,'before\nfixed\nafter\n');
  assert.equal(state.requests.length,1);
  assert.equal(state.ledger.total(),5);
});

test('invalid candidate repair windows fail before another model reservation', async () => {
  for (const sourceWindows of [null,[],[{startLine:0,endLine:1}],[{startLine:1,endLine:2}],
    [{startLine:1,endLine:1,extra:true}],[{startLine:1,endLine:1},{startLine:1,endLine:1}],
    Array.from({length:33},()=>({startLine:1,endLine:1}))]) {
    const state=setup({verify:()=>({valid:true,passed:false,assertions:2,
      workerRepair:{path:'first.js',feedback:'fix it',sourceWindows}})});
    await assert.rejects(runGatewayScopedRepair({...state.config,workerRepairSource:'candidate',repairWorkerOnTestFailure:true,
      resumeInitialCandidate:initialCandidate()}),/invalid_gateway_worker_repair/);
    assert.equal(state.requests.length,0);
    assert.equal(state.ledger.total(),0);
  }
  const state=workerRepairSetup({hint:{path:'first.js',feedback:'fix it',sourceWindows:[{startLine:1,endLine:1}]}});
  await assert.rejects(runGatewayScopedRepair({...state.config,repairWorkerOnCompileFailure:true}),/invalid_gateway_worker_repair/);
  assert.equal(state.requests.length,2);
  assert.equal(state.ledger.total(),10);
});

test('each candidate repair round validates windows against its newly verified source', async () => {
  const candidate=initialCandidate(['header\nbad\n','fixed']);
  const state=setup({answer:(request,call)=>{
    const line=call===1?2:3,search=call===1?'bad\n':'still bad\n';
    assert.equal(request.prompt.editableFiles[0].content,`${line}|${search}`);
    assert.equal(request.prompt.editableFiles[0].lineCount,line);
    return response(JSON.stringify({edits:[{path:'first.js',startLine:line,search,
      replace:call===1?'extra\nstill bad\n':'fixed\n'}]}));
  },verify:(files,{phase})=>{
    if(files[0].content==='header\nextra\nfixed\n')return{valid:true,passed:true,assertions:2};
    const line=phase==='initial'?2:3;
    return{valid:true,passed:false,assertions:2,workerRepair:{path:'first.js',feedback:'fix the remaining line',sourceWindows:[{startLine:line,endLine:line}]}};
  }});
  const result=await runGatewayScopedRepair({...state.config,workerRepairSource:'candidate',repairWorkerOnTestFailure:true,
    maxWorkerRepairRounds:2,resumeInitialCandidate:candidate});
  assert.equal(result.passed,true);
  assert.equal(result.files[0].content,'header\nextra\nfixed\n');
  assert.equal(state.requests.length,2);
  assert.equal(state.ledger.total(),10);
});

test('required compiler evidence rejects a runtime-only success after settling workers', async () => {
  const state = setup();
  await assert.rejects(runGatewayScopedRepair({ ...state.config, requireCompilerVerification: true }), /gateway_verification_incomplete/);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
});

test('required compiler evidence survives scoped verification and compile-failure fallback', async () => {
  const state = setup({ verify: (_files, { phase }) => phase === 'initial'
    ? { kind: 'compile-failed', valid: true, passed: false, assertions: 0 }
    : { valid: true, assertions: 2, passed: true, compilerPassed: true } });
  const result = await runGatewayScopedRepair({ ...state.config, requireCompilerVerification: true });
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 15);
  assert.equal(result.verifications[0].compilerPassed, false);
  assert.equal(result.verifications[1].compilerPassed, true);
});

test('malformed or contradictory compiler evidence never buys a fallback', async () => {
  for (const compilerPassed of [null, 'true', false]) {
    const state = setup({ verify: () => ({ valid: true, assertions: 2, passed: true, compilerPassed }) });
    await assert.rejects(runGatewayScopedRepair({ ...state.config, requireCompilerVerification: true }), /gateway_verification_incomplete/);
    assert.equal(state.requests.length, 2);
  }
});

test('required compiler verification preserves one targeted compiler repair', async () => {
  const state = workerRepairSetup(), verify = state.config.verify;
  state.config.verify = async (...args) => {
    const result = await verify(...args);
    return result.passed ? { ...result, compilerPassed: true } : result;
  };
  const result = await runGatewayScopedRepair({ ...state.config, requireCompilerVerification: true, repairWorkerOnCompileFailure: true });
  assert.equal(result.passed, true);
  assert.equal(state.requests.length, 3);
  assert.equal(result.costMicros, 15);
  assert.deepEqual(result.verifications.map(v => v.compilerPassed), [false, true]);
});

test('compiler evidence is read once when normalizing a verifier result', () => {
  let reads = 0;
  const outcome = verificationOutcome({ valid: true, passed: true, assertions: 2,
    get compilerPassed() { return ++reads === 1; } }, 2, { requireCompilerVerification: true });
  assert.equal(outcome.compilerPassed, true);
  assert.equal(reads, 1);
});

test('combined indentation and relocation accepts worker edits without a fallback call', async () => {
  const state = setup({ answer: ({ prompt }) => response(JSON.stringify({ edits: [{
    path: prompt.editableFiles[0].path, startLine: 1, search: 'broken', replace: 'fixed',
  }] })), verify: files => ({ valid: true, assertions: 2, passed: files[0].content === '  fixed\nkeep' && files[1].content === 'keep\nfixed' }) });
  state.config.originals[0].content = '  broken\nkeep';
  state.config.originals[1].content = 'keep\nbroken';
  state.config.expectedDigests = Object.fromEntries(state.config.originals.map(file => [file.path, hash(file.content)]));
  const result = await runGatewayScopedRepair({ ...state.config, completeLineIndentation: true, relocateUniqueSearch: true });
  assert.equal(result.passed, true);
  assert.equal(state.requests.length, 2);
  assert.equal(result.costMicros, 10);
  assert.deepEqual(result.admissions.map(row => row.completedLineIndentations), [1, 0]);
});

test('null effort omits the field from draft and fallback wire requests', async () => {
  const state = setup({answer: () => response(JSON.stringify({edits: []})),
    verify: () => ({valid: true, assertions: 2, passed: false})});
  const result = await runGatewayScopedRepair({...state.config, reasoningEffort: null});
  assert.equal(result.passed, false);
  assert.equal(state.requests.length, 3);
  assert.ok(state.requests.every(request => !Object.hasOwn(request.body, 'reasoning_effort')));
  assert.equal(state.ledger.total(), 15);
});

test('worker null overrides global effort while unspecified workers and fallback inherit it', async () => {
  const state = setup({answer: () => response(JSON.stringify({edits: []})),
    verify: () => ({valid: true, assertions: 2, passed: false})});
  state.config.workers[0].reasoningEffort = null;
  await runGatewayScopedRepair({...state.config, reasoningEffort: 'high'});
  assert.equal(Object.hasOwn(state.requests[0].body, 'reasoning_effort'), false);
  assert.deepEqual(state.requests.slice(1).map(request => request.body.reasoning_effort), ['high', 'high']);
});

test('null repair override removes inherited effort without changing initial requests', async () => {
  const state = workerRepairSetup();
  const result = await runGatewayScopedRepair({...state.config, reasoningEffort: 'high',
    workerRepairModel: 'example/strong', workerRepairReasoningEffort: null, repairWorkerOnCompileFailure: true});
  assert.equal(result.passed, true);
  assert.deepEqual(state.requests.slice(0, 2).map(request => request.body.reasoning_effort), ['high', 'high']);
  assert.equal(state.requests.length, 3);
  assert.equal(state.requests[2].body.model, 'example/strong');
  assert.equal(Object.hasOwn(state.requests[2].body, 'reasoning_effort'), false);
  assert.equal(state.ledger.total(), 15);
});

test('initial-only mode returns a verified failed draft without a fallback call', async () => {
  const state = setup({verify: () => ({valid: true, passed: false, assertions: 2, compilerPassed: true})});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true, requireCompilerVerification: true});
  assert.equal(result.passed, false);
  assert.equal(result.files, null);
  assert.deepEqual(result.failedCandidate.files, state.config.originals.map(file => ({...file, content: 'fixed'})));
  assert.equal(result.failedCandidate.verification.passed, false);
  assert.equal(result.failedCandidate.verification.compilerPassed, true);
  assert.equal(state.requests.length, 2);
  assert.ok(state.requests.every(row => row.body.model === 'example/cheap'));
  assert.equal(result.costMicros, 10);
  assert.equal(state.ledger.total(), 10);
});

test('initial-only mode retains compiler-rejected source but not unadmitted output', async () => {
  const compiled = setup({verify: () => ({valid: true, passed: false, assertions: 0, compilerPassed: false, kind: 'compile-failed'})});
  const rejected = await runGatewayScopedRepair({...compiled.config, initialOnly: true, requireCompilerVerification: true});
  assert.equal(rejected.failedCandidate.verification.kind, 'compile-failed');
  assert.equal(rejected.failedCandidate.files.length, 2);
  const invalid = setup({answer: () => response('{"edits":[{"path":"outside.js","startLine":1,"search":"broken","replace":"fixed"}]}')});
  const result = await runGatewayScopedRepair({...invalid.config, initialOnly: true});
  assert.equal(result.failedCandidate, undefined);
  assert.equal(invalid.checked.length, 0);
  assert.equal(invalid.requests.length, 2);
});

test('initial-only mode preserves passing output and rejects incomplete verification', async () => {
  const passed = setup();
  const result = await runGatewayScopedRepair({...passed.config, initialOnly: true});
  assert.equal(result.passed, true);
  assert.equal(result.failedCandidate, undefined);
  const invalid = setup({verify: () => ({valid: true, passed: false, assertions: 1})});
  await assert.rejects(runGatewayScopedRepair({...invalid.config, initialOnly: true}), /gateway_verification_incomplete/);
  assert.equal(invalid.requests.length, 2);
  const invalidOption = setup();
  await assert.rejects(runGatewayScopedRepair({...invalidOption.config, initialOnly: 'true'}), /invalid_gateway_repair/);
  assert.equal(invalidOption.requests.length, 0);
});

test('initial-only handoff pairs the final failed worker repair with its own verdict', async () => {
  const state = setup({answer: (request, call) => response(JSON.stringify({edits:
    request.prompt.editableFiles.map(file => edit(file.path, call === 3 ? 'last-failed' : 'draft'))})),
  verify: (_, {phase}) => ({valid: true, passed: false, compilerPassed: true, assertions: 2,
    ...(phase === 'initial' ? {workerRepair: {path: 'first.js', feedback: 'Repair this draft.'}} : {})})});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true, repairWorkerOnTestFailure: true});
  assert.equal(state.requests.length, 3);
  assert.equal(result.failedCandidate.files[0].content, 'last-failed');
  assert.equal(result.failedCandidate.files[1].content, 'draft');
  assert.equal(result.failedCandidate.verification.phase, 'worker-repair');
  assert.equal(result.failedCandidate.verification.passed, false);
});

test('initial-only mode does not prepare an unused fallback request', async () => {
  const state = setup();
  const transport = state.config.transport;
  state.config.transport = {...transport, prepare(body) {
    assert.notEqual(body.model, 'example/strong', 'unused fallback must not constrain the initial request');
    return transport.prepare(body);
  }};
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true});
  assert.equal(result.passed, true);
  assert.equal(state.requests.length, 2);
});


test('original comparison option requires candidate repair and a boolean before dispatch', async () => {
  for (const options of [{workerRepairOriginalContext: true}, {workerRepairSource: 'candidate', workerRepairOriginalContext: 'true'}]) {
    const state = setup();
    await assert.rejects(runGatewayScopedRepair({...state.config, ...options}), /invalid_gateway_repair/);
    assert.equal(state.requests.length, 0);
    assert.equal(state.ledger.attempts.length, 0);
  }
});

test('disabled original comparison preserves candidate repair wire bodies', async () => {
  const bodies = [];
  for (const option of [{}, {workerRepairOriginalContext: false}]) {
    const state = setup({answer: ({prompt}, call) => response(JSON.stringify({edits: call === 3 ? []
      : [edit(prompt.editableFiles[0].path)]})),
    verify: (_, {phase}) => ({valid: true, assertions: 2, passed: phase === 'worker-repair',
      ...(phase === 'initial' ? {workerRepair: {path: 'first.js', feedback: 'check original behavior'}} : {})})});
    await runGatewayScopedRepair({...state.config, workerRepairSource: 'candidate', repairWorkerOnTestFailure: true, ...option});
    bodies.push(state.requests.map(request => request.body));
  }
  assert.deepEqual(bodies[0], bodies[1]);
});

test('read-only original comparison cannot make an original anchor valid in the candidate', async () => {
  const state = setup({answer: ({prompt}, call) => response(JSON.stringify({edits: [
    call === 3 ? {path: 'first.js', startLine: 1, search: 'broken', replace: 'fixed'}
      : edit(prompt.editableFiles[0].path, call === 1 ? 'changed' : 'fixed'),
  ]})), verify: (_, {phase}) => ({valid: true, assertions: 2, passed: false,
    ...(phase === 'initial' ? {workerRepair: {path: 'first.js', feedback: 'preserve the original API'}} : {})})});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true, workerRepairSource: 'candidate',
    workerRepairOriginalContext: true, repairWorkerOnTestFailure: true});
  assert.equal(state.requests.length, 3);
  assert.equal(result.passed, false);
  assert.equal(result.admissions.at(-1).status, 'rejected');
  assert.equal(state.checked.length, 1);
});

for (const limitedBy of ['comparison', 'transport']) test(`original comparison ${limitedBy} limit rejects before a repair reservation`, async () => {
  const size = limitedBy === 'comparison' ? 40000 : 1000;
  const state = setup({verify: () => ({valid: true, assertions: 2, passed: false,
    workerRepair: {path: 'first.js', feedback: 'preserve existing behavior'}})});
  state.config.originals[0].content = limitedBy === 'comparison' ? 'a\n' + 'x'.repeat(size) : 'a'.repeat(size);
  state.config.expectedDigests['first.js'] = hash(state.config.originals[0].content);
  const files = [{path: 'first.js', content: limitedBy === 'comparison' ? 'b\n' + 'x'.repeat(size) : 'b'.repeat(size)}, {path: 'second.js', content: 'broken'}];
  if (limitedBy === 'transport') state.config.transport = createGatewayTransport({
    baseUrl: 'https://router.example', apiKey: 'fake-key', maxRequestBytes: 3000,
    fetcher: () => assert.fail('oversized repair must not dispatch'),
  });
  await assert.rejects(runGatewayScopedRepair({...state.config, initialOnly: true, workerRepairSource: 'candidate',
    workerRepairOriginalContext: true, repairWorkerOnTestFailure: true,
    resumeInitialCandidate: {files, expectedDigests: Object.fromEntries(files.map(file => [file.path, hash(file.content)]))}}),
  limitedBy === 'comparison' ? /gateway_worker_original_context_too_large/ : /gateway_group_preflight_failed/);
  assert.equal(state.requests.length, 0);
  assert.equal(state.ledger.attempts.length, 0);
});

test('standalone preflight binds all static requests without dispatch, verification or reservation', async () => {
  const state = setup();
  const result = await preflightGatewayScopedRepair(state.config);
  assert.equal(result.costBasis, 'gateway_client_estimate');
  assert.deepEqual(result.requests.map(({phase, id, model, reservationMicros}) => ({phase, id, model, reservationMicros})), [
    {phase: 'initial', id: 'worker-0', model: 'example/cheap', reservationMicros: 100},
    {phase: 'initial', id: 'worker-1', model: 'example/cheap', reservationMicros: 100},
    {phase: 'fallback', id: 'fusion-fallback', model: 'example/strong', reservationMicros: 100},
  ]);
  for (const request of result.requests) assert.match(request.requestSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.checked, []);
  assert.deepEqual(state.ledger.attempts, []);
  await runGatewayScopedRepair(state.config);
  assert.deepEqual(state.ledger.attempts.map(attempt => attempt.gateway.requestSha256),
    result.requests.filter(request => request.phase === 'initial').map(request => request.requestSha256));
});

test('standalone preflight rejects a bad later worker and static fallback before spending', async () => {
  for (const mutate of [
    config => { config.workers[1].model = 'example/unpriced'; },
    config => { config.workers[1].sourceWindows = [{startLine: 0, endLine: 1}]; },
    config => { config.workers[1].id = 'invalid worker'; },
    config => { config.workers[1].reasoningEffort = 'invalid'; },
    config => { config.fallbackModel = 'example/unpriced'; },
    config => { config.pricing.quote = () => NaN; },
  ]) {
    const state = setup();
    mutate(state.config);
    await assert.rejects(preflightGatewayScopedRepair(state.config));
    assert.deepEqual(state.requests, []);
    assert.deepEqual(state.checked, []);
    assert.deepEqual(state.ledger.attempts, []);
  }
});

test('standalone preflight includes overridden repair requests and excludes disabled fallback', async () => {
  const state = setup();
  const result = await preflightGatewayScopedRepair({...state.config, initialOnly: true,
    workerRepairModel: 'example/strong', workerRepairReasoningEffort: 'high'});
  assert.deepEqual(result.requests.map(({phase, model}) => ({phase, model})), [
    {phase: 'initial', model: 'example/cheap'}, {phase: 'initial', model: 'example/cheap'},
    {phase: 'repair', model: 'example/strong'}, {phase: 'repair', model: 'example/strong'},
  ]);
  assert.notEqual(result.requests[0].requestSha256, result.requests[2].requestSha256);
  assert.deepEqual(state.ledger.attempts, []);
});

test('standalone preflight rejects an aborted workflow without touching its ledger', async () => {
  const state = setup();
  await assert.rejects(preflightGatewayScopedRepair({...state.config, signal: AbortSignal.abort(new Error('stopped'))}), /stopped/);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.checked, []);
  assert.deepEqual(state.ledger.attempts, []);
});


test('standalone preflight rejects a group whose individually valid quotes overflow', async () => {
  const state = setup();
  state.config.pricing.quote = () => Number.MAX_SAFE_INTEGER;
  await assert.rejects(preflightGatewayScopedRepair(state.config), /gateway_group_preflight_failed/);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.checked, []);
  assert.deepEqual(state.ledger.attempts, []);
});


test('standalone preflight binds the joint request without dispatching or reserving', async () => {
  const state = setup();
  const config = {...state.config, initialStrategy: 'joint', initialOnly: true};
  const preflight = await preflightGatewayScopedRepair(config);
  assert.deepEqual(preflight.requests.map(({phase, id, model}) => ({phase, id, model})), [
    {phase: 'initial', id: 'fusion-joint', model: 'example/cheap'},
  ]);
  assert.deepEqual(state.requests, []);
  assert.deepEqual(state.checked, []);
  assert.deepEqual(state.ledger.attempts, []);
  const result = await runGatewayScopedRepair(config);
  assert.equal(result.passed, true);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.attempts[0].gateway.requestSha256, preflight.requests[0].requestSha256);
  assert.deepEqual(state.requests[0].prompt.editableFiles.map(file => file.path), state.config.task.editPaths);
});


test('scoped cascade distinguishes passing compilation from rejected tests', async () => {
  for (const tests of [
    {valid: true, passed: false, assertions: 2, compilerPassed: true},
    {kind: 'runtime-failed', valid: true, passed: false, assertions: 0, compilerPassed: true},
  ]) {
    const state = setup({verify: () => tests});
    const result = await runGatewayScopedRepair({...state.config, initialOnly: true, requireCompilerVerification: true});
    assert.equal(result.passed, false);
    assert.equal(result.files, null);
    assert.equal(result.steps.length, 1);
    assert.equal(result.steps[0].compilerPassed, true);
    assert.equal(result.steps[0].runtimePassed, false);
    assert.equal(result.costMicros, 10);
    assert.equal(state.requests.length, 2);
  }
});

test('failed scoped compilation still reports a failed compiler step', async () => {
  const state = setup({verify: () => ({kind: 'compile-failed', valid: true, passed: false, assertions: 0, compilerPassed: false})});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true, requireCompilerVerification: true});
  assert.equal(result.steps[0].compilerPassed, false);
  assert.equal(result.steps[0].runtimePassed, false);
  assert.equal(result.files, null);
});

test('a rejected repair batch cannot inherit a previous candidate compiler verdict', async () => {
  const state = setup({answer: (request, call) => call === 3 ? response('{"edits":[{"path":"foreign.js","startLine":1,"search":"broken","replace":"fixed"}]}')
    : response(JSON.stringify({edits: request.prompt.editableFiles.map(file => edit(file.path))})),
    verify: () => ({valid: true, passed: false, assertions: 2, compilerPassed: true,
      workerRepair: {path: 'first.js', feedback: 'repair the failing assertion'}})});
  const result = await runGatewayScopedRepair({...state.config, initialOnly: true, requireCompilerVerification: true,
    repairWorkerOnTestFailure: true});
  assert.equal(result.files, null);
  assert.equal(result.passed, false);
  assert.equal(state.checked.length, 1);
  assert.equal(result.steps[0].compilerPassed, false);
  assert.equal(state.requests.length, 3);
});
