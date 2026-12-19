import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdtemp, mkdir, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import test from 'node:test';
import {runScopedRepairFromConfig, scopedRepairArguments} from '../scripts/fusion-scoped-repair-cli.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/fusion-scoped-repair-cli.mjs', import.meta.url));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const writeJson = (path, value) => writeFile(path, JSON.stringify(value));
const price = {inputMicrosPerMillion: 1000000, outputMicrosPerMillion: 2000000,
  cachedInputMicrosPerMillion: null, cacheWriteInputMicrosPerMillion: null,
  cacheWrite5mInputMicrosPerMillion: null, cacheWrite1hInputMicrosPerMillion: null,
  effectiveAt: '2026-12-17', source: 'https://provider.example/pricing', maxInputTokens: 10000,
  maxRequestInputTokens: null, defaultMaxOutputTokens: 64, inputTokenOverhead: 0, longContext: null};
const catalog = {version: 'clawrouter.client-catalog.v1', observedAt: '2026-12-17T00:00:00Z',
  scope: {authType: 'proxy_key'}, providers: [{id: 'example', allowed: true, executable: true,
    models: ['cheap', 'strong'].map(upstream => ({id: 'example/' + upstream, upstream, pricing_ref: upstream, pricing: price})),
    routes: [{endpoint: 'chat', methods: ['POST'], requestFormat: 'openai.chat_completions', responseFormat: 'openai.chat_completions'}],
    offers: ['cheap', 'strong'].map(model => ({modelId: 'example/' + model, endpoint: 'chat', route: '/v1/chat/completions',
      routeKind: 'unified', transport: 'http', eligible: true}))}]};
const verifier = `export async function verify(files, {signal, expectedTests}) {
  signal?.throwIfAborted();
  return {valid: true, passed: files.every(file => file.content === 'fixed\\n'), assertions: expectedTests};
}`;

async function fixture(t, verifySource = verifier) {
  const root = await mkdtemp(join(tmpdir(), 'fusion-scoped-cli-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'repo'));
  for (const path of ['a.txt', 'b.txt']) await writeFile(join(root, 'repo', path), 'broken\n');
  await writeFile(join(root, 'verify.mjs'), verifySource);
  const config = {version: 1, root: './repo', files: ['a.txt', 'b.txt'], instruction: 'Replace broken with fixed in both files.',
    workers: ['a.txt', 'b.txt'].map((path, i) => ({id: 'worker-' + i, path, model: 'example/cheap'})),
    fallbackModel: 'example/strong', expectedTests: 2, verifierModule: './verify.mjs',
    budget: {trialBudgetMicros: 100000, campaignBudgetMicros: 100100, priorCostMicros: 100},
    options: {maxCompletionTokens: 32}};
  const configPath = join(root, 'job.json'), catalogPath = join(root, 'catalog.json'), outputDirectory = join(root, 'result');
  await writeJson(configPath, config); await writeJson(catalogPath, catalog);
  return {root, config, configPath, catalogPath, outputDirectory, baseUrl: 'https://router.example', apiKey: 'private-test-key'};
}

function response(body, changes = {}) {
  const prompt = JSON.parse(body.messages[1].content);
  return {model: body.model.split('/')[1], service_tier: 'default',
    choices: [{finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify({edits: prompt.editableFiles
      .map(file => ({path: file.path, startLine: 1, search: 'broken\n', replace: 'fixed\n'}))})}}],
    usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15}, ...changes};
}

const fetcher = async (_, options) => Response.json(response(JSON.parse(options.body)), {
  headers: {'x-clawrouter-upstream-provider': 'example'}});

for (const rounds of [undefined, 1, 2, 3]) test('CLI bounds successive worker repairs at ' + (rounds ?? 'default'), async t => {
  const f = await fixture(t, [
    'export function verify(files, {expectedTests}) {',
    '  const missing = files.find(file => file.content.trim() !== "gold");',
    '  return {valid: true, compilerPassed: true, passed: !missing, assertions: expectedTests,',
    '    ...(missing ? {workerRepair: {path: missing.path, feedback: "Change the current file to gold."}} : {})};',
    '}',
  ].join('\n'));
  Object.assign(f.config.options, {initialOnly: true, workerRepairSource: 'candidate',
    requireCompilerVerification: true, repairWorkerOnTestFailure: true, maxWorkerRepairs: 1,
    ...(rounds === undefined ? {} : {maxWorkerRepairRounds: rounds})});
  f.config.workers[0].maxCompletionTokens = 16;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), payload = response(body);
    const [editable] = JSON.parse(body.messages[1].content).editableFiles;
    assert.equal(body.max_completion_tokens, editable.path === 'a.txt' ? 16 : 32);
    if (++calls > 2) {
      const file = JSON.parse(body.messages[1].content).editableFiles[0];
      payload.choices[0].message.content = JSON.stringify({edits: [
        {path: file.path, startLine: 1, search: 'fixed\n', replace: 'gold\n'},
      ]});
    }
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  const passes = (rounds ?? 1) >= 2;
  assert.equal(summary.passed, passes);
  assert.equal(calls, passes ? 4 : 3);
  assert.equal(summary.attempts, calls);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.verifications.map(row => row.phase),
    passes ? ['initial', 'worker-repair', 'worker-repair-2'] : ['initial', 'worker-repair']);
  if (passes) assert.deepEqual(result.files.map(file => file.content), ['gold\n', 'gold\n']);
  assert.equal(await readFile(join(f.root, 'repo/a.txt'), 'utf8'), 'broken\n');
});

test('CLI rejects invalid repair-round limits before output or spending', async t => {
  for (const maxWorkerRepairRounds of [0, 4, 1.5, '2', null]) {
    const f = await fixture(t);
    f.config.options.maxWorkerRepairRounds = maxWorkerRepairRounds;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('no dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('CLI resumes two repair rounds without regenerating initial workers', async t => {
  const f = await retainedResumeFixture(t);
  Object.assign(f.config.options, {maxWorkerRepairRounds: 2, maxWorkerRepairs: 1,
    requireCompilerVerification: true, repairWorkerOnTestFailure: true});
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), [
    'export function verify(files, {expectedTests}) {',
    '  const missing = files.find(file => file.content.trim() !== "gold");',
    '  return {valid: true, compilerPassed: true, passed: !missing, assertions: expectedTests,',
    '    ...(missing ? {workerRepair: {path: missing.path, feedback: "Change the current file to gold."}} : {})};',
    '}',
  ].join('\n'));
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    calls++;
    const body = JSON.parse(options.body), payload = response(body);
    const file = JSON.parse(body.messages[1].content).editableFiles[0];
    payload.choices[0].message.content = JSON.stringify({edits: [
      {path: file.path, startLine: 1, search: 'fixed\n', replace: 'gold\n'},
    ]});
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.resumed, true);
  assert.equal(calls, 2);
  assert.equal(summary.attempts, 2);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.files.map(file => file.content), ['gold\n', 'gold\n']);
  assert.deepEqual(result.verifications.map(row => row.phase), ['initial', 'worker-repair', 'worker-repair-2']);
});

test('CLI forwards original context to candidate repairs without changing source files', async t => {
  const f = await fixture(t, `export function verify(files, {phase, expectedTests}) {
    return {valid: true, assertions: expectedTests, passed: phase === 'worker-repair',
      ...(phase === 'initial' ? {workerRepair: {path: 'a.txt', feedback: 'preserve original behavior'}} : {})};
  }`);
  Object.assign(f.config.options, {workerRepairSource: 'candidate', workerRepairOriginalContext: true,
    repairWorkerOnTestFailure: true});
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), payload = response(body);
    if (++calls === 3) {
      const originals = JSON.parse(body.messages[2].content).readOnlyOriginalFiles;
      assert.equal(originals.length, 1);
      assert.match(originals[0].content, /broken/);
      assert.doesNotMatch(originals[0].content, /fixed/);
      payload.choices[0].message.content = '{"edits":[]}';
    }
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(calls, 3);
  assert.equal(await readFile(join(f.root, 'repo', 'a.txt'), 'utf8'), 'broken\n');
});

test('CLI rejects invalid original comparison options before dispatch', async t => {
  for (const options of [{workerRepairOriginalContext: true}, {workerRepairOriginalContext: 'true'}]) {
    const f = await fixture(t);
    Object.assign(f.config.options, options);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
  }
});

test('CLI verifies completed workers before spending on a truncated peer fallback', async t => {
  const f = await fixture(t, `export function verify(files, {expectedTests}) {
    return {valid: true, assertions: expectedTests,
      passed: files[0].content === 'kept\\n' && files[1].content === 'fixed\\n'};
  }`);
  await writeFile(join(f.root, 'repo', 'a.txt'), 'kept\n');
  f.config.options.verifyCompletedWorkersOnTruncation = true;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    calls++;
    const body = JSON.parse(options.body);
    const payload = response(body);
    if (JSON.parse(body.messages[1].content).editableFiles[0].path === 'a.txt') {
      payload.usage.completion_tokens_details = {reasoning_tokens: 5};
      payload.choices = [{finish_reason: 'length', message: {role: 'assistant', content: ''}}];
    }
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(calls, 2);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.files.map(file => file.content), ['kept\n', 'fixed\n']);
  assert.deepEqual(result.verifications[0].omittedWorkerIds, ['worker-0']);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, 2);
  assert.deepEqual(ledger.attempts.find(attempt => attempt.gateway.workerId === 'worker-0').gateway.truncation,
    {maxCompletionTokens: 32, completionTokens: 5, reasoningTokens: 5});
  assert.equal(summary.costMicros, ledger.attempts.reduce((sum, attempt) => sum + attempt.costMicros, 0));
  assert.equal(await readFile(join(f.root, 'repo', 'b.txt'), 'utf8'), 'broken\n');
});

test('CLI rejects a non-boolean completed worker verification option before calling a model', async t => {
  const f = await fixture(t);
  f.config.options.verifyCompletedWorkersOnTruncation = 'true';
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected model call')}),
    /invalid_scoped_config/);
});

test('CLI joint initial strategy sends one whole-task draft and preserves source files', async t => {
  const f = await fixture(t), requests = [];
  f.config.options.initialStrategy = 'joint';
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body); requests.push(body);
    return Response.json(response(body), {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, 'example/cheap');
  assert.deepEqual(JSON.parse(requests[0].messages[1].content).editableFiles.map(file => file.path), ['a.txt', 'b.txt']);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 1);
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), 'broken\n');
});

test('CLI rejects invalid and unsupported joint discovery before dispatch', async t => {
  for (const strategy of ['invalid', true, 'joint']) {
    const f = await fixture(t);
    f.config.options.initialStrategy = strategy;
    if (strategy === 'joint') discover(f.config);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
  }

});

function discover(config, changes = {}) {
  delete config.workers;
  config.discovery = {model: 'example/cheap', workerModel: 'example/cheap', maxTurns: 3, maxCompletionTokens: 32,
    modelInput: {instanceId: 'example__repo-1', repository: 'example/repo', baseCommit: 'a'.repeat(40),
      issues: [{number: 1, title: 'Fix both values', body: config.instruction}]}, ...changes};
}

const discovered = {action: 'select', editPaths: ['a.txt', 'b.txt'], readOnlyPaths: [], selectors: ['a.txt', 'b.txt']};
function discoveryResponse(action) {
  return Response.json({model: 'cheap', choices: [{finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify(action)}}],
    usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15}}, {headers: {'x-clawrouter-upstream-provider': 'example'}});
}

test('discovers a repair scope from a larger inventory and charges every stage once', async t => {
  const f = await fixture(t);
  for (let i = 0; i < 8; i++) {
    const name = `context-${i}.txt`;
    await writeFile(join(f.root, 'repo', name), 'keep\n');
    f.config.files.push(name);
  }
  discover(f.config, {readOnlyPaths: f.config.files.slice(2)});
  await writeJson(f.configPath, f.config);
  const actions = [{action: 'list'}, {action: 'read', selectors: ['a.txt', 'b.txt']}, discovered];
  const requests = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    const body = JSON.parse(options.body);
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    assert.ok(ledger.attempts.some(row => row.costMicros === null && row.reservationMicros > 0));
    requests.push(body);
    return body.response_format.type === 'json_object' ? discoveryResponse(actions.shift()) : fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.costMicros, 100);
  assert.equal(summary.discoveryCostMicros, 60);
  assert.equal(summary.spentOrReservedMicros, 200);
  assert.deepEqual(summary.discoveredFiles, ['a.txt', 'b.txt']);
  assert.equal(requests.length, 5);
  assert.deepEqual(requests.map(r => r.response_format.type), ['json_object', 'json_object', 'json_object', 'json_schema', 'json_schema']);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 5);
  const selection = await json(join(f.outputDirectory, 'discovery.json'));
  assert.equal(selection.discovery.closed, true);
  assert.equal(selection.fitTranscriptBudget, true);
  assert.equal(selection.binding.sourceRevision, 'a'.repeat(40));
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(Object.keys(result.sourceDigests), ['a.txt', 'b.txt']);
  assert.deepEqual(result.files.map(file => file.content), ['fixed\n', 'fixed\n']);
  assert.equal(Object.keys((await json(join(f.outputDirectory, 'inputs.json'))).sourceDigests).length, 10);
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), path.startsWith('context') ? 'keep\n' : 'broken\n');
  assert.ok(!(await readFile(join(f.outputDirectory, 'discovery.json'), 'utf8')).includes(f.apiKey));
  assert.ok(!(await readFile(join(f.outputDirectory, 'discovery.json'), 'utf8')).includes('broken'));
});

test('discovery configuration errors fail before model calls', async t => {
  for (const change of [config => { delete config.discovery.workerModel; },
    config => { config.discovery.modelInput.baseCommit = 'invalid'; },
    config => { config.discovery.readOnlyPaths = ['outside.txt']; },
    config => { config.discovery.maxTurns = 0; },
    config => { config.discovery.fitTranscriptBudget = 'yes'; },
    config => { config.discovery.caseSensitiveSearch = 'false'; },
    config => { config.discovery.splitSelectionWindows = 'true'; },
    config => { config.discovery.finalSelectionMenu = 'true'; },
    config => { config.options.maxCompletionTokens = 0; },
    config => { config.options.deadlineMs = 0; },
    config => { config.workers = []; },
    config => { config.files = {}; }]) {
    const f = await fixture(t);
    discover(f.config);
    change(f.config);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected model call')}), /invalid_scoped_config/);
  }
});

test('discovery can retain legacy transcript sizing explicitly', async t => {
  const f = await fixture(t);
  discover(f.config, {maxTurns: 1, fitTranscriptBudget: false});
  await writeJson(f.configPath, f.config);
  await runScopedRepairFromConfig({...f, fetcher: (url, options) =>
    JSON.parse(options.body).response_format.type === 'json_object' ? discoveryResponse(discovered) : fetcher(url, options)});
  assert.equal((await json(join(f.outputDirectory, 'discovery.json'))).fitTranscriptBudget, undefined);
});

test('CLI discovery exposes case-insensitive search without changing source text', async t => {
  for (const caseSensitiveSearch of [undefined, true, false]) {
    const f = await fixture(t);
    discover(f.config, {maxTurns: 2, ...(caseSensitiveSearch === undefined ? {} : {caseSensitiveSearch})});
    await writeJson(f.configPath, f.config);
    let calls = 0;
    const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
      const body = JSON.parse(options.body);
      if (body.response_format.type !== 'json_object') return fetcher(url, options);
      if (++calls === 1) return discoveryResponse({action: 'search', query: 'BROKEN', mode: 'lines'});
      const result = JSON.parse(body.messages.at(-2).content);
      assert.equal(result.matches.length, caseSensitiveSearch === false ? 2 : 0);
      if (caseSensitiveSearch === false) assert.equal(result.matches[0].content, 'broken');
      return discoveryResponse(discovered);
    }});
    assert.equal(summary.passed, true);
    assert.equal(await readFile(join(f.root, 'repo', 'a.txt'), 'utf8'), 'broken\n');
  }
});

test('CLI optionally splits long selections within the same accounted discovery call', async t => {
  for (const splitSelectionWindows of [undefined, false, true]) {
    const f = await fixture(t);
    await writeFile(join(f.root, 'repo', 'context.txt'), 'reference\n'.repeat(450));
    f.config.files.push('context.txt');
    discover(f.config, {maxTurns: 1, readOnlyPaths: ['context.txt'],
      ...(splitSelectionWindows === undefined ? {} : {splitSelectionWindows})});
    await writeJson(f.configPath, f.config);
    let calls = 0;
    const run = runScopedRepairFromConfig({...f, fetcher: (url, options) => {
      calls++;
      if (JSON.parse(options.body).response_format.type !== 'json_object') return fetcher(url, options);
      return discoveryResponse({...discovered, readOnlyPaths: ['context.txt'],
        selectors: [...discovered.selectors, 'context.txt:1-450']});
    }});
    if (splitSelectionWindows === true) {
      assert.equal((await run).passed, true);
      const selection = await json(join(f.outputDirectory, 'discovery.json'));
      assert.equal(selection.discovery.splitSelectionWindows, true);
      assert.equal(calls, 3);
    } else {
      await assert.rejects(run, /scoped_repair_failed/);
      const failure = await json(join(f.outputDirectory, 'discovery-failure.json'));
      assert.equal(failure.toolErrors[0].code, 'invalid_discovery_selectors');
      assert.equal(calls, 1);
    }
    assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, calls);
    assert.equal(await readFile(join(f.root, 'repo', 'context.txt'), 'utf8'), 'reference\n'.repeat(450));
  }
});

test('rejected read-only selection stops without repair and retains discovery costs', async t => {
  const f = await fixture(t);
  discover(f.config, {readOnlyPaths: ['a.txt'], maxTurns: 1});
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => {
    calls++;
    return discoveryResponse(discovered);
  }}), /scoped_repair_failed/);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts[0].costMicros, 20);
  assert.equal(ledger.blocked, false);
  const failure = await json(join(f.outputDirectory, 'discovery-failure.json'));
  assert.equal(failure.toolErrors[0].code, 'discovery_readonly_path');
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('discovery cannot bypass the shared repair budget', async t => {
  const f = await fixture(t);
  discover(f.config, {maxTurns: 1});
  f.config.options.maxCompletionTokens = 20000;
  f.config.budget.trialBudgetMicros = 30000;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => {
    calls++;
    return discoveryResponse(discovered);
  }}), /scoped_repair_failed/);
  assert.equal(calls, 1);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 1);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('cumulative discovery and repair budget blocks dispatch above the job limit', async t => {
  const control = await fixture(t);
  discover(control.config, {maxTurns: 1});
  control.config.options.maxCompletionTokens = 64;
  await writeJson(control.configPath, control.config);
  const respond = (url, options) => JSON.parse(options.body).response_format.type === 'json_object'
    ? discoveryResponse(discovered) : fetcher(url, options);
  await runScopedRepairFromConfig({...control, fetcher: respond});
  const initial = await json(join(control.outputDirectory, 'ledger.json'));
  const repairBound = initial.attempts.slice(1).reduce((sum, row) => sum + row.reservationMicros, 0);
  assert.ok(repairBound > initial.attempts[0].reservationMicros);

  const f = await fixture(t);
  discover(f.config, {maxTurns: 1});
  f.config.options.maxCompletionTokens = 64;
  f.config.budget.trialBudgetMicros = repairBound;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    calls++;
    return respond(url, options);
  }}), /scoped_repair_failed/);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, false);
  assert.equal(ledger.attempts.reduce((sum, row) => sum + row.costMicros, 0), 20);
  assert.ok(ledger.attempts.slice(1).every(row => row.costMicros === 0 && row.gateway.attempted === false));
});

test('cancellation during discovery prevents repair', async t => {
  const f = await fixture(t), controller = new AbortController();
  discover(f.config, {maxTurns: 1});
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, signal: controller.signal, fetcher: () => {
    calls++;
    controller.abort();
    return discoveryResponse(discovered);
  }}), /scoped_repair_aborted/);
  assert.equal(calls, 1);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('unknown discovery usage keeps its reservation and never starts repair', async t => {
  const f = await fixture(t);
  discover(f.config, {maxTurns: 1});
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => {
    calls++;
    return Response.json({model: 'cheap', choices: [{finish_reason: 'stop', message: {role: 'assistant',
      content: JSON.stringify(discovered)}}], secret: 'private-provider-content'});
  }}), /scoped_repair_failed/);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts[0].costMicros, null);
  assert.ok(ledger.attempts[0].reservationMicros > 0);
  assert.ok(!(await readFile(join(f.outputDirectory, 'failure.json'), 'utf8')).includes('private-provider-content'));
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('discovered workers retain explicit reasoning-effort omission', async t => {
  const f = await fixture(t);
  discover(f.config, {maxTurns: 1});
  f.config.options.reasoningEffort = null;
  await writeJson(f.configPath, f.config);
  let repairs = 0;
  await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body);
    if (body.response_format.type === 'json_object') return discoveryResponse(discovered);
    assert.ok(!Object.hasOwn(body, 'reasoning_effort'));
    repairs++;
    return fetcher(url, options);
  }});
  assert.equal(repairs, 2);
});

test('CLI repairs through ordinary HTTP, persists reservations before dispatch and leaves source unchanged', async t => {
  const f = await fixture(t), requests = [], errors = [];
  const server = createServer(async (request, reply) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      requests.push({url: request.url, authorization: request.headers.authorization, body});
      const ledger = await json(join(f.outputDirectory, 'ledger.json'));
      assert.equal(ledger.attempts.length, 2);
      assert.ok(ledger.attempts.every(row => row.reservationMicros > 0));
      reply.writeHead(200, {'content-type': 'application/json', 'x-clawrouter-upstream-provider': 'example'});
      reply.end(JSON.stringify(response(body)));
    } catch (error) { errors.push(error); reply.writeHead(500); reply.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const {stdout, stderr} = await execute(process.execPath, [cli, '--config', f.configPath, '--catalog', f.catalogPath, '--out', f.outputDirectory],
    {env: {...process.env, CLAWROUTER_API_KEY: f.apiKey, CLAWROUTER_BASE_URL: baseUrl}});
  assert.deepEqual(errors, []); assert.equal(stderr, '');
  const summary = JSON.parse(stdout);
  assert.equal(summary.passed, true); assert.equal(summary.costMicros, 40); assert.equal(summary.spentOrReservedMicros, 140);
  assert.equal(requests.length, 2);
  assert.ok(requests.every(row => row.url === '/v1/chat/completions' && row.authorization === 'Bearer ' + f.apiKey));
  assert.ok(requests.every(row => row.body.model === 'example/cheap'));
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.files.map(file => file.content), ['fixed\n', 'fixed\n']);
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), 'broken\n');
  for (const name of ['ledger.json', 'inputs.json']) {
    const value = await readFile(join(f.outputDirectory, name), 'utf8');
    assert.ok(!value.includes(f.apiKey)); assert.ok(!value.includes('Replace broken')); assert.ok(!value.includes('broken\\n'));
  }
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, false); assert.deepEqual(ledger.attempts.map(row => row.costMicros), [20, 20]);
});

test('unknown usage retains reservations and redacts provider content', async t => {
  const f = await fixture(t);
  const brokenFetch = async (_, options) => Response.json(response(JSON.parse(options.body), {usage: undefined, secret: 'do-not-log-provider-body'}),
    {headers: {'x-clawrouter-upstream-provider': 'example'}});
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: brokenFetch}), /scoped_repair_failed/);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true); assert.equal(ledger.attempts.length, 2);
  assert.ok(ledger.attempts.every(row => row.costMicros === null));
  assert.ok(ledger.spentOrReservedMicros > f.config.budget.priorCostMicros);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
  for (const name of ['ledger.json', 'inputs.json', 'failure.json']) {
    const value = await readFile(join(f.outputDirectory, name), 'utf8');
    assert.ok(!value.includes(f.apiKey)); assert.ok(!value.includes('do-not-log-provider-body'));
  }
});

test('incomplete verification never publishes accepted files or invokes fallback', async t => {
  const f = await fixture(t, 'export const verify = () => ({valid: true, passed: true, assertions: 1});');
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: (...args) => { calls++; return fetcher(...args); }}), /scoped_repair_failed/);
  assert.equal(calls, 2);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).blocked, false);
});

test('complete failed verification exhausts one fallback and publishes no files', async t => {
  const f = await fixture(t, 'export const verify = () => ({valid: true, passed: false, assertions: 2});');
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: (...args) => { calls++; return fetcher(...args); }});
  assert.equal(summary.passed, false); assert.equal(calls, 3); assert.equal(summary.costMicros, 60);
  assert.equal((await json(join(f.outputDirectory, 'result.json'))).files, null);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 3);
});

test('configured read-only context is snapshotted and sent only to selected workers', async t => {
  const f = await fixture(t), requests = [];
  await writeFile(join(f.root, 'repo', 'context.txt'), 'trusted context');
  f.config.contextFiles = ['context.txt'];
  f.config.workers.forEach(worker => { worker.readOnlyPaths = ['context.txt']; });
  await writeJson(f.configPath, f.config);
  await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    requests.push(JSON.parse(JSON.parse(options.body).messages[1].content)); return fetcher(url, options);
  }});
  assert.ok(requests.every(request => request.readOnlyFiles.length === 1
    && request.readOnlyFiles[0].path === 'context.txt' && request.readOnlyFiles[0].content === 'trusted context'));
  assert.deepEqual(Object.keys((await json(join(f.outputDirectory, 'inputs.json'))).contextDigests), ['context.txt']);
  assert.equal(await readFile(join(f.root, 'repo', 'context.txt'), 'utf8'), 'trusted context');
});

test('existing output is preserved and never used to retry inference', async t => {
  const f = await fixture(t); await mkdir(f.outputDirectory); await writeFile(join(f.outputDirectory, 'keep'), 'original');
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected inference')}), /scoped_output_exists/);
  assert.equal(await readFile(join(f.outputDirectory, 'keep'), 'utf8'), 'original');
});

test('artifact publication failure retains settled accounting without a partial result', async t => {
  const f = await fixture(t, `import {writeFile} from 'node:fs/promises';
    import {resolve} from 'node:path';
    export async function verify(files, {root}) {
      await writeFile(resolve(root, '../result/result.json.next'), 'preserve this file', {flag: 'wx'});
      return {valid: true, passed: true, assertions: 2};
    }`);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher}), /scoped_repair_failed/);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, false); assert.equal(ledger.spentOrReservedMicros, 140);
  assert.deepEqual(ledger.attempts.map(row => row.costMicros), [20, 20]);
  assert.equal((await json(join(f.outputDirectory, 'failure.json'))).error, 'scoped_repair_failed');
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
  assert.equal(await readFile(join(f.outputDirectory, 'result.json.next'), 'utf8'), 'preserve this file');
});

test('distinguishes an incomplete verifier receipt after paid work from a verifier exception', async t => {
  const reason = 'gateway_verification_incomplete';
  const cases = [
    {source: "return {valid:true, passed:false, assertions:0, kind:'runtime-failed', compilerPassed:false}", expected: reason},
    {source: "throw new Error('gateway_verification_incomplete')", expected: undefined},
  ];
  for (const {source, expected} of cases) {
    const f = await fixture(t, 'export function verify() { ' + source + ' }');
    f.config.options.initialOnly = true;
    await writeJson(f.configPath, f.config);
    let calls = 0;
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: (...args) => { calls++; return fetcher(...args); }}),
      {message: 'scoped_repair_failed'});
    const failure = await json(join(f.outputDirectory, 'failure.json'));
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    assert.equal(failure.error, 'scoped_repair_failed');
    assert.equal(failure.reason, expected);
    assert.equal(failure.blocked, false);
    assert.equal(calls, 2);
    assert.deepEqual(ledger.attempts.map(attempt => attempt.costMicros), [20, 20]);
    assert.equal(failure.spentOrReservedMicros, f.config.budget.priorCostMicros + 40);
  }
});

test('source symlink escapes, invalid configuration and insufficient budgets send no requests', async t => {
  const escaped = await fixture(t); await writeFile(join(escaped.root, 'outside'), 'private');
  await rm(join(escaped.root, 'repo', 'a.txt')); await symlink(join(escaped.root, 'outside'), join(escaped.root, 'repo', 'a.txt'));
  await assert.rejects(runScopedRepairFromConfig({...escaped, fetcher: () => assert.fail('unexpected inference')}), /scoped_source_escape/);
  for (const change of [config => { config.files[0] = '../outside'; }, config => { config.options.unknown = true; },
    config => { config.workers[0].path = 'b.txt'; }, config => { config.budget.trialBudgetMicros = 1; }]) {
    const f = await fixture(t); change(f.config); await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected inference')}));
  }
});

test('cancellation waits for attempted requests and retains unknown charges', async t => {
  const f = await fixture(t), controller = new AbortController(); let started = 0, settled = 0;
  const waitingFetch = (_, {signal}) => new Promise((resolve, reject) => {
    const abort = () => { settled++; reject(new Error('aborted transport')); };
    signal.addEventListener('abort', abort, {once: true});
    if (++started === 2) controller.abort();
    if (signal.aborted && settled === 0) abort();
  });
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: waitingFetch, signal: controller.signal}), /scoped_repair_aborted/);
  assert.equal(started, 2); assert.equal(settled, 2);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, 2); assert.ok(ledger.attempts.every(row => row.costMicros === null));
  assert.equal(ledger.blocked, true);
});

test('cancellation joins an already running verifier before recording failure', async t => {
  const f = await fixture(t, `export function verify() {
    process.emit('fusion-cli-verifier-started');
    return new Promise(resolve => setTimeout(() => {
      process.emit('fusion-cli-verifier-finished');
      resolve({valid: true, passed: true, assertions: 2});
    }, 30));
  }`);
  const controller = new AbortController(); let finished = false;
  const abort = () => controller.abort(), complete = () => { finished = true; };
  process.once('fusion-cli-verifier-started', abort);
  process.once('fusion-cli-verifier-finished', complete);
  t.after(() => {
    process.removeListener('fusion-cli-verifier-started', abort);
    process.removeListener('fusion-cli-verifier-finished', complete);
  });
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher, signal: controller.signal}), /scoped_repair_aborted/);
  assert.equal(finished, true);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('CLI arguments reject duplicates and missing or unknown options', () => {
  assert.deepEqual(scopedRepairArguments(['--config', 'job.json', '--catalog', 'prices.json']), {configPath: 'job.json', catalogPath: 'prices.json'});
  for (const args of [['--config'], ['--unknown', 'x'], ['--out', 'a', '--out', 'b'], ['--out', '--config']])
    assert.throws(() => scopedRepairArguments(args), /invalid_scoped_config/);
});

test('per-model output fields preserve mixed worker limits and one ledger', async t => {
  const f = await fixture(t);
  f.config.workers[1].model = 'example/strong';
  f.config.outputTokenFields = {'example/strong': 'max_tokens'};
  await writeJson(f.configPath, f.config);
  const requests = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    const field = body.model === 'example/strong' ? 'max_tokens' : 'max_completion_tokens';
    assert.equal(body[field], 32);
    assert.equal(body[field === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens'], undefined);
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(requests.length, 2);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 2);
  assert.equal(summary.costMicros, 40);
});

test('output field selection applies to discovery before worker handoff', async t => {
  const f = await fixture(t);
  discover(f.config, {maxTurns: 1, workerModel: 'example/strong'});
  f.config.outputTokenFields = {'example/cheap': 'max_tokens'};
  await writeJson(f.configPath, f.config);
  const requests = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.response_format.type === 'json_object') {
      assert.equal(body.max_tokens, 32);
      assert.equal(body.max_completion_tokens, undefined);
      return discoveryResponse(discovered);
    }
    assert.equal(body.max_tokens, undefined);
    assert.equal(body.max_completion_tokens, 32);
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(requests.length, 3);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 3);
});

test('invalid and unused output fields stop before any provider call', async t => {
  for (const value of [null, [], 'max_tokens', {'example/cheap': null}, {'example/cheap': 'max_output_tokens'},
    {'example/unused': 'max_tokens'}, {'anthropic/native': 'max_tokens'}]) {
    const f = await nativeFixture(t);
    f.config.outputTokenFields = value;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected provider call')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

async function nativeFixture(t) {
  const f = await fixture(t), source = structuredClone(catalog);
  source.providers.push({id: 'anthropic', allowed: true, executable: true,
    models: [{id: 'anthropic/native', upstream: 'native', pricing_ref: 'native', pricing: {...price,
      anthropicModifiers: {checkedAt: '2026-12-17', sources: ['https://provider.example/modes'],
        fastMultiplier: null, usMultiplier: 1.1, serviceTiers: ['standard']}}}],
    routes: [{endpoint: 'messages', methods: ['POST'], requestFormat: 'anthropic.messages', responseFormat: 'anthropic.messages'}],
    offers: [{modelId: 'anthropic/native', endpoint: 'messages', route: '/v1/native/anthropic/v1/messages',
      routeKind: 'native', transport: 'http', eligible: true}]});
  f.config.nativeMessages = true;
  f.config.workers[1].model = 'anthropic/native';
  await writeJson(f.configPath, f.config); await writeJson(f.catalogPath, source);
  return f;
}

function nativeResponse(body, usageChanges = {}) {
  const prompt = JSON.parse(body.messages[0].content);
  return {type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn',
    content: [{type: 'text', text: JSON.stringify({edits: prompt.editableFiles.map(file =>
      ({path: file.path, startLine: 1, search: 'broken\n', replace: 'fixed\n'}))})}],
    usage: {input_tokens: 10, output_tokens: 5, service_tier: 'standard', inference_geo: 'global', ...usageChanges}};
}

const mixedFetch = async (url, options, usageChanges) => url.endsWith('/v1/native/anthropic/v1/messages')
  ? Response.json(nativeResponse(JSON.parse(options.body), usageChanges), {headers: {'x-clawrouter-upstream-provider': 'anthropic'}})
  : fetcher(url, options);

test('invalid native discovery and repair routes fail before discovery spends a call', async t => {
  for (const change of [config => { config.discovery.model = 'anthropic/native'; },
    config => { config.discovery.workerModel = 'anthropic/native'; config.options.reasoningEffort = 'none'; },
    config => { config.fallbackModel = 'anthropic/native'; config.options.reasoningEffort = 'minimal'; },
    config => { config.workerRepairModel = 'anthropic/native'; config.workerRepairReasoningEffort = 'xhigh'; }]) {
    const f = await nativeFixture(t);
    discover(f.config, {maxTurns: 1});
    change(f.config);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected model call')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('ordinary output field overrides coexist with native Messages workers', async t => {
  const f = await nativeFixture(t);
  f.config.outputTokenFields = {'example/cheap': 'max_tokens'};
  await writeJson(f.configPath, f.config);
  let ordinary = 0, native = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.max_tokens, 32);
    assert.equal(body.max_completion_tokens, undefined);
    if (url.endsWith('/v1/native/anthropic/v1/messages')) native++;
    else ordinary++;
    return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(ordinary, 1);
  assert.equal(native, 1);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 2);
});

test('ordinary discovery hands off to supported native workers on the same ledger', async t => {
  const f = await nativeFixture(t);
  discover(f.config, {maxTurns: 1, workerModel: 'anthropic/native'});
  f.config.options.reasoningEffort = null;
  await writeJson(f.configPath, f.config);
  const routes = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body);
    routes.push(url);
    if (body.response_format?.type === 'json_object') return discoveryResponse(discovered);
    assert.ok(!Object.hasOwn(body.output_config ?? {}, 'effort'));
    return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(routes.filter(url => url.endsWith('/v1/chat/completions')).length, 1);
  assert.equal(routes.filter(url => url.endsWith('/v1/native/anthropic/v1/messages')).length, 2);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, 3);
  assert.equal(ledger.attempts.reduce((total, row) => total + row.costMicros, 0), summary.costMicros);
});

test('opt-in CLI routes mixed workers through one reserved ledger and publishes verified edits', async t => {
  const f = await nativeFixture(t), calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    assert.equal(ledger.attempts.length, 2);
    assert.ok(ledger.attempts.every(attempt => attempt.reservationMicros > 0));
    calls.push(url);
    return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true); assert.equal(summary.costMicros, 40);
  assert.deepEqual(calls.sort(), ['https://router.example/v1/chat/completions', 'https://router.example/v1/native/anthropic/v1/messages']);
  const inputs = await json(join(f.outputDirectory, 'inputs.json'));
  assert.equal(inputs.pricingPins.length, 3);
  assert.equal(inputs.pricingPins.find(pin => pin.model === 'anthropic/native').requestFormat, 'anthropic.messages');
  assert.deepEqual((await json(join(f.outputDirectory, 'ledger.json'))).attempts.map(attempt => attempt.costMicros), [20, 20]);
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), 'broken\n');
});

test('native-only CLI also uses the catalog route', async t => {
  const f = await nativeFixture(t);
  f.config.workers.forEach(worker => { worker.model = 'anthropic/native'; });
  f.config.fallbackModel = 'anthropic/native';
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    assert.ok(url.endsWith('/v1/native/anthropic/v1/messages')); calls++;
    return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true); assert.equal(calls, 2);
});

test('native route remains disabled without the explicit boolean opt-in', async t => {
  for (const flag of [undefined, false, 'true']) {
    const f = await nativeFixture(t); f.config.nativeMessages = flag;
    await writeJson(f.configPath, f.config);
    let calls = 0;
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => { calls++; }}), /invalid_scoped_(catalog|config)/);
    assert.equal(calls, 0);
  }
});

test('unqualified native cost holds its reservation while the ordinary sibling settles', async t => {
  const f = await nativeFixture(t);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    calls++; return mixedFetch(url, options, {inference_geo: 'us'});
  }}), /scoped_repair_failed/);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(calls, 2); assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts[0].costMicros, 20); assert.equal(ledger.attempts[1].costMicros, null);
  assert.ok(ledger.attempts[1].reservationMicros > 0);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('insufficient native full-context reservation dispatches neither worker', async t => {
  const f = await nativeFixture(t);
  f.config.budget.trialBudgetMicros = 100;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => { calls++; }}), /scoped_repair_failed/);
  assert.equal(calls, 0);
});

test('a mixed candidate can use a fresh native whole-task fallback', async t => {
  const f = await nativeFixture(t), calls = [];
  f.config.fallbackModel = 'anthropic/native';
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), 'let calls = 0; export const verify = () => ({valid: true, passed: ++calls > 1, assertions: 2});');
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    calls.push(url); return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true); assert.equal(calls.length, 3);
  assert.ok(calls[2].endsWith('/v1/native/anthropic/v1/messages'));
  assert.deepEqual((await json(join(f.outputDirectory, 'result.json'))).files.map(file => file.content), ['fixed\n', 'fixed\n']);
});

test('native refusal stops mixed execution without a fallback', async t => {
  const f = await nativeFixture(t); let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    calls++;
    if (!url.endsWith('/v1/native/anthropic/v1/messages')) return fetcher(url, options);
    const value = nativeResponse(JSON.parse(options.body)); value.stop_reason = 'refusal';
    value.content.push({type: 'new_annotation'});
    return Response.json(value, {headers: {'x-clawrouter-upstream-provider': 'anthropic'}});
  }}), /scoped_repair_failed/);
  assert.equal(calls, 2);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).blocked, false);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('CLI forwards source windows while retaining and verifying complete files', async t => {
  const f = await fixture(t, `export const verify = files => ({valid: true, assertions: 2,
    passed: files.every(file => file.content === 'before\\nfixed\\nafter\\n')});`);
  for (const path of f.config.files) await writeFile(join(f.root, 'repo', path), 'before\nbroken\nafter\n');
  for (const worker of f.config.workers) {
    worker.sourceWindows = [{startLine: 2, endLine: 2}]; worker.readOnlyPaths = [];
  }
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const result = await runScopedRepairFromConfig({...f, fetcher: async (_url, options) => {
    calls++;
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    assert.equal(prompt.editableFiles[0].content, '2|broken\n');
    assert.equal(prompt.editableFiles[0].lineCount, 3);
    assert.deepEqual(prompt.editableFiles[0].windows, [{startLine: 2, endLine: 2}]);
    const content = JSON.stringify({edits: prompt.editableFiles.map(file => ({path: file.path,
      startLine: 2, search: 'broken\n', replace: 'fixed\n'}))});
    return Response.json(response(body, {choices: [{finish_reason: 'stop', message: {role: 'assistant', content}}]}),
      {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(result.passed, true); assert.equal(calls, 2);
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), 'before\nbroken\nafter\n');
  assert.deepEqual((await json(join(f.outputDirectory, 'result.json'))).files.map(file => file.content),
    ['before\nfixed\nafter\n', 'before\nfixed\nafter\n']);
});

test('CLI enables one admission repair and persists its settled cost', async t => {
  const f = await fixture(t), calls = [];
  f.config.options.repairWorkerOnAdmissionFailure = true;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    const value = response(body);
    if (calls.length === 1) value.choices[0].message.content = 'invalid';
    return Response.json(value, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true); assert.equal(calls.length, 3);
  assert.ok(calls.every(body => body.model === 'example/cheap'));
  assert.deepEqual(calls[2].messages.slice(0, 2), calls[0].messages);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, false); assert.deepEqual(ledger.attempts.map(row => row.costMicros), [20, 20, 20]);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.files.map(file => file.content), ['fixed\n', 'fixed\n']);
});


test('CLI forwards independent repair effort to the localized request', async t => {
  const f = await fixture(t), calls = [];
  for (const worker of f.config.workers) worker.reasoningEffort = 'low';
  f.config.workerRepairModel = 'example/strong'; f.config.workerRepairReasoningEffort = 'medium';
  f.config.options.repairWorkerOnAdmissionFailure = true;
  await writeJson(f.configPath, f.config);
  const result = await runScopedRepairFromConfig({...f, fetcher: async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body); const value = response(body);
    if (calls.length === 1) value.choices[0].message.content = 'invalid';
    return Response.json(value, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(result.passed, true);
  assert.deepEqual(calls.map(body => [body.model, body.reasoning_effort]),
    [['example/cheap', 'low'], ['example/cheap', 'low'], ['example/strong', 'medium']]);
  assert.deepEqual(calls[2].messages.slice(0, 2), calls[0].messages);
});

test('CLI rejects invalid repair effort before creating a ledger or calling the provider', async t => {
  for (const effort of ['', 'invalid', 0, {}, []]) {
    const f = await fixture(t); f.config.workerRepairReasoningEffort = effort;
    await writeJson(f.configPath, f.config); let calls = 0;
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: async () => { calls++; return assert.fail('dispatch'); }}), /invalid_scoped_config/);
    assert.equal(calls, 0);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('native repair maps the independent effort without changing the initial workers', async t => {
  const f = await nativeFixture(t), calls = [];
  for (const worker of f.config.workers) worker.reasoningEffort = 'low';
  f.config.workerRepairModel = 'anthropic/native'; f.config.workerRepairReasoningEffort = 'medium';
  f.config.options.repairWorkerOnAdmissionFailure = true;
  await writeJson(f.configPath, f.config);
  const result = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({url, body});
    if (url.endsWith('/v1/chat/completions')) {
      const value = response(body); value.choices[0].message.content = 'invalid';
      return Response.json(value, {headers: {'x-clawrouter-upstream-provider': 'example'}});
    }
    return mixedFetch(url, options);
  }});
  assert.equal(result.passed, true); assert.equal(calls.length, 3);
  const native = calls.filter(call => call.url.endsWith('/v1/native/anthropic/v1/messages'));
  assert.deepEqual(native.map(call => call.body.output_config.effort), ['low', 'medium']);
  assert.deepEqual(JSON.parse(native[1].body.messages[0].content).editableFiles.map(file => file.path), ['a.txt']);
});

test('unsupported native repair effort stops before any sibling dispatch', async t => {
  const f = await nativeFixture(t); let calls = 0;
  f.config.workerRepairModel = 'anthropic/native'; f.config.workerRepairReasoningEffort = 'minimal';
  f.config.options.repairWorkerOnAdmissionFailure = true;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => { calls++; assert.fail('dispatch'); }}), /scoped_repair_failed/);
  assert.equal(calls, 0);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.deepEqual(ledger.attempts, []);
  assert.equal(ledger.spentOrReservedMicros, f.config.budget.priorCostMicros);
});

test('CLI permits an explicitly bounded repair group and settles both calls', async t => {
  const f = await fixture(t), calls = [];
  Object.assign(f.config.options, {maxWorkerRepairs: 2, repairWorkerOnAdmissionFailure: true});
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body); calls.push(body); const value = response(body);
    if (calls.length <= 2) value.choices[0].message.content = 'invalid';
    return Response.json(value, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true); assert.equal(calls.length, 4);
  assert.equal(summary.costMicros, 80);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.files.map(file => file.content), ['fixed\n', 'fixed\n']);
});

test('CLI rejects invalid repair group bounds before creating output', async t => {
  for (const limit of [0, 9, 1.5, '2', null]) {
    const f = await fixture(t); f.config.options.maxWorkerRepairs = limit;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('CLI forwards candidate-state repair and preserves source files', async t => {
  const f = await fixture(t, `export async function verify(files, {phase, expectedTests}) {
    if (phase === 'initial') return {kind:'compile-failed',valid:true,passed:false,assertions:0,workerRepair:{path:'a.txt',feedback:'a.txt:2: failed'}};
    return {valid:true,passed:files[0].content==='head\\nfixed\\n'&&files[1].content==='fixed\\n',assertions:expectedTests};
  }`);
  Object.assign(f.config.options, {workerRepairSource: 'candidate', repairWorkerOnCompileFailure: true});
  await writeJson(f.configPath, f.config); let calls = 0;
  const result = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), value = response(body); calls++;
    if (calls === 1) value.choices[0].message.content = JSON.stringify({edits:[{path:'a.txt',startLine:1,search:'broken\n',replace:'head\nbad\n'}]});
    if (calls === 3) {
      assert.equal(body.messages.length, 3);
      assert.equal(JSON.parse(body.messages[1].content).editableFiles[0].content, '1|head\n2|bad\n');
      value.choices[0].message.content = JSON.stringify({edits:[{path:'a.txt',startLine:2,search:'bad\n',replace:'fixed\n'}]});
    }
    return Response.json(value, {headers: {'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(result.passed, true); assert.equal(calls, 3);
  assert.equal(await readFile(join(f.root, 'repo', 'a.txt'), 'utf8'), 'broken\n');
});

test('CLI rejects unknown repair source before creating output', async t => {
  for (const source of [null, false, 'current', '']) {
    const f = await fixture(t); f.config.options.workerRepairSource = source;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code:'ENOENT'});
  }
});

test('CLI compiler requirement rejects runtime-only verification and preserves settled costs', async t => {
  const f = await fixture(t); f.config.options.requireCompilerVerification = true; await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({ ...f, fetcher: (...args) => { calls++; return fetcher(...args); } }), /scoped_repair_failed/);
  assert.equal(calls, 2);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).spentOrReservedMicros, 140);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), { code: 'ENOENT' });
});

test('CLI forwards explicit compiler success and rejects a malformed option before dispatch', async t => {
  const f = await fixture(t, verifier.replace('valid: true, passed:', 'valid: true, compilerPassed: true, passed:'));
  f.config.options.requireCompilerVerification = true; await writeJson(f.configPath, f.config);
  assert.equal((await runScopedRepairFromConfig({ ...f, fetcher })).passed, true);
  const bad = await fixture(t); bad.config.options.requireCompilerVerification = 'true'; await writeJson(bad.configPath, bad.config);
  await assert.rejects(runScopedRepairFromConfig({ ...bad, fetcher: () => assert.fail('unexpected dispatch') }), /invalid_scoped_config/);
});

test('CLI combines explicit indentation completion and exact relocation', async t => {
  const f = await fixture(t, `export async function verify(files, {expectedTests}) {
    return {valid: true, assertions: expectedTests,
      passed: files[0].content === '  fixed\\n' && files[1].content === 'keep\\nfixed\\n'};
  }`);
  await writeFile(join(f.root, 'repo/a.txt'), '  broken\n');
  await writeFile(join(f.root, 'repo/b.txt'), 'keep\nbroken\n');
  f.config.options.completeLineIndentation = true;
  f.config.options.relocateUniqueSearch = true;
  await writeJson(f.configPath, f.config);
  const result = await runScopedRepairFromConfig({...f, fetcher});
  assert.equal(result.passed, true);
  assert.equal(result.costMicros, 40);
  assert.deepEqual((await json(join(f.outputDirectory, 'result.json'))).files.map(file => file.content),
    ['  fixed\n', 'keep\nfixed\n']);
  assert.equal(await readFile(join(f.root, 'repo/a.txt'), 'utf8'), '  broken\n');
  assert.equal(await readFile(join(f.root, 'repo/b.txt'), 'utf8'), 'keep\nbroken\n');
});

test('CLI rejects a non-boolean indentation option before dispatch', async t => {
  const f = await fixture(t);
  f.config.options.completeLineIndentation = 'true';
  await writeJson(f.configPath, f.config);
  let called = false;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: async () => { called = true; throw Error('unexpected dispatch'); }}), /invalid_scoped_config/);
  assert.equal(called, false);
});


const compiledVerifier = `export const verify = (files, {expectedTests}) => ({valid: true,
  passed: files.every(file => ['fixed\\n', 'better\\n'].includes(file.content)),
  compilerPassed: true, assertions: expectedTests});`;
async function mentorFixture(t) {
  const f = await fixture(t, compiledVerifier);
  f.config.options.requireCompilerVerification = true;
  f.config.mentor = {model: 'example/strong', workerModel: 'example/cheap', maxCompletionTokens: 32, maxRepairAttempts: 0};
  await writeJson(f.configPath, f.config);
  return f;
}
function mentorResponse(body, payload, changes = {}) {
  return {model: body.model.split('/')[1], service_tier: 'default',
    choices: [{finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify(payload)}}],
    usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15}, ...changes};
}
function mentorFetcher(handler, calls) {
  return async (_, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    const name = body.response_format.json_schema.name;
    return Response.json(name === 'grounded_review' || name === 'mentor_revision'
      ? await handler(body, name) : response(body), {headers: {'x-clawrouter-upstream-provider': 'example'}});
  };
}

test('CLI keeps configured read-only context through mentor review and revision', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.contextFiles = ['helper.txt'];
  await writeFile(join(f.root, 'repo', 'helper.txt'), 'shared contract\n');
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    assert.deepEqual(JSON.parse(body.messages[1].content).contextFiles,
      [{path: 'helper.txt', content: 'shared contract\n'}]);
    return mentorResponse(body, name === 'grounded_review'
      ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Follow the shared contract.'}]}
      : {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]});
  }, calls)});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(Object.keys(result.mentor.contextDigests), ['helper.txt']);
  assert.deepEqual(result.files.map(file => file.path), ['a.txt', 'b.txt']);
});

test('CLI forwards discovery-selected source windows to the mentor', async t => {
  const f = await mentorFixture(t), requests = [];
  await writeFile(join(f.root, 'repo', 'helper.txt'), 'shared contract\nkeep private context outside this window\n');
  f.config.files.push('helper.txt');
  discover(f.config, {readOnlyPaths: ['helper.txt']});
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.response_format.type === 'json_object') return discoveryResponse({
      ...discovered, readOnlyPaths: ['helper.txt'], selectors: ['a.txt', 'b.txt', 'helper.txt:1-1'],
    });
    if (body.response_format.json_schema.name === 'grounded_review') {
      const context = JSON.parse(body.messages[1].content).contextFiles;
      assert.equal(context[0].path, 'helper.txt');
      assert.match(context[0].content, /1\|shared contract/);
      assert.ok(!context[0].content.includes('outside this window'));
      return Response.json(mentorResponse(body, {findings: []}),
        {headers: {'x-clawrouter-upstream-provider': 'example'}});
    }
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(requests.length, 4);
  assert.equal(summary.costMicros, 80);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(Object.keys(result.mentor.contextDigests), ['helper.txt']);
});

test('cumulative repair and mentor budget blocks review above the job limit', async t => {
  const control = await mentorFixture(t), f = await mentorFixture(t), controlCalls = [];
  for (const fixture of [control, f]) {
    fixture.config.mentor.maxCompletionTokens = 4096;
    const prices = await json(fixture.catalogPath);
    for (const model of prices.providers[0].models) model.pricing.defaultMaxOutputTokens = 4096;
    await writeJson(fixture.catalogPath, prices);
    await writeJson(fixture.configPath, fixture.config);
  }
  await runScopedRepairFromConfig({...control, fetcher: mentorFetcher(body => mentorResponse(body, {findings: []}), controlCalls)});
  const initial = await json(join(control.outputDirectory, 'ledger.json'));
  const reviewBound = initial.attempts[2].reservationMicros;
  assert.ok(reviewBound > initial.attempts.slice(0, 2).reduce((sum, row) => sum + row.reservationMicros, 0));

  const calls = [];
  f.config.budget.trialBudgetMicros = reviewBound;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body => mentorResponse(body, {findings: []}), calls)}),
    /scoped_repair_failed/);
  assert.equal(calls.length, 2);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, false);
  assert.equal(ledger.attempts.reduce((sum, row) => sum + row.costMicros, 0), 40);
});

test('empty grounded review skips revision and counts base cost exactly once', async t => {
  const f = await mentorFixture(t), calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body => {
    const prompt = JSON.parse(body.messages[1].content);
    assert.equal(prompt.context.coverage.scope, 'editable-candidate-only');
    assert.equal(prompt.context.format, 'candidate-review-numbered-windows-v1');
    assert.equal(prompt.context.files[0].after.numberedContent, '1|fixed\n2|');
    assert.equal(prompt.candidateDigests['a.txt'].length, 64);
    return mentorResponse(body, {findings: []});
  }, calls)});
  assert.equal(calls.length, 3);
  assert.equal(summary.reviewStatus, 'empty');
  assert.equal(summary.passed, true);
  assert.equal(summary.costMicros, 60);
  assert.equal(summary.spentOrReservedMicros, 160);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.verifications[0].compilerPassed, true);
  assert.equal(result.mentor.attempts.length, 1);
  assert.equal(result.files[0].content, 'fixed\n');
});

test('grounded findings revise the current candidate and require full verification', async t => {
  const f = await mentorFixture(t), calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Use the better form.'},
    ]});
    const prompt = JSON.parse(body.messages[1].content);
    assert.equal(prompt.findings.length, 1);
    return mentorResponse(body, {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]});
  }, calls)});
  assert.equal(calls.length, 4);
  assert.equal(summary.costMicros, 80);
  assert.equal(summary.reviewStatus, 'findings');
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.files[0].content, 'better\n');
  assert.equal(result.mentor.verifications.length, 2);
  assert.equal(await readFile(join(f.root, 'repo', 'a.txt'), 'utf8'), 'broken\n');
});

test('ungrounded review is rejected without a revision or a false review pass', async t => {
  const f = await mentorFixture(t), calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body => mentorResponse(body, {findings: [
    {path: 'a.txt', startLine: 1, quote: 'invented source', reason: 'invented defect'},
  ]}), calls)});
  assert.equal(calls.length, 3);
  assert.equal(summary.passed, true);
  assert.equal(summary.reviewStatus, 'rejected');
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.ok(result.mentor.admissions.some(row => row.reason === 'ungrounded_findings'));
});

test('complete request cap skips the mentor without charging for omitted context', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.maxContextBytes = 512;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(() => assert.fail('unexpected mentor'), calls)});
  assert.equal(calls.length, 2);
  assert.equal(summary.costMicros, 40);
  assert.equal(summary.reviewStatus, 'rejected');
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.context.status, 'too-large');
  assert.ok(result.mentor.context.requestBytes > 512);
  assert.equal(result.mentor.admissions[0].reason, 'context_too_large');
});

test('failed mentor revision does not restore a previously passing candidate', async t => {
  const f = await mentorFixture(t), calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => mentorResponse(body,
    name === 'grounded_review' ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'revise'}]}
      : {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'wrong\n'}]}), calls)});
  assert.equal(summary.passed, false);
  assert.equal(summary.costMicros, 80);
  assert.equal((await json(join(f.outputDirectory, 'result.json'))).files, null);
});

test('mentor unknown usage retains its reservation and stops before revision', async t => {
  const f = await mentorFixture(t), calls = [];
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body =>
    mentorResponse(body, {findings: []}, {usage: undefined}), calls)}), /scoped_repair_failed/);
  assert.equal(calls.length, 3);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts[2].costMicros, null);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('mentor configuration and both model prices are checked before base spending', async t => {
  for (const mutation of [
    f => { f.config.options.requireCompilerVerification = false; },
    f => { f.config.mentor.extra = true; },
    f => { f.config.mentor.maxRepairAttempts = 2; },
    f => { f.config.mentor.maxContextBytes = 511; },
    f => { f.config.mentor.contextMode = 'truncate'; },
    f => { f.config.mentor.normalizeFindingIndentation = 'true'; },
    f => { f.config.mentor.workerModel = 'example/unpriced'; },
  ]) {
    const f = await mentorFixture(t);
    mutation(f); await writeJson(f.configPath, f.config);
    let calls = 0;
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: async () => { calls++; assert.fail('unexpected call'); }}),
      /invalid_scoped_(config|catalog)/);
    assert.equal(calls, 0);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});


test('mentor refusal stops with settled cost and no accepted output or revision', async t => {
  const f = await mentorFixture(t), calls = [];
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body => mentorResponse(body, {}, {
    choices: [{finish_reason: 'content_filter', message: {role: 'assistant', content: null, refusal: 'declined'}}],
  }), calls)}), /scoped_repair_failed/);
  assert.equal(calls.length, 3);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, false);
  assert.deepEqual(ledger.attempts.map(row => row.costMicros), [20, 20, 20]);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('incomplete mentor verification stops after base cost without a review call', async t => {
  const f = await mentorFixture(t), calls = [];
  await writeFile(join(f.root, 'verify.mjs'), `export const verify = (files, {phase, expectedTests}) => ({valid: true,
    passed: true, compilerPassed: true, assertions: phase.startsWith('mentor-') ? 1 : expectedTests});`);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: mentorFetcher(() => assert.fail('unexpected mentor'), calls)}), /scoped_repair_failed/);
  assert.equal(calls.length, 2);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).blocked, false);
});

test('failed base repair reports mentor not-run and spends no review cost', async t => {
  const f = await mentorFixture(t), calls = [];
  await writeFile(join(f.root, 'verify.mjs'), `export const verify = (files, {expectedTests}) => ({valid: true,
    passed: false, compilerPassed: true, assertions: expectedTests});`);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(() => assert.fail('unexpected mentor'), calls)});
  assert.equal(summary.passed, false);
  assert.equal(summary.reviewStatus, 'not-run');
  assert.equal(summary.costMicros, 60);
  assert.equal(calls.length, 3);
});


test('one mentor repair edits the failed revision and includes every charge', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.maxRepairAttempts = 1;
  await writeJson(f.configPath, f.config);
  let revisions = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'revise'},
    ]});
    revisions++;
    const prompt = JSON.parse(body.messages[1].content);
    if (revisions === 2) {
      assert.equal(prompt.editableFiles[0].content, '1|wrong\n');
      assert.equal(prompt.feedback.runtimePassed, false);
    }
    return mentorResponse(body, {edits: [{path: 'a.txt', startLine: 1,
      search: revisions === 1 ? 'fixed\n' : 'wrong\n', replace: revisions === 1 ? 'wrong\n' : 'better\n'}]});
  }, calls)});
  assert.equal(summary.passed, true);
  assert.equal(summary.costMicros, 100);
  assert.equal(calls.length, 5);
  assert.equal((await json(join(f.outputDirectory, 'result.json'))).files[0].content, 'better\n');
});

test('cancellation during mentor review joins accounting and withholds output', async t => {
  const f = await mentorFixture(t), calls = [], controller = new AbortController();
  let started;
  const reviewing = new Promise(resolve => { started = resolve; });
  const running = runScopedRepairFromConfig({...f, signal: controller.signal, fetcher: mentorFetcher(async body => {
    started();
    controller.abort();
    return mentorResponse(body, {findings: []});
  }, calls)});
  await reviewing;
  await assert.rejects(running, /scoped_repair_aborted/);
  assert.equal(calls.length, 3);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts[2].costMicros, null);
});


test('native mentor wire transformation is capped before reservation', async t => {
  async function configured() {
    const f = await nativeFixture(t);
    f.config.workers.forEach(worker => { worker.model = 'example/cheap'; });
    f.config.options.requireCompilerVerification = true;
    f.config.mentor = {model: 'anthropic/native', workerModel: 'example/cheap', maxCompletionTokens: 32};
    await writeJson(f.configPath, f.config);
    await writeFile(join(f.root, 'verify.mjs'), compiledVerifier);
    return f;
  }
  const fetchNative = async (url, options) => {
    if (!url.includes('/native/')) return fetcher(url, options);
    const body = JSON.parse(options.body);
    return Response.json({type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn',
      content: [{type: 'text', text: '{"findings":[]}'}],
      usage: {input_tokens: 10, output_tokens: 5, service_tier: 'standard', inference_geo: 'global'}},
    {headers: {'x-clawrouter-upstream-provider': 'anthropic'}});
  };
  const first = await configured();
  const summary = await runScopedRepairFromConfig({...first, fetcher: fetchNative});
  assert.equal(summary.reviewStatus, 'empty');
  const result = await json(join(first.outputDirectory, 'result.json'));
  assert.ok(result.mentor.context.wireBytes > result.mentor.context.requestBytes);
  const second = await configured();
  second.config.mentor.maxContextBytes = result.mentor.context.wireBytes - 1;
  await writeJson(second.configPath, second.config);
  let calls = 0;
  const rejected = await runScopedRepairFromConfig({...second, fetcher: (...args) => { calls++; return fetchNative(...args); }});
  assert.equal(rejected.reviewStatus, 'rejected');
  assert.deepEqual(rejected.mentorSummary, {reviewCalls: 0, revisionCalls: 0,
    beforePassed: true, afterPassed: true, artifactChanged: false});
  assert.equal(calls, 2);
  assert.equal(rejected.costMicros, 40);
  assert.equal((await json(join(second.outputDirectory, 'ledger.json'))).attempts.length, 2);
});

test('native mentor accepts a start and quote and forwards the derived range', async t => {
  const f = await nativeFixture(t), calls = [];
  f.config.workers.forEach(worker => { worker.model = 'example/cheap'; });
  f.config.options.requireCompilerVerification = true;
  f.config.mentor = {model: 'anthropic/native', workerModel: 'example/cheap', maxCompletionTokens: 32};
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), compiledVerifier);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    const body = JSON.parse(options.body); calls.push(url);
    if (url.includes('/native/')) return Response.json({type: 'message', role: 'assistant', model: body.model,
      stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({findings: [
        {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Revise this value.'},
      ]})}], usage: {input_tokens: 10, output_tokens: 5, service_tier: 'standard', inference_geo: 'global'}},
    {headers: {'x-clawrouter-upstream-provider': 'anthropic'}});
    if (body.response_format.json_schema.name === 'mentor_revision') {
      const prompt = JSON.parse(body.messages[1].content);
      assert.equal(prompt.findings[0].endLine, 1);
      return Response.json(mentorResponse(body, {edits: [
        {path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'},
      ]}), {headers: {'x-clawrouter-upstream-provider': 'example'}});
    }
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.costMicros, 80);
  assert.equal(summary.reviewStatus, 'findings');
  assert.equal(calls.length, 4);
});


for (const contextMode of ['prefer-full-after', 'full-after-only']) test(`mentor ${contextMode} config reaches the request and selection receipt`, async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.contextMode = contextMode;
  await writeJson(f.configPath, f.config);
  await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body => {
    assert.equal(JSON.parse(body.messages[1].content).context.coverage.kind, 'full-candidate');
    return mentorResponse(body, {findings: []});
  }, calls)});
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.mentor.context.selection, {requestedMode: contextMode, selectedMode: contextMode === 'prefer-full-after' ? 'full-after' : 'full-after-only'});
  assert.equal(calls.length, 3);
});

test('CLI null efforts reach draft, mentor and revision as omitted wire fields', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.options.reasoningEffort = null;
  f.config.workers[0].reasoningEffort = null;
  f.config.mentor.reasoningEffort = null;
  f.config.mentor.workerReasoningEffort = null;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => mentorResponse(body,
    name === 'grounded_review' ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Use better.'}]}
      : {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]}), calls)});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(body => !Object.hasOwn(body, 'reasoning_effort')));
});

test('native CLI null effort omits the translated output effort', async t => {
  const f = await nativeFixture(t), bodies = [];
  f.config.options.reasoningEffort = null;
  f.config.workers.forEach(worker => { worker.model = 'anthropic/native'; });
  f.config.fallbackModel = 'anthropic/native';
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body); bodies.push(body);
    assert.equal(Object.hasOwn(body.output_config ?? {}, 'effort'), false);
    return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(bodies.length, 2);
});

test('CLI line-range settings also apply to mentor revisions', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.options.editFormat = 'line-range';
  f.config.options.preserveLineBoundaries = true;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    const name = body.response_format.json_schema.name;
    const reply = payload => Response.json(mentorResponse(body, payload), {headers: {'x-clawrouter-upstream-provider': 'example'}});
    if (name === 'grounded_review') return reply({findings: [
      {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Use better.'},
    ]});
    const schema = body.response_format.json_schema.schema.properties.edits.items;
    assert.ok(schema.required.includes('endLine'));
    const prompt = JSON.parse(body.messages[1].content);
    return reply({edits: prompt.editableFiles.filter(file => name !== 'mentor_revision' || file.path === 'a.txt').map(file => ({
      path: file.path, startLine: 1, endLine: 1, replace: name === 'mentor_revision' ? 'better\n' : 'fixed\n',
    }))});
  }});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.files.find(file => file.path === 'a.txt').content, 'better\n');
  assert.equal(result.files.find(file => file.path === 'b.txt').content, 'fixed\n');
});


test('CLI forwards optional finding indentation normalization with canonical source quotes', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.normalizeFindingIndentation = true;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 1, quote: '  fixed', reason: 'Use the better form.'},
    ]});
    assert.equal(JSON.parse(body.messages[1].content).findings[0].quote, 'fixed');
    return mentorResponse(body, {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]});
  }, calls)});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.admissions[0].normalizedQuotes, 1);
  assert.equal(result.files[0].content, 'better\n');
});

test('CLI bounds mentor revisions to configured finding windows', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.revisionContextLines = 0;
  f.config.mentor.maxRevisionContextBytes = 8192;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Use the better form.'},
    ]});
    const prompt = JSON.parse(body.messages[1].content);
    assert.deepEqual(prompt.editableFiles.map(file => file.path), ['a.txt']);
    assert.deepEqual(prompt.editableFiles[0].windows, [{startLine: 1, endLine: 1}]);
    return mentorResponse(body, {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]});
  }, calls)});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.revisionContext.contextLines, 0);
  assert.equal(result.mentor.revisionContext.maxBytes, 8192);
});

test('CLI rejects invalid finding windows before output or spending', async t => {
  for (const value of [-1, 21, '0', 0.5]) {
    const f = await mentorFixture(t);
    f.config.mentor.revisionContextLines = value;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('no dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), /ENOENT/);
  }
});

test('CLI rejects invalid revision caps before output or spending', async t => {
  for (const value of [511, 262145, '8192', 8192.5]) {
    const f = await mentorFixture(t);
    f.config.mentor.maxRevisionContextBytes = value;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('no dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), /ENOENT/);
  }
});

test('CLI can select complete-file mentor revisions independently of initial edit mechanics', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.editFormat = 'full-file';
  f.config.options.completeLineIndentation = true;
  f.config.options.relocateUniqueSearch = true;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Improve.'},
    ]});
    assert.deepEqual(JSON.parse(body.messages[1].content).editableFiles.map(file => file.path), ['a.txt']);
    return mentorResponse(body, {files: [{path: 'a.txt', content: 'better\n'}]});
  }, calls)});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.revisionContext.mode, 'full-file');
  assert.equal(result.files.find(file => file.path === 'a.txt').content, 'better\n');
  assert.equal(result.files.find(file => file.path === 'b.txt').content, 'fixed\n');
});

test('CLI forwards the critic token cap independently of the revision worker', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.editFormat = 'full-file';
  f.config.mentor.maxCompletionTokens = 64;
  f.config.mentor.maxMentorCompletionTokens = 8;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) =>
    mentorResponse(body, name === 'grounded_review'
      ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Improve.'}]}
      : {files: [{path: 'a.txt', content: 'better\n'}]}), calls)});
  assert.equal(summary.passed, true);
  assert.deepEqual(calls.slice(-2).map(body => body.max_completion_tokens), [8, 64]);
});

test('CLI rejects invalid critic token caps before any dispatch', async t => {
  for (const value of [0, 32769, 1.5, '1024']) {
    const f = await mentorFixture(t);
    f.config.mentor.maxMentorCompletionTokens = value;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), /ENOENT/);
  }
});

test('CLI rejects incompatible mentor edit overrides before output or spending', async t => {
  for (const options of [
    {mentor: {editFormat: 'full-file', revisionContextLines: 0}},
    {mentor: {revisionContextLines: 0}, initial: {editFormat: 'full-file'}},
    {mentor: {editFormat: 'unknown'}},
    {mentor: {editFormat: 'anchored'}, initial: {editFormat: 'line-range', preserveLineBoundaries: true}},
    {mentor: {editFormat: 'line-range'}, initial: {completeLineIndentation: true}},
  ]) {
    const f = await mentorFixture(t);
    Object.assign(f.config.mentor, options.mentor);
    Object.assign(f.config.options, options.initial);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('no dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), /ENOENT/);
  }
});

test('non-object mentor config is rejected before computing an edit override', async t => {
  const f = await mentorFixture(t);
  f.config.mentor = null;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('no dispatch')}), /invalid_scoped_config/);
});

test('failed-only mentor skips review after a verified passing draft', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.when = 'failed';
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(() => assert.fail('unexpected review'), calls)});
  assert.equal(summary.passed, true);
  assert.equal(summary.costMicros, 40);
  assert.equal(calls.length, 2);
  assert.equal(summary.reviewStatus, 'not-run');
  assert.deepEqual(summary.mentorSummary, {reviewCalls: 0, revisionCalls: 0,
    beforePassed: true, afterPassed: true, artifactChanged: false});
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.reason, 'initial-verification-passed');
  assert.deepEqual(result.mentor.summary, summary.mentorSummary);
  assert.equal(result.failedCandidate, undefined);
});

for (const compilerFailure of [false, true]) test(`failed-only mentor repairs the admitted ${compilerFailure ? 'compiler' : 'test'} rejection directly`, async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.when = 'failed';
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export const verify = (files, {expectedTests}) => {
    const passed = files.every(file => file.content === 'fixed\\n');
    return passed ? {valid:true, passed:true, compilerPassed:true, assertions:expectedTests}
      : {valid:true, passed:false, compilerPassed:${!compilerFailure}, assertions:${compilerFailure ? 0 : 'expectedTests'}${compilerFailure ? ",kind:'compile-failed'" : ''}};
  };`);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), name = body.response_format.json_schema.name;calls.push(body);
    let payload;
    if (name === 'grounded_review') {
      assert.equal(JSON.parse(body.messages[1].content).verification.runtimePassed, false);
      payload = {findings: ['a.txt','b.txt'].map(path => ({path,startLine:1,quote:'draft',reason:'Use fixed.'}))};
    } else if (name === 'mentor_revision') payload = {edits:['a.txt','b.txt'].map(path => ({path,startLine:1,search:'draft\n',replace:'fixed\n'}))};
    else {
      assert.equal(body.model,'example/cheap');
      payload = {edits:JSON.parse(body.messages[1].content).editableFiles.map(file => ({path:file.path,startLine:1,search:'broken\n',replace:'draft\n'}))};
    }
    return Response.json(mentorResponse(body,payload),{headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(summary.passed,true);
  assert.equal(summary.costMicros,80);
  assert.equal(calls.length,4);
  assert.equal(summary.reviewStatus,'findings');
  assert.deepEqual(summary.mentorSummary, {reviewCalls: 1, revisionCalls: 1,
    beforePassed: false, afterPassed: true, artifactChanged: true});
  const result=await json(join(f.outputDirectory,'result.json'));
  assert.ok(result.files.every(file=>file.content==='fixed\n'));
  assert.equal(result.failedCandidate,undefined);
  assert.equal((await json(join(f.outputDirectory,'ledger.json'))).attempts.length,4);
});

test('failed-only mentor cannot review an unadmitted response', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.when = 'failed';await writeJson(f.configPath,f.config);
  const summary = await runScopedRepairFromConfig({...f,fetcher:async(_,options)=>{
    const body=JSON.parse(options.body);calls.push(body);
    return Response.json(mentorResponse(body,{}, {choices:[{finish_reason:'length',message:{role:'assistant',content:null}}]}),{headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(summary.passed,false);
  assert.equal(calls.length,2);
  const result=await json(join(f.outputDirectory,'result.json'));
  assert.equal(result.mentor.reason,'no-admitted-candidate');
  assert.deepEqual(summary.mentorSummary, {reviewCalls: 0, revisionCalls: 0,
    beforePassed: false, afterPassed: false, artifactChanged: null});
  assert.equal(result.files,null);
});

test('invalid mentor trigger fails before spending', async t => {
  const f=await mentorFixture(t);f.config.mentor.when='always';await writeJson(f.configPath,f.config);
  let calls=0;
  await assert.rejects(runScopedRepairFromConfig({...f,fetcher:async()=>{calls++;assert.fail('unexpected call');}}),/invalid_scoped_config/);
  assert.equal(calls,0);
});

test('failed-only mentor preserves an unknown review charge and stops', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.when = 'failed';
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export const verify = (files, {expectedTests}) =>
    ({valid:true, passed:false, compilerPassed:true, assertions:expectedTests});`);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body =>
    mentorResponse(body, {findings:[]}, {usage:undefined}), calls)}), /scoped_repair_failed/);
  assert.equal(calls.length, 3);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts[2].costMicros, null);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code:'ENOENT'});
});


for (const [failed, cap, review] of [[false, 32768, true], [true, 32768, true], [false, 512, true], [false, 32768, false]]) test(`Go context reaches the ${failed ? 'failed' : 'passing'} candidate within ${cap} bytes (mentor=${review})`, async t => {
  const f = await fixture(t);
  await mkdir(join(f.root, 'repo', 'command'));
  const source = 'package command\nfunc status() { broken() }\n';
  const helper = 'package command\nfunc determineBaseRepo() {}\nfunc broken() {}\n';
  await writeFile(join(f.root, 'repo', 'command/pr.go'), source);
  await writeFile(join(f.root, 'repo', 'command/root.go'), helper);
  await writeFile(join(f.root, 'verify.mjs'), `export async function verify() {return {valid:true,passed:${!failed},compilerPassed:true,assertions:2};}`);
  f.config.files = ['command/pr.go', 'command/root.go'];
  discover(f.config, {readOnlyPaths: ['command/root.go']});
  f.config.options.requireCompilerVerification = true;
  f.config.goDependencyContext = true;
  if (review) f.config.mentor = {model:'example/strong',workerModel:'example/cheap',
    when:failed?'failed':'passed',maxContextBytes:cap,maxCompletionTokens:32,maxMentorCompletionTokens:32};
  await writeJson(f.configPath, f.config);
  const calls = [];
  await runScopedRepairFromConfig({...f, fetcher:async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    if (body.response_format.type === 'json_object') return discoveryResponse({action:'select',
      editPaths:['command/pr.go'],readOnlyPaths:[],selectors:['command/pr.go']});
    if (body.response_format.json_schema.name === 'grounded_review') {
      const prompt = JSON.parse(body.messages[1].content);
      assert.deepEqual(Object.keys(prompt.candidateDigests), ['command/pr.go']);
      assert.equal(prompt.contextFiles[0].path, 'command/root.go');
      assert.match(prompt.contextFiles[0].content, /determineBaseRepo/);
      return Response.json(mentorResponse(body, {findings:[]}), {headers:{'x-clawrouter-upstream-provider':'example'}});
    }
    assert.equal(JSON.parse(body.messages[1].content).readOnlyFiles[0].path, 'command/root.go');
    return Response.json(mentorResponse(body, {edits:[{path:'command/pr.go',startLine:2,
      search:'func status() { broken() }\n',replace:'func status() { determineBaseRepo() }\n'}]}),
      {headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(calls.length, !review || cap === 512 ? 2 : 3);
  assert.deepEqual((await json(join(f.outputDirectory, 'go-discovery-context.json'))).added.map(row=>row.path), ['command/root.go']);
  if (review) {
    const evidence = await json(join(f.outputDirectory, 'go-context.json'));
    assert.deepEqual(Object.keys(evidence.contextDigests), ['command/root.go']);
    assert.equal(JSON.stringify(evidence).includes('func determineBaseRepo'), false);
  }
  else await assert.rejects(readFile(join(f.outputDirectory, 'go-context.json')), {code:'ENOENT'});
  assert.equal(await readFile(join(f.root, 'repo', 'command/root.go'), 'utf8'), helper);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, !review || cap === 512 ? 2 : 3);
  if (cap === 512) assert.equal((await json(join(f.outputDirectory, 'result.json'))).mentor.context.status, 'too-large');
});

for (const value of [true, 'true', 1, null]) test(`invalid Go mentor context option ${JSON.stringify(value)} fails before spending`, async t => {
  const f = await mentorFixture(t);
  f.config.goDependencyContext = value;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f,fetcher:()=>assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
  await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code:'ENOENT'});
});


test('disabled Go context keeps all existing request bytes', async t => {
  const requests = [];
  for (const enabled of [undefined, false]) {
    const f = await mentorFixture(t), calls = [];
    if (enabled !== undefined) f.config.goDependencyContext = enabled;
    await writeJson(f.configPath, f.config);
    await runScopedRepairFromConfig({...f, fetcher:mentorFetcher(body=>mentorResponse(body,{findings:[]}),calls)});
    requests.push(calls);
    await assert.rejects(readFile(join(f.outputDirectory, 'go-context.json')), {code:'ENOENT'});
  }
  assert.deepEqual(requests[0], requests[1]);
});


test('Go context rejects oversized unselected source before any spending', async t => {
  const f = await mentorFixture(t);
  await writeFile(join(f.root, 'repo', 'unselected.txt'), 'x'.repeat(262145));
  f.config.files.push('unselected.txt');
  discover(f.config);
  f.config.goDependencyContext = true;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher:()=>assert.fail('unexpected dispatch')}), /invalid_go_context_file/);
  await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code:'ENOENT'});
});


test('CLI discovery exposes the final selection menu only when opted in', async t => {
  for (const enabled of [undefined, false, true]) {
    const f = await fixture(t);
    discover(f.config, {maxTurns: 2, ...(enabled === undefined ? {} : {finalSelectionMenu: enabled})});
    await writeJson(f.configPath, f.config);
    const requests = [], actions = [{action: 'list'}, discovered];
    await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
      const body = JSON.parse(options.body);requests.push(body);
      return body.response_format.type === 'json_object' ? discoveryResponse(actions.shift()) : fetcher(url, options);
    }});
    assert.equal(requests.length, 4);
    const selection = await json(join(f.outputDirectory, 'discovery.json'));
    assert.equal(selection.finalSelectionMenu, enabled === true ? true : undefined);
    const last = JSON.parse(requests[1].messages.at(-1).content);
    if (enabled) assert.deepEqual(last.finalSelectionMenu.files.map(file => file.path).sort(), ['a.txt', 'b.txt']);
    else assert.equal(last.finalSelectionMenu, undefined);
  }
});


test('CLI opts into exact search-label recovery without changing replacements or source files', async t => {
  const f = await fixture(t);
  f.config.options.recoverSearchLabels = true;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const result = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    calls++;
    const body = response(JSON.parse(options.body));
    const edits = JSON.parse(body.choices[0].message.content).edits;
    for (const edit of edits) edit.search = '1|broken\n';
    body.choices[0].message.content = JSON.stringify({edits});
    return Response.json(body, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(result.passed, true);
  assert.equal(calls, 2);
  assert.equal(result.costMicros, 40);
  assert.deepEqual((await json(join(f.outputDirectory, 'result.json'))).files.map(file => file.content), ['fixed\n', 'fixed\n']);
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), 'broken\n');
});

test('CLI keeps search-label recovery disabled by default', async t => {
  const f = await fixture(t);
  await writeJson(f.configPath, f.config);
  const result = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = response(JSON.parse(options.body));
    const edits = JSON.parse(body.choices[0].message.content).edits;
    for (const edit of edits) edit.search = '1|broken\n';
    body.choices[0].message.content = JSON.stringify({edits});
    return Response.json(body, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(result.passed, false);
});

test('CLI rejects invalid label recovery before dispatch, including discovery jobs', async t => {
  for (const discovery of [false, true]) {
    for (const options of [{recoverSearchLabels: 'true'}, {recoverSearchLabels: true, editFormat: 'line-range'}]) {
      const f = await fixture(t);
      if (discovery) discover(f.config);
      Object.assign(f.config.options, options);
      await writeJson(f.configPath, f.config);
      await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
    }
  }
});

test('CLI forwards opt-in partial indentation completion to scoped workers', async t => {
  const f = await fixture(t, `export const verify = (files, {expectedTests}) => ({valid: true,
    passed: files.every(file => file.content === '    fixed\\n'), assertions: expectedTests});`);
  for (const path of f.config.files) await writeFile(join(f.root, 'repo', path), '    broken\n');
  f.config.options.completePartialLineIndentation = true;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const result = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    calls++;
    const body = response(JSON.parse(options.body));
    const edits = JSON.parse(body.choices[0].message.content).edits;
    for (const edit of edits) {edit.search = '  broken\n'; edit.replace = '  fixed\n';}
    body.choices[0].message.content = JSON.stringify({edits});
    return Response.json(body, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(result.passed, true);
  assert.equal(calls, 2);
  assert.equal(result.costMicros, 40);
});

test('CLI rejects invalid partial indentation options before dispatch', async t => {
  for (const discovery of [false, true]) {
    for (const options of [{completePartialLineIndentation: 'true'},
      {completePartialLineIndentation: true, editFormat: 'line-range'}]) {
      const f = await fixture(t);
      if (discovery) discover(f.config);
      Object.assign(f.config.options, options);
      await writeJson(f.configPath, f.config);
      await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}),
        /invalid_scoped_config/);
    }
  }
});

test('CLI full-file workers publish verified files without changing the source checkout', async t => {
  const f = await fixture(t);
  f.config.options.editFormat = 'full-file';
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    assert.equal(prompt.editableFiles.length, 1);
    assert.equal(prompt.editableFiles[0].content, 'broken\n');
    const value = response(body);
    value.choices[0].message.content = JSON.stringify({files: prompt.editableFiles.map(file => ({path: file.path, content: 'fixed\n'}))});
    return Response.json(value, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.costMicros, 40);
  assert.deepEqual((await json(join(f.outputDirectory, 'result.json'))).files.map(file => file.content), ['fixed\n', 'fixed\n']);
  assert.equal(await readFile(join(f.root, 'repo/a.txt'), 'utf8'), 'broken\n');
});

test('CLI rejects full-file discovery and line recovery options before dispatch', async t => {
  for (const mutate of [
    config => discover(config),
    config => {config.options.completeLineIndentation = true;},
    config => {config.options.completePartialLineIndentation = true;},
    config => {config.options.recoverSearchLabels = true;},
    config => {config.options.preserveLineBoundaries = true;},
    config => {config.options.relocateUniqueSearch = true;},
  ]) {
    const f = await fixture(t);
    f.config.options.editFormat = 'full-file'; mutate(f.config);
    await writeJson(f.configPath, f.config);
    let calls = 0;
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: async () => {calls++; throw new Error('unexpected');}}), /invalid_scoped_config/);
    assert.equal(calls, 0);
  }
});

test('CLI mentor inherits full-file mode for a verified revision', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.options.editFormat = 'full-file';
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    const name = body.response_format.json_schema.name; calls.push(name);
    const payload = name === 'grounded_review'
      ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Use the better implementation.'}]}
      : {files: prompt.editableFiles.map(file => ({path: file.path, content: name === 'mentor_revision' ? 'better\n' : 'fixed\n'}))};
    if (name === 'mentor_revision') assert.ok(body.response_format.json_schema.schema.properties.files);
    return Response.json(mentorResponse(body, payload), {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.deepEqual(calls, ['scoped_repair', 'scoped_repair', 'grounded_review', 'mentor_revision']);
  assert.deepEqual((await json(join(f.outputDirectory, 'result.json'))).files.map(file => file.content), ['better\n', 'fixed\n']);
});

for (const enabled of [false, true]) test(`CLI credit fallback is explicit: ${enabled}`, async t => {
  const f = await mentorFixture(t), calls = [];
  if (enabled) f.config.mentor.retainVerifiedOnCreditError = true;
  await writeJson(f.configPath, f.config);
  const run = runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), name = body.response_format.json_schema.name;
    calls.push(name);
    if (name === 'grounded_review') return Response.json({type: 'error', error: {
      type: 'invalid_request_error', message: 'Your credit balance is too low.',
    }}, {status: 400, headers: {'x-clawrouter-upstream-provider': 'example', 'x-clawrouter-request-id': 'req_credit_rejected'}});
    return Response.json(response(body), {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  if (!enabled) await assert.rejects(run, /scoped_repair_failed/);
  else {
    const summary = await run;
    assert.equal(summary.passed, true);
    assert.equal(summary.reviewStatus, 'unavailable');
    assert.deepEqual(summary.mentorSummary, {reviewCalls: 1, revisionCalls: 0,
      beforePassed: true, afterPassed: true, artifactChanged: false});
    assert.equal(summary.budgetBlocked, true);
    const result = await json(join(f.outputDirectory, 'result.json'));
    assert.ok(result.files.every(file => file.content === 'fixed\n'));
    assert.equal(result.mentor.reason, 'reviewer-insufficient-credit');
    assert.equal(result.mentor.budgetBlocked, true);
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    const held = ledger.attempts.find(attempt => attempt.costMicros === null);
    assert.equal(ledger.blocked, true);
    assert.equal(summary.unknownCostMicros, held.reservationMicros);
    assert.equal(summary.costMicros, ledger.attempts.reduce((total, attempt) => total + (attempt.costMicros ?? attempt.reservationMicros), 0));
  }
  assert.equal(calls.length, 3);
  assert.equal(calls.filter(name => name === 'grounded_review').length, 1);
});

test('CLI rejects a nonboolean credit fallback before spending', async t => {
  const f = await mentorFixture(t);
  f.config.mentor.retainVerifiedOnCreditError = 'true';
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('must not dispatch')}), /invalid_scoped_config/);
});

for (const enabled of [false, true]) test(`CLI forwards exact review quote relocation: ${enabled}`, async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.relocateUniqueFindingQuotes = enabled;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 2, quote: 'fixed', reason: 'Use the better value.'},
    ]});
    assert.equal(JSON.parse(body.messages[1].content).findings[0].startLine, 1);
    return mentorResponse(body, {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]});
  }, calls)});
  assert.equal(summary.reviewStatus, enabled ? 'findings' : 'rejected');
  assert.equal(calls.length, enabled ? 4 : 3);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.files.find(file => file.path === 'a.txt').content, enabled ? 'better\n' : 'fixed\n');
  if (enabled) assert.equal(result.mentor.admissions[0].relocatedQuotes, 1);
});

test('CLI rejects a nonboolean review relocation option before spending', async t => {
  const f = await mentorFixture(t);
  f.config.mentor.relocateUniqueFindingQuotes = 'true';
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('must not dispatch')}), /invalid_scoped_config/);
});

for (const rejected of [false, true]) test(`CLI reports reviewer-only activity after ${rejected ? 'rejected findings' : 'an empty review'}`, async t => {
  const f = await mentorFixture(t), calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher(body => mentorResponse(body,
    {findings: rejected ? [{path: 'a.txt', startLine: 1, quote: 'not current source', reason: 'Change it.'}] : []}), calls)});
  assert.equal(summary.reviewStatus, rejected ? 'rejected' : 'empty');
  assert.deepEqual(summary.mentorSummary, {reviewCalls: 1, revisionCalls: 0,
    beforePassed: true, afterPassed: true, artifactChanged: false});
  assert.equal(calls.length, 3);
});

for (const fails of [false, true]) test(`CLI distinguishes a revision call from ${fails ? 'a returned artifact' : 'changed source'}`, async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.editFormat = 'full-file';
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export const verify = (files, {expectedTests}) =>
    ({valid:true, passed:files.every(file => file.content === 'fixed\\n'), compilerPassed:true, assertions:expectedTests});`);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => mentorResponse(body,
    name === 'grounded_review'
      ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Check this line.'}]}
      : {files: [{path: 'a.txt', content: fails ? 'bad\n' : 'fixed\n'}]}), calls)});
  assert.deepEqual(summary.mentorSummary, {reviewCalls: 1, revisionCalls: 1,
    beforePassed: true, afterPassed: !fails, artifactChanged: fails ? null : false});
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.mentor.summary, summary.mentorSummary);
});

test('CLI counts repair retries without implying a changed final artifact', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.editFormat = 'full-file';
  f.config.mentor.maxRepairAttempts = 1;
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export const verify = (files, {expectedTests}) =>
    ({valid:true, passed:files.every(file => file.content === 'fixed\\n'), compilerPassed:true, assertions:expectedTests});`);
  let revisions = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => mentorResponse(body,
    name === 'grounded_review'
      ? {findings: [{path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Check this line.'}]}
      : {files: [{path: 'a.txt', content: ++revisions === 1 ? 'bad\n' : 'fixed\n'}]}), calls)});
  assert.deepEqual(summary.mentorSummary, {reviewCalls: 1, revisionCalls: 2,
    beforePassed: true, afterPassed: true, artifactChanged: false});
  assert.equal(calls.length, 5);
});


test('CLI retains a complete failed initial candidate without paying for fallback', async t => {
  const f = await fixture(t, `export const verify = (_files, {expectedTests}) => ({valid:true, passed:false, assertions:expectedTests});`);
  f.config.options.initialOnly = true;
  await writeJson(f.configPath, f.config);
  const models = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
    models.push(JSON.parse(options.body).model);
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, false);
  assert.equal(summary.failedCandidateRetained, true);
  assert.deepEqual(models, ['example/cheap', 'example/cheap']);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.files, null);
  assert.deepEqual(result.failedCandidate.files, f.config.files.map(path => ({path, content:'fixed\n'})));
  assert.equal(result.failedCandidate.verification.passed, false);
  assert.deepEqual(Object.keys(result.sourceDigests), f.config.files);
  assert.deepEqual(result.sourceDigests, (await json(join(f.outputDirectory, 'inputs.json'))).sourceDigests);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, 2);
  assert.equal(ledger.blocked, false);
  assert.equal(summary.costMicros, ledger.attempts.reduce((sum, attempt) => sum + attempt.costMicros, 0));
  for (const path of f.config.files) assert.equal(await readFile(join(f.root, 'repo', path), 'utf8'), 'broken\n');
});

test('CLI initial-only mode preserves a failed joint draft and reports passing drafts normally', async t => {
  for (const passed of [false, true]) {
    const f = await fixture(t, `export const verify = (_files, {expectedTests}) => ({valid:true, passed:${passed}, assertions:expectedTests});`);
    Object.assign(f.config.options, {initialOnly:true, initialStrategy:'joint'});
    await writeJson(f.configPath, f.config);
    let calls = 0;
    const summary = await runScopedRepairFromConfig({...f, fetcher: async (url, options) => {
      calls++; return fetcher(url, options);
    }});
    assert.equal(calls, 1);
    assert.equal(summary.passed, passed);
    assert.equal(summary.failedCandidateRetained, !passed);
    const result = await json(join(f.outputDirectory, 'result.json'));
    assert.equal(Boolean(result.failedCandidate), !passed);
    assert.equal(Array.isArray(result.files), passed);
  }
});

test('CLI initial-only mode keeps configured worker repairs within the same paid draft', async t => {
  const f = await fixture(t, `export const verify = (_files, {phase, expectedTests}) => ({valid:true, passed:phase==='worker-repair', assertions:expectedTests,
    ...(phase==='initial'?{workerRepair:{path:'a.txt',feedback:'check the candidate again'}}:{})});`);
  Object.assign(f.config.options, {initialOnly:true, repairWorkerOnTestFailure:true, workerRepairSource:'candidate'});
  await writeJson(f.configPath, f.config);
  const models = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body); models.push(body.model);
    const payload = response(body);
    if (models.length === 3) payload.choices[0].message.content = '{"edits":[]}';
    return Response.json(payload, {headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.deepEqual(models, ['example/cheap', 'example/cheap', 'example/cheap']);
  assert.equal(summary.passed, true);
  assert.equal(summary.failedCandidateRetained, false);
});

test('CLI initial-only mode never persists a partial or unaccounted candidate', async t => {
  for (const unknown of [false, true]) {
    const f = await fixture(t);
    f.config.options.initialOnly = true;
    await writeJson(f.configPath, f.config);
    let calls = 0;
    const run = runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
      calls++; const payload = response(JSON.parse(options.body));
      if (unknown) delete payload.usage;
      else if (calls === 1) payload.choices[0] = {finish_reason:'length', message:{role:'assistant',content:''}};
      return Response.json(payload, {headers:{'x-clawrouter-upstream-provider':'example'}});
    }});
    if (unknown) {
      await assert.rejects(run, /scoped_repair_failed/);
      assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).blocked, true);
      await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), /ENOENT/);
    } else {
      const summary = await run;
      assert.equal(summary.passed, false);
      assert.equal(summary.failedCandidateRetained, false);
      assert.equal((await json(join(f.outputDirectory, 'result.json'))).failedCandidate, undefined);
    }
    assert.equal(calls, 2);
  }
});

test('CLI rejects invalid initial-only values and incompatible workflows before spending', async t => {
  for (const value of ['true', 1, null, {}]) {
    const f = await fixture(t);
    f.config.options.initialOnly = value;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher:()=>assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), /ENOENT/);
  }
  for (const mode of ['discovery','mentor']) {
    const f = mode === 'mentor' ? await mentorFixture(t) : await fixture(t);
    if (mode === 'discovery') discover(f.config);
    f.config.options.initialOnly = true;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher:()=>assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
  }
});

test('explicitly disabling initial-only preserves the existing fallback result', async t => {
  const f = await fixture(t, `export const verify = (_files, {expectedTests}) => ({valid:true, passed:false, assertions:expectedTests});`);
  f.config.options.initialOnly = false;
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher:async (url, options)=>{calls++;return fetcher(url,options);}});
  assert.equal(calls, 3);
  assert.equal(summary.passed, false);
  assert.equal(summary.failedCandidateRetained, undefined);
  assert.equal((await json(join(f.outputDirectory, 'result.json'))).failedCandidate, undefined);
});


test('CLI retains a verified complete candidate assembled after a truncated peer', async t => {
  const f = await fixture(t, `export const verify = (_files, {expectedTests}) => ({valid:true, passed:false, assertions:expectedTests});`);
  Object.assign(f.config.options, {initialOnly:true, verifyCompletedWorkersOnTruncation:true});
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const payload = response(JSON.parse(options.body));
    if (++calls === 1) payload.choices[0] = {finish_reason:'length', message:{role:'assistant',content:''}};
    return Response.json(payload, {headers:{'x-clawrouter-upstream-provider':'example'}});
  }});
  assert.equal(calls, 2);
  assert.equal(summary.passed, false);
  assert.equal(summary.failedCandidateRetained, true);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.failedCandidate.files, [{path:'a.txt',content:'broken\n'},{path:'b.txt',content:'fixed\n'}]);
  assert.deepEqual(result.failedCandidate.verification.omittedWorkerIds, ['worker-0']);
  assert.equal(result.failedCandidate.verification.passed, false);
});

async function retainedResumeFixture(t) {
  const f = await fixture(t, `export function verify(files, {expectedTests}) {
    return {valid: true, passed: false, assertions: expectedTests};
  }`);
  f.config.options.initialOnly = true;
  await writeJson(f.configPath, f.config);
  await runScopedRepairFromConfig({...f, fetcher});
  const savedDirectory = f.outputDirectory;
  const savedLedger = await json(join(savedDirectory, 'ledger.json'));
  f.config.resumeFrom = './result';
  f.config.options.workerRepairSource = 'candidate';
  f.config.budget.priorCostMicros = savedLedger.spentOrReservedMicros;
  f.config.budget.campaignBudgetMicros = f.config.budget.priorCostMicros + f.config.budget.trialBudgetMicros;
  f.outputDirectory = join(f.root, 'resumed');
  await writeJson(f.configPath, f.config);
  return {...f, savedDirectory};
}

test('CLI resumes a retained draft with fresh verification and no generation calls', async t => {
  const f = await retainedResumeFixture(t);
  const prior = await readFile(join(f.savedDirectory, 'result.json'));
  await writeFile(join(f.root, 'verify.mjs'), verifier);
  const summary = await runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected generation')});
  assert.equal(summary.passed, true);
  assert.equal(summary.resumed, true);
  assert.equal(summary.costMicros, 0);
  assert.equal(summary.spentOrReservedMicros, f.config.budget.priorCostMicros);
  assert.equal(summary.attempts, 0);
  const inputs = await json(join(f.outputDirectory, 'inputs.json'));
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(inputs.resume.spentOrReservedMicros, f.config.budget.priorCostMicros);
  assert.deepEqual(inputs.resume.candidateDigests, result.resumedInitialCandidate.expectedDigests);
  assert.deepEqual(await readFile(join(f.savedDirectory, 'result.json')), prior);
  assert.equal(await readFile(join(f.root, 'repo/a.txt'), 'utf8'), 'broken\n');
});

test('CLI repairs a resumed failed draft without regenerating initial workers', async t => {
  const f = await retainedResumeFixture(t);
  f.config.options.repairWorkerOnTestFailure = true;
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export function verify(files, {phase, expectedTests}) {
    return {valid: true, passed: phase === 'worker-repair', assertions: expectedTests,
      ...(phase === 'initial' ? {workerRepair: {path: 'a.txt', feedback: 'repair this retained draft'}} : {})};
  }`);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.match(JSON.stringify(body), /fixed/);
    const payload = response(body);
    payload.choices[0].message.content = '{"edits":[]}';
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(calls, 1);
  assert.equal(summary.passed, true);
  assert.equal(summary.resumed, true);
  assert.equal(summary.spentOrReservedMicros, f.config.budget.priorCostMicros + summary.costMicros);
});

test('CLI verifies a saved draft and can restart one worker from the frozen original', async t => {
  const f = await retainedResumeFixture(t);
  Object.assign(f.config.options, {workerRepairSource: 'original', repairWorkerOnTestFailure: true});
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export function verify(files, {phase, expectedTests}) {
    const values = Object.fromEntries(files.map(file => [file.path, file.content.trim()]));
    if (phase === 'initial' && values['a.txt'] === 'fixed' && values['b.txt'] === 'fixed') {
      return {valid: true, passed: false, assertions: expectedTests,
        workerRepair: {path: 'a.txt', feedback: 'package assertion failed for the first file'}};
    }
    return {valid: true, passed: values['a.txt'] === 'restored' && values['b.txt'] === 'fixed', assertions: expectedTests};
  }`);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    calls++;
    const body = JSON.parse(options.body);
    const prompt = JSON.parse(body.messages[1].content);
    assert.deepEqual(prompt.editableFiles.map(file => file.path), ['a.txt']);
    assert.match(prompt.editableFiles[0].content, /broken/);
    assert.deepEqual(body.messages.map(message => message.role), ['system', 'user', 'user']);
    assert.match(body.messages.at(-1).content, /package assertion failed for the first file/);
    const payload = response(body);
    payload.choices[0].message.content = JSON.stringify({edits: [
      {path: 'a.txt', startLine: 1, search: 'broken\n', replace: 'restored\n'},
    ]});
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(calls, 1);
  assert.equal(summary.passed, true);
  assert.equal(summary.resumed, true);
  assert.equal(summary.attempts, 1);
  assert.equal(summary.spentOrReservedMicros, f.config.budget.priorCostMicros + summary.costMicros);
});

test('a resumed worker can read a new regression test while editing its assigned file', async t => {
  const f = await retainedResumeFixture(t);
  const testPath = 'regression.txt', content = 'backend-only updates must keep serving';
  await writeFile(join(f.root, 'repo', testPath), content);
  f.config.resumeContextFiles = [testPath];
  f.config.options.repairWorkerOnTestFailure = true;
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export function verify(files, {phase, expectedTests}) {
    return {valid: true, passed: phase === 'worker-repair', assertions: expectedTests,
      workerRepair: {path: 'a.txt', feedback: 'consult the regression test'}};
  }`);
  const summary = await runScopedRepairFromConfig({...f, fetcher: async (_, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    assert.deepEqual(prompt.editableFiles.map(file => file.path), ['a.txt']);
    assert.deepEqual(prompt.readOnlyFiles.find(file => file.path === testPath), {path: testPath, content});
    const payload = response(body);
    payload.choices[0].message.content = '{"edits":[]}';
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.attempts, 1);
  const inputs = await json(join(f.outputDirectory, 'inputs.json'));
  assert.deepEqual(inputs.resume.addedContextPaths, [testPath]);
  assert.equal(inputs.contextDigests[testPath], createHash('sha256').update(content).digest('hex'));
});

test('CLI rejects incompatible resume options before dispatch', async t => {
  for (const change of [config => {config.resumeFrom = 4;}, config => {delete config.options.initialOnly;},
    config => {delete config.options.workerRepairSource;}, config => {config.options.initialStrategy = 'joint';},
    config => {config.discovery = {};}, config => {config.mentor = {};},
    config => {config.resumeContextFiles = ['a.txt'];},
    config => {config.resumeContextFiles = ['../outside'];},
    config => {delete config.resumeFrom; config.resumeContextFiles = ['test.txt'];}]) {
    const f = await retainedResumeFixture(t);
    change(f.config);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('CLI rejects stale or incomplete saved drafts before output creation', async t => {
  const changes = [
    async f => writeFile(join(f.root, 'repo/a.txt'), 'changed\n'),
    async f => {const v = await json(join(f.savedDirectory, 'inputs.json')); v.contextDigests = {'foreign.txt': 'bad'}; await writeJson(join(f.savedDirectory, 'inputs.json'), v);},
    async f => {const v = await json(join(f.savedDirectory, 'result.json')); v.sourceDigests['a.txt'] = 'bad'; await writeJson(join(f.savedDirectory, 'result.json'), v);},
    async f => {const v = await json(join(f.savedDirectory, 'result.json')); v.passed = true; await writeJson(join(f.savedDirectory, 'result.json'), v);},
    async f => {const v = await json(join(f.savedDirectory, 'result.json')); v.failedCandidate.files.pop(); await writeJson(join(f.savedDirectory, 'result.json'), v);},
    async f => {const v = await json(join(f.savedDirectory, 'result.json')); v.failedCandidate.files[1] = v.failedCandidate.files[0]; await writeJson(join(f.savedDirectory, 'result.json'), v);},
    async f => {const v = await json(join(f.savedDirectory, 'result.json')); v.failedCandidate.files[0].path = '../foreign'; await writeJson(join(f.savedDirectory, 'result.json'), v);},
    async f => {const v = await json(join(f.savedDirectory, 'result.json')); v.failedCandidate.files[0].content = 'x'.repeat(524289); await writeJson(join(f.savedDirectory, 'result.json'), v);},
    async f => writeFile(join(f.savedDirectory, 'result.json'), '{'),
    async f => writeFile(join(f.savedDirectory, 'result.json'), Buffer.from([0xff])),
    async f => writeFile(join(f.savedDirectory, 'result.json'), 'x'.repeat(8 * 1024 * 1024 + 1)),
    async f => {await rm(join(f.savedDirectory, 'result.json')); await symlink(join(f.root, 'job.json'), join(f.savedDirectory, 'result.json'));},
  ];
  for (const change of changes) {
    const f = await retainedResumeFixture(t);
    await change(f);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_resume/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('CLI rejects unknown, undercounted and inconsistent prior spend before dispatch', async t => {
  const changes = [ledger => {ledger.blocked = true;}, ledger => {ledger.version = 2;},
    ledger => {ledger.attempts[0].costMicros = null;}, ledger => {ledger.attempts[0].reservationMicros = 0;},
    ledger => {ledger.spentOrReservedMicros--;}, ledger => {ledger.budget.priorCostMicros--;},
    ledger => {ledger.attempts[0].costMicros--;}, ledger => {ledger.attempts[0].costMicros = -1;},
    ledger => {ledger.budget.trialBudgetMicros = 0;}];
  for (const change of changes) {
    const f = await retainedResumeFixture(t);
    const ledger = await json(join(f.savedDirectory, 'ledger.json'));
    change(ledger);
    await writeJson(join(f.savedDirectory, 'ledger.json'), ledger);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_resume/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
  const f = await retainedResumeFixture(t);
  f.config.budget.priorCostMicros--;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_resume/);
});

test('CLI resume binds the actual read-only context bytes', async t => {
  const f = await fixture(t, `export function verify(files, {expectedTests}) {
    return {valid: true, passed: false, assertions: expectedTests};
  }`);
  await writeFile(join(f.root, 'repo/context.txt'), 'first context\n');
  f.config.contextFiles = ['context.txt'];
  f.config.options.initialOnly = true;
  await writeJson(f.configPath, f.config);
  await runScopedRepairFromConfig({...f, fetcher});
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  f.config.resumeFrom = './result';
  f.config.options.workerRepairSource = 'candidate';
  f.config.budget.priorCostMicros = ledger.spentOrReservedMicros;
  f.config.budget.campaignBudgetMicros += ledger.spentOrReservedMicros;
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'repo/context.txt'), 'changed context\n');
  f.outputDirectory = join(f.root, 'resumed');
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected dispatch')}), /invalid_scoped_resume/);
  await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
});

test('CLI drains a cancelled resumed repair and preserves its uncertain cost', async t => {
  const f = await retainedResumeFixture(t);
  f.config.options.repairWorkerOnTestFailure = true;
  await writeJson(f.configPath, f.config);
  await writeFile(join(f.root, 'verify.mjs'), `export function verify(files, {expectedTests}) {
    return {valid: true, passed: false, assertions: expectedTests,
      workerRepair: {path: 'a.txt', feedback: 'repair the retained draft'}};
  }`);
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, signal: controller.signal, fetcher: async () => {
    calls++;
    controller.abort();
    throw new Error('connection lost after dispatch');
  }}), /scoped_repair_aborted/);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts.length, 1);
  assert.equal(ledger.attempts[0].costMicros, null);
  assert.equal(ledger.spentOrReservedMicros, f.config.budget.priorCostMicros + ledger.attempts[0].reservationMicros);
});

function sequential(config) {
  const models = config.workers.map(worker => worker.model);
  delete config.workers;
  delete config.fallbackModel;
  config.options.requireCompilerVerification = true;
  config.sequential = {stages: config.files.map((path, index) => ({
    id: 'stage-' + index, path, model: models[index], instruction: 'Fix only ' + path + '.',
    expectedTests: index === config.files.length - 1 ? config.expectedTests : 1,
  }))};
}

const sequentialVerifier = `import {appendFile} from 'node:fs/promises';
export async function verify(files, {root, stage, index, final, expectedTests}) {
  await appendFile(root + '/verification.jsonl', JSON.stringify({stage, index, final, expectedTests, files}) + '\\n');
  return {valid: true, compilerPassed: true, assertions: expectedTests,
    passed: files[0].content === 'fixed\\n' && (!final || files.every(file => file.content === 'fixed\\n'))};
}`;

test('sequential CLI preserves the shared brief, verified handoff and per-stage checks', async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  await writeJson(f.configPath, f.config);
  const calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    calls.push({body, prompt});
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.completedStages, 2);
  assert.equal(summary.stageCount, 2);
  assert.equal(summary.attempts, 2);
  assert.equal(summary.costMicros, 40);
  assert.equal(summary.spentOrReservedMicros, 140);
  assert.equal(summary.costBasis, 'gateway_client_estimate');
  assert.deepEqual(calls.map(c => c.body.model), ['example/cheap', 'example/cheap']);
  assert.deepEqual(calls[1].prompt.readOnlyFiles, [{path: 'a.txt', content: 'fixed\n'}]);
  assert.equal(calls[0].prompt.instruction, f.config.instruction + '\n\nFix only a.txt.');
  const checked = (await readFile(join(f.root, 'repo/verification.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(checked.map(c => [c.stage, c.index, c.final, c.expectedTests]), [
    ['stage-0', 0, false, 1], ['stage-1', 1, true, 2],
  ]);
  assert.deepEqual(checked.map(c => c.files.map(f => f.content)), [['fixed\n', 'broken\n'], ['fixed\n', 'fixed\n']]);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.deepEqual(result.steps.map(s => s.publicPassed), [false, true]);
  assert.deepEqual(result.files.map(f => f.content), ['fixed\n', 'fixed\n']);
  assert.equal(result.preflights.length, 2);
  assert.equal(result.workerResults.length, 2);
  assert.equal(await readFile(join(f.root, 'repo/a.txt'), 'utf8'), 'broken\n');
});

test('sequential CLI reports a failed final stage without accepting the intermediate pass', async t => {
  const f = await fixture(t, `export function verify(files, {final, expectedTests}) {
    return {valid: true, compilerPassed: true, passed: !final, assertions: expectedTests};
  }`);
  sequential(f.config);
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher});
  assert.equal(summary.passed, false);
  assert.equal(summary.completedStages, 1);
  assert.equal(summary.attempts, 2);
  assert.equal(summary.costMicros, 40);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.files, null);
  assert.deepEqual(result.steps.map(s => s.publicPassed), [false, false]);
});

test('sequential CLI rejects incompatible modes and malformed later stages before spending', async t => {
  for (const mutate of [
    c => { delete c.options.requireCompilerVerification; },
    c => { c.workers = []; },
    c => { c.fallbackModel = 'example/strong'; },
    c => { c.mentor = {}; },
    c => { c.discovery = {}; },
    c => { c.workerRepairModel = 'example/strong'; },
    c => { c.options.initialStrategy = 'joint'; },
    c => { c.options.initialStrategy = 'scoped'; },
    c => { c.options.initialOnly = true; },
    c => { c.options.initialOnly = false; },
    c => { c.options.repairWorkerOnTestFailure = true; },
    c => { c.options.workerRepairSource = 'candidate'; },
    c => { c.options.verifyCompletedWorkersOnTruncation = true; },
    c => { c.sequential.stages[1].path = 'a.txt'; },
    c => { c.sequential.stages[1].id = 'stage-0'; },
    c => { c.sequential.stages[1].model = ''; },
    c => { c.sequential.stages[1].expectedTests = 3; },
    c => { c.sequential.stages[1].instruction = ''; },
    c => { c.sequential.stages[1].sourceWindows = [{startLine: 0, endLine: 1}]; },
    c => { c.sequential.stages[1].maxCompletionTokens = null; },
  ]) {
    const f = await fixture(t, sequentialVerifier);
    sequential(f.config); mutate(f.config);
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected model call')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('sequential CLI preflights an unavailable later model before the first request', async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  f.config.sequential.stages[1].model = 'example/absent';
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected model call')}), /invalid_scoped_catalog/);
  await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
});

for (const declared of [true, false]) test(`sequential CLI uses the ${declared ? 'catalog' : 'configured'} field per endpoint`, async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  f.config.sequential.stages[1].model = 'example/strong';
  f.config.sequential.stages[1].maxCompletionTokens = 48;
  if (declared) {
    const scoped = structuredClone(catalog);
    const provider = scoped.providers[0];
    provider.routes.push({...provider.routes[0], endpoint: 'alternate',
      outputTokenLimit: {field: 'max_tokens', minimum: 1, maximum: 64}});
    provider.offers.find(offer => offer.modelId === 'example/strong').endpoint = 'alternate';
    await writeJson(f.catalogPath, scoped);
  } else {
    f.config.outputTokenFields = {'example/strong': 'max_tokens'};
  }
  await writeJson(f.configPath, f.config);
  const bodies = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    bodies.push(JSON.parse(options.body));
    return fetcher(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(bodies[0].max_completion_tokens, 32);
  assert.equal(bodies[0].max_tokens, undefined);
  assert.equal(bodies[1].max_tokens, 48);
  assert.equal(bodies[1].max_completion_tokens, undefined);
});

test('opposing scoped token field fails before any worker dispatch', async t => {
  const f = await fixture(t), scoped = structuredClone(catalog);
  scoped.providers[0].routes[0].outputTokenLimit = {field: 'max_tokens', minimum: 1, maximum: 64};
  f.config.outputTokenFields = {'example/strong': 'max_completion_tokens'};
  await writeJson(f.catalogPath, scoped);
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => { calls++; }}), /invalid_scoped_gateway/);
  assert.equal(calls, 0);
});

test('sequential CLI composes ordinary and native Messages workers', async t => {
  const f = await nativeFixture(t);
  await writeFile(join(f.root, 'verify.mjs'), sequentialVerifier);
  sequential(f.config);
  f.config.outputTokenFields = {'example/cheap': 'max_tokens'};
  await writeJson(f.configPath, f.config);
  const routes = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    routes.push(url);
    assert.equal(JSON.parse(options.body).max_tokens, 32);
    return mixedFetch(url, options);
  }});
  assert.equal(summary.passed, true);
  assert.equal(routes.length, 2);
  assert.ok(routes[0].endsWith('/v1/chat/completions'));
  assert.ok(routes[1].endsWith('/v1/native/anthropic/v1/messages'));
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 2);
});

test('sequential CLI retains an unknown charge without dispatching the next stage', async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  await writeJson(f.configPath, f.config);
  let calls = 0;
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => { calls++; throw Error('lost connection'); }}), /scoped_repair_failed/);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.blocked, true);
  assert.equal(ledger.attempts.length, 1);
  assert.equal(ledger.attempts[0].costMicros, null);
  assert.ok(ledger.attempts[0].reservationMicros > 0);
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('sequential CLI drains a cancelled verifier before writing terminal failure', async t => {
  const f = await fixture(t, `export async function verify(files, {expectedTests}) {
    process.emit('fusion-sequential-verifier-started');
    await new Promise(resolve => setTimeout(resolve, 30));
    process.emit('fusion-sequential-verifier-finished');
    return {valid: true, compilerPassed: true, passed: true, assertions: expectedTests};
  }`);
  sequential(f.config);
  await writeJson(f.configPath, f.config);
  const controller = new AbortController(); let finished = false, calls = 0;
  const abort = () => controller.abort(), complete = () => { finished = true; };
  process.once('fusion-sequential-verifier-started', abort);
  process.once('fusion-sequential-verifier-finished', complete);
  t.after(() => {
    process.removeListener('fusion-sequential-verifier-started', abort);
    process.removeListener('fusion-sequential-verifier-finished', complete);
  });
  await assert.rejects(runScopedRepairFromConfig({...f, signal: controller.signal,
    fetcher: (...args) => { calls++; return fetcher(...args); }}), /scoped_repair_aborted/);
  assert.equal(finished, true);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, 1);
  assert.equal(ledger.attempts[0].costMicros, 20);
  assert.equal((await json(join(f.outputDirectory, 'failure.json'))).error, 'scoped_repair_aborted');
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});

test('sequential command-line execution reserves each HTTP call after the prior verified stage', async t => {
  const f = await fixture(t, sequentialVerifier), requests = [], errors = [];
  sequential(f.config);
  await writeJson(f.configPath, f.config);
  const server = createServer(async (request, reply) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      requests.push(body);
      const ledger = await json(join(f.outputDirectory, 'ledger.json'));
      assert.equal(ledger.attempts.length, requests.length);
      assert.equal(ledger.attempts.at(-1).costMicros, null);
      assert.ok(ledger.attempts.at(-1).reservationMicros > 0);
      if (requests.length === 2) {
        assert.equal(ledger.attempts[0].costMicros, 20);
        assert.deepEqual(JSON.parse(body.messages[1].content).readOnlyFiles, [{path: 'a.txt', content: 'fixed\n'}]);
        const checked = (await readFile(join(f.root, 'repo/verification.jsonl'), 'utf8')).trim().split('\n');
        assert.equal(checked.length, 1);
      }
      reply.writeHead(200, {'content-type': 'application/json', 'x-clawrouter-upstream-provider': 'example'});
      reply.end(JSON.stringify(response(body)));
    } catch (error) { errors.push(error); reply.writeHead(500); reply.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const {stdout, stderr} = await execute(process.execPath, [cli, '--config', f.configPath, '--catalog', f.catalogPath, '--out', f.outputDirectory],
    {env: {...process.env, CLAWROUTER_API_KEY: f.apiKey, CLAWROUTER_BASE_URL: `http://127.0.0.1:${server.address().port}`}});
  assert.deepEqual(errors, []);
  assert.equal(stderr, '');
  const summary = JSON.parse(stdout);
  assert.equal(summary.passed, true);
  assert.equal(summary.completedStages, 2);
  assert.equal(summary.stageCount, 2);
  assert.equal(summary.costMicros, 40);
  assert.equal(requests.length, 2);
});

test('CLI forwards explicitly raised review and revision caps', async t => {
  const f = await mentorFixture(t), calls = [];
  f.config.mentor.maxContextBytes = 262144;
  f.config.mentor.maxRevisionContextBytes = 262144;
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher: mentorFetcher((body, name) => {
    if (name === 'grounded_review') return mentorResponse(body, {findings: [
      {path: 'a.txt', startLine: 1, quote: 'fixed', reason: 'Use the better form.'},
    ]});
    return mentorResponse(body, {edits: [{path: 'a.txt', startLine: 1, search: 'fixed\n', replace: 'better\n'}]});
  }, calls)});
  assert.equal(summary.passed, true);
  assert.equal(calls.length, 4);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.mentor.context.maxBytes, 262144);
  assert.equal(result.mentor.revisionContext.maxBytes, 262144);
});

test('CLI rejects review caps above the raised limit before spending', async t => {
  const f = await mentorFixture(t);
  f.config.mentor.maxContextBytes = 262145;
  await writeJson(f.configPath, f.config);
  await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('no dispatch')}), /invalid_scoped_config/);
  await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), /ENOENT/);
});

test('sequential CLI fallback restarts the full task after a rejected final stage', async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  f.config.sequential.fallback = {model: 'example/strong', maxCompletionTokens: 48, reasoningEffort: null};
  f.config.outputTokenFields = {'example/strong': 'max_tokens'};
  await writeJson(f.configPath, f.config);
  const calls = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const body = JSON.parse(options.body), prompt = JSON.parse(body.messages[1].content);
    calls.push({body, prompt});
    const payload = response(body);
    if (calls.length === 2) payload.choices[0].message.content = '{"edits":[]}';
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.selected, 'fallback');
  assert.equal(summary.fallbackReason, 'verification');
  assert.equal(summary.completedStages, 1);
  assert.equal(summary.stageCount, 2);
  assert.equal(summary.attempts, 3);
  assert.equal(summary.costMicros, 60);
  assert.equal(summary.spentOrReservedMicros, 160);
  assert.deepEqual(calls.map(c => c.body.model), ['example/cheap', 'example/cheap', 'example/strong']);
  assert.equal(calls[2].body.max_tokens, 48);
  assert.equal(calls[2].body.max_completion_tokens, undefined);
  assert.equal(calls[2].body.reasoning_effort, undefined);
  assert.equal(calls[2].prompt.instruction, f.config.instruction);
  assert.deepEqual(calls[2].prompt.editableFiles.map(f => f.content), ['1|broken\n', '1|broken\n']);
  const checks = (await readFile(join(f.root, 'repo/verification.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(checks.map(c => [c.stage, c.index, c.final, c.expectedTests]), [
    ['stage-0', 0, false, 1], ['stage-1', 1, true, 2], ['fallback', 2, true, 2],
  ]);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.sequence.publicPassed, false);
  assert.equal(result.sequence.workerResults.length, 2);
  assert.equal(result.fallback.passed, true);
  assert.deepEqual(result.files.map(f => f.content), ['fixed\n', 'fixed\n']);
  assert.equal((await json(join(f.outputDirectory, 'ledger.json'))).attempts.length, 3);
  assert.equal(await readFile(join(f.root, 'repo/a.txt'), 'utf8'), 'broken\n');
});

test('sequential CLI configured fallback stays unused after a passing sequence', async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  f.config.sequential.fallback = {model: 'example/strong'};
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher});
  assert.equal(summary.passed, true);
  assert.equal(summary.selected, 'sequence');
  assert.equal(summary.completedStages, 2);
  assert.equal(summary.attempts, 2);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.fallback, null);
  assert.equal(result.fallbackReason, null);
  assert.equal(result.sequence.publicPassed, true);
});

test('sequential CLI fallback supports an ordinary stage named fallback and native fallback routing', async t => {
  const f = await nativeFixture(t);
  await writeFile(join(f.root, 'verify.mjs'), sequentialVerifier);
  sequential(f.config);
  f.config.sequential.stages.forEach(stage => { stage.model = 'example/cheap'; });
  f.config.sequential.stages[0].id = 'fallback';
  f.config.sequential.fallback = {model: 'anthropic/native', maxCompletionTokens: 40, reasoningEffort: 'low'};
  await writeJson(f.configPath, f.config);
  const routes = [];
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    routes.push(url);
    if (routes.length === 2) {
      const payload = response(JSON.parse(options.body));
      payload.choices[0].message.content = '{"edits":[]}';
      return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
    }
    if (routes.length === 3) assert.equal(JSON.parse(options.body).max_tokens, 40);
    return mixedFetch(url, options);
  }});
  assert.equal(summary.selected, 'fallback');
  assert.equal(summary.completedStages, 1);
  assert.equal(routes.length, 3);
  assert.ok(routes[2].endsWith('/v1/native/anthropic/v1/messages'));
  const checks = (await readFile(join(f.root, 'repo/verification.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(checks.map(c => [c.stage, c.expectedTests]), [['fallback', 1], ['stage-1', 2], ['fallback', 2]]);
});

test('sequential CLI rejects invalid fallback settings before creating output or spending', async t => {
  for (const fallback of [null, [], {}, {model: ''}, {model: 'example/strong', instruction: 'override'},
    {model: 'example/strong', verify: 'custom'}, {model: 'example/strong', maxCompletionTokens: 0},
    {model: 'example/strong', maxCompletionTokens: null}, {model: 'example/strong', reasoningEffort: 'invalid'},
    {model: 'anthropic/native', reasoningEffort: 'none'}]) {
    const f = await nativeFixture(t);
    sequential(f.config);
    f.config.sequential.fallback = fallback;
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected call')}), /invalid_scoped_config/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('sequential CLI rejects an unavailable or unpriced fallback before calls', async t => {
  for (const unpriced of [false, true]) {
    const f = await fixture(t, sequentialVerifier);
    sequential(f.config);
    f.config.sequential.fallback = {model: unpriced ? 'example/strong' : 'example/absent'};
    if (unpriced) {
      const source = structuredClone(catalog);
      delete source.providers[0].models[1].pricing;
      await writeJson(f.catalogPath, source);
    }
    await writeJson(f.configPath, f.config);
    await assert.rejects(runScopedRepairFromConfig({...f, fetcher: () => assert.fail('unexpected call')}), /invalid_scoped_catalog/);
    await assert.rejects(readFile(join(f.outputDirectory, 'ledger.json')), {code: 'ENOENT'});
  }
});

test('sequential CLI fallback does not retry uncertainty, refusal, truncation or incomplete verification', async t => {
  for (const mode of ['unknown', 'refusal', 'truncated', 'incomplete']) {
    const f = await fixture(t, mode === 'incomplete'
      ? 'export function verify() { return {valid: true, compilerPassed: true, passed: false, assertions: 0}; }'
      : sequentialVerifier);
    sequential(f.config);
    f.config.sequential.fallback = {model: 'example/strong'};
    await writeJson(f.configPath, f.config);
    let calls = 0;
    const run = runScopedRepairFromConfig({...f, fetcher: (url, options) => {
      calls++;
      if (mode === 'unknown') throw Error('lost connection');
      const payload = response(JSON.parse(options.body));
      if (mode === 'refusal') payload.choices[0].message = {role: 'assistant', content: null, refusal: 'No'};
      if (mode === 'truncated') payload.choices[0].finish_reason = 'length';
      return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
    }});
    if (mode === 'truncated') {
      const summary = await run;
      assert.equal(summary.passed, false);
      assert.equal(summary.selected, null);
      assert.equal((await json(join(f.outputDirectory, 'result.json'))).fallback, null);
    } else await assert.rejects(run, /scoped_repair_failed/);
    assert.equal(calls, 1);
    const ledger = await json(join(f.outputDirectory, 'ledger.json'));
    assert.equal(ledger.attempts.length, 1);
    assert.equal(ledger.blocked, mode === 'unknown');
    if (mode !== 'truncated') await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
  }
});

test('sequential CLI fallback preserves failure without accepting an artifact', async t => {
  const f = await fixture(t, `export function verify(files, {expectedTests}) {
    return {valid: true, compilerPassed: true, passed: false, assertions: expectedTests};
  }`);
  sequential(f.config);
  f.config.sequential.fallback = {model: 'example/strong'};
  await writeJson(f.configPath, f.config);
  const summary = await runScopedRepairFromConfig({...f, fetcher});
  assert.equal(summary.passed, false);
  assert.equal(summary.selected, null);
  assert.equal(summary.completedStages, 0);
  assert.equal(summary.attempts, 2);
  const result = await json(join(f.outputDirectory, 'result.json'));
  assert.equal(result.files, null);
  assert.equal(result.fallback.passed, false);
  assert.equal(result.sequence.publicPassed, false);
  assert.equal(result.costMicros, 40);
});

test('sequential CLI fallback drains a cancelled verifier without another call', async t => {
  const f = await fixture(t, `export async function verify(files, {expectedTests}) {
    process.emit('fusion-sequential-verifier-started');
    await new Promise(resolve => setTimeout(resolve, 30));
    process.emit('fusion-sequential-verifier-finished');
    return {valid: true, compilerPassed: true, passed: true, assertions: expectedTests};
  }`);
  sequential(f.config);
  f.config.sequential.fallback = {model: 'example/strong'};
  await writeJson(f.configPath, f.config);
  const controller = new AbortController(); let finished = false, calls = 0;
  const abort = () => controller.abort(), complete = () => { finished = true; };
  process.once('fusion-sequential-verifier-started', abort);
  process.once('fusion-sequential-verifier-finished', complete);
  t.after(() => {
    process.removeListener('fusion-sequential-verifier-started', abort);
    process.removeListener('fusion-sequential-verifier-finished', complete);
  });
  await assert.rejects(runScopedRepairFromConfig({...f, signal: controller.signal,
    fetcher: (...args) => { calls++; return fetcher(...args); }}), /scoped_repair_aborted/);
  assert.equal(finished, true);
  assert.equal(calls, 1);
  const ledger = await json(join(f.outputDirectory, 'ledger.json'));
  assert.equal(ledger.attempts.length, 1);
  assert.equal(ledger.attempts[0].costMicros, 20);
  assert.equal((await json(join(f.outputDirectory, 'failure.json'))).error, 'scoped_repair_aborted');
  await assert.rejects(readFile(join(f.outputDirectory, 'result.json')), {code: 'ENOENT'});
});


test('sequential CLI fallback retries a source rejection without verifying rejected edits', async t => {
  const f = await fixture(t, sequentialVerifier);
  sequential(f.config);
  f.config.sequential.fallback = {model: 'example/strong'};
  await writeJson(f.configPath, f.config);
  let calls = 0;
  const summary = await runScopedRepairFromConfig({...f, fetcher: (url, options) => {
    const payload = response(JSON.parse(options.body));
    if (++calls === 1) payload.choices[0].message.content = JSON.stringify({edits: [
      {path: 'a.txt', startLine: 1, search: 'missing', replace: 'fixed'},
    ]});
    return Response.json(payload, {headers: {'x-clawrouter-upstream-provider': 'example'}});
  }});
  assert.equal(summary.passed, true);
  assert.equal(summary.fallbackReason, 'edit-admission');
  assert.equal(summary.completedStages, 0);
  assert.equal(calls, 2);
  const checks = (await readFile(join(f.root, 'repo/verification.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(checks.length, 1);
  assert.equal(checks[0].stage, 'fallback');
  assert.equal(checks[0].expectedTests, 2);
});
