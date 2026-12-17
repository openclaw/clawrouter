import assert from 'node:assert/strict';
import test from 'node:test';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';
import {runGatewayMentoredRepair} from '../scripts/fusion-gateway-mentored-repair.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';

function setup({answer} = {}) {
  const requests = [];
  const ledger = new SpendLedger({trialBudgetMicros: 1000, campaignBudgetMicros: 1000, priorCostMicros: 0}, async () => {});
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'test-key', fetcher: async (_, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    return Response.json({model: 'upstream', service_tier: 'default',
      choices: [{message: {role: 'assistant', content: JSON.stringify(answer ? answer(body, requests.length) : {findings: []})}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }});
  return {requests, config: {transport, ledger, trialId: 'mentor-test',
    pricing: {costBasis: 'gateway_client_estimate', pins: [{model: 'example/model'}], quote: () => 100, estimate: () => 5},
    task: {editPaths: ['a.js']}, originals: [{path: 'a.js', content: 'old'}], files: [{path: 'a.js', content: 'new'}],
    instruction: 'repair a.js', models: {mentor: 'example/model', worker: 'example/model'}, expectedTests: 1,
    verify: async () => ({valid: true, passed: true, compilerPassed: true, assertions: 1})}};
}

test('verifier feedback is read and bounded exactly once', async () => {
  const {config} = setup();
  let reads = 0;
  config.verify = async () => ({valid: true, passed: true, compilerPassed: true, assertions: 1,
    get feedback() { reads++; return reads === 1 ? undefined : {unvalidated: true}; }});
  assert.equal((await runGatewayMentoredRepair(config)).passed, true);
  assert.equal(reads, 1);
});

test('direct adapter waits for an aborted verifier to finish cleanup', async () => {
  const {config, requests} = setup(), controller = new AbortController();
  let started, release, cleaned = false, settled = false;
  const active = new Promise(resolve => { started = resolve; });
  const finish = new Promise(resolve => { release = resolve; });
  config.verify = async () => {
    started();
    await finish;
    cleaned = true;
    return {valid: true, passed: true, compilerPassed: true, assertions: 1};
  };
  const running = runGatewayMentoredRepair({...config, signal: controller.signal});
  running.then(() => { settled = true; }, () => { settled = true; });
  await active;
  controller.abort();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(requests.length, 0);
  release();
  await assert.rejects(running, /abort/i);
  assert.equal(cleaned, true);
});

test('partial, escaped and duplicate inventories fail before dispatch', async () => {
  for (const override of [
    {task: {editPaths: ['a.js', 'b.js']}},
    {task: {editPaths: ['../a.js']}},
    {task: {editPaths: ['a.js', 'a.js']}},
    {files: [{path: 'different.js', content: 'new'}]},
  ]) {
    const {config, requests} = setup();
    await assert.rejects(runGatewayMentoredRepair({...config, ...override}));
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});


test('ordinary wire fields count toward the cap before any reservation', async () => {
  const first = setup(), result = await runGatewayMentoredRepair(first.config);
  assert.ok(result.context.wireBytes > result.context.requestBytes);
  const second = setup();
  const rejected = await runGatewayMentoredRepair({...second.config, maxContextBytes: result.context.requestBytes});
  assert.equal(rejected.reviewStatus, 'rejected');
  assert.equal(rejected.context.wireBytes, result.context.wireBytes);
  assert.equal(second.requests.length, 0);
  assert.equal(second.config.ledger.attempts.length, 0);
});


test('conclusive failed initial recheck never spends on a mentor', async () => {
  for (const receipt of [
    {valid: true, passed: false, compilerPassed: true, assertions: 1},
    {kind: 'compile-failed', valid: true, passed: false, compilerPassed: false, assertions: 0},
  ]) {
    const {config, requests} = setup();
    await assert.rejects(runGatewayMentoredRepair({...config, verify: async () => receipt}), /gateway_mentor_initial_failed/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});


test('multiline findings derive their end line from the exact quote', async () => {
  const quote = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].join('\n');
  const {config, requests} = setup({answer: (body, call) => {
    if (call === 1) {
      const schema = body.response_format.json_schema.schema.properties.findings.items;
      assert.equal(Object.hasOwn(schema.properties, 'endLine'), false);
      assert.deepEqual(schema.required, ['path', 'startLine', 'quote', 'reason']);
      return {findings: [{path: 'a.js', startLine: 1, quote, reason: 'Check this region.'}]};
    }
    const finding = JSON.parse(body.messages[1].content).findings[0];
    assert.equal(finding.endLine, 7);
    assert.equal(finding.quote, quote);
    return {edits: [{path: 'a.js', startLine: 1, search: 'a\n', replace: 'better\n'}]};
  }});
  config.files = [{path: 'a.js', content: quote}];
  const result = await runGatewayMentoredRepair(config);
  assert.equal(result.reviewStatus, 'findings');
  assert.equal(result.findingCount, 1);
  assert.equal(requests.length, 2);
  assert.equal(result.files[0].content, 'better\n' + quote.slice(2));
});

test('derived ranges still reject shifted, oversized and extra-field findings', async () => {
  for (const finding of [
    {path: 'a.js', startLine: 2, quote: 'new', reason: 'wrong start'},
    {path: 'a.js', startLine: 1, quote: 'new\noutside', reason: 'past file end'},
    {path: 'a.js', startLine: 1, quote: 'new', reason: 'extra range', endLine: 1},
    {path: 'a.js', startLine: Number.MAX_SAFE_INTEGER, quote: 'new\nnew', reason: 'overflow'},
  ]) {
    const {config, requests} = setup({answer: () => ({findings: [finding]})});
    const result = await runGatewayMentoredRepair(config);
    assert.equal(result.reviewStatus, 'rejected');
    assert.equal(requests.length, 1);
  }
});

test('exact quotes outside the visible window cannot authorize a revision', async () => {
  const padding = 'keep\n'.repeat(200);
  const {config, requests} = setup({answer: () => ({findings: [
    {path: 'a.js', startLine: 1, quote: 'keep', reason: 'Outside the changed region.'},
  ]})});
  config.originals = [{path: 'a.js', content: padding + 'old'}];
  config.files = [{path: 'a.js', content: padding + 'new'}];
  const result = await runGatewayMentoredRepair(config);
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(requests.length, 1);
});


test('explicit failed-candidate review shares complete verification feedback with the mentor', async () => {
  const {config, requests} = setup({answer: (body, call) => {
    if (call === 1) {
      const prompt = JSON.parse(body.messages[1].content);
      assert.equal(prompt.verification.runtimePassed, false);
      assert.equal(prompt.verification.compilerPassed, true);
      assert.equal(prompt.verification.feedback, 'Expected fixed.');
      return {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Use the required value.'}]};
    }
    return {edits: [{path: 'a.js', startLine: 1, search: 'new', replace: 'fixed'}]};
  }});
  config.verify = async (files, {phase}) => ({valid: true, passed: phase !== 'mentor-initial', compilerPassed: true,
    assertions: 1, feedback: 'Expected fixed.'});
  const result = await runGatewayMentoredRepair({...config, reviewFailedCandidate: true});
  assert.equal(result.passed, true);
  assert.equal(result.files[0].content, 'fixed');
  assert.equal(result.costMicros, 10);
  assert.equal(requests.length, 2);
  assert.deepEqual(result.verifications.map(row => row.passed), [false, true]);
});

test('empty failed-candidate review stays failed and cannot buy a revision', async () => {
  const {config, requests} = setup();
  config.verify = async () => ({kind: 'compile-failed', valid: true, passed: false, compilerPassed: false, assertions: 0});
  const result = await runGatewayMentoredRepair({...config, reviewFailedCandidate: true});
  assert.equal(result.passed, false);
  assert.equal(result.files, null);
  assert.equal(result.reviewStatus, 'empty');
  assert.equal(requests.length, 1);
});

test('failed-candidate opt-in does not accept incomplete verification or invalid options', async () => {
  for (const changes of [
    {reviewFailedCandidate: 'yes'},
    {reviewFailedCandidate: true, verify: async () => ({valid: true, passed: false, compilerPassed: true, assertions: 0})},
  ]) {
    const {config, requests} = setup();
    await assert.rejects(runGatewayMentoredRepair({...config, ...changes}));
    assert.equal(requests.length, 0);
  }
});


function distantState(config) {
  config.originals = [{path: 'a.js', content: 'const cache = {};\n' + '// preserve\n'.repeat(60) + 'old'}];
  config.files = [{path: 'a.js', content: config.originals[0].content.replace('old', 'new')}];
  return {...config, contextMode: 'prefer-full-after'};
}

test('full-after admits an exact finding outside the former changed-region window', async () => {
  const {config, requests} = setup({answer: (body, call) => call === 1 ? {findings: [
    {path: 'a.js', startLine: 1, quote: 'const cache = {};', reason: 'Inherited keys need consideration.'},
  ]} : {edits: [{path: 'a.js', startLine: 1, search: 'const cache = {};', replace: 'const cache = Object.create(null);'}]}});
  const result = await runGatewayMentoredRepair({...distantState(config), maxRepairAttempts: 0});
  assert.equal(result.findingCount, 1);
  assert.equal(result.admissions[0].status, 'admitted');
  assert.equal(result.context.selection.selectedMode, 'full-after');
  assert.equal(requests.length, 2);
  assert.match(result.files[0].content, /^const cache = Object.create/);
});

test('full-after falls back on complete request overhead before dispatch', async () => {
  const first = setup();
  const full = await runGatewayMentoredRepair(distantState(first.config));
  const second = setup();
  const result = await runGatewayMentoredRepair({...distantState(second.config), maxContextBytes: full.context.requestBytes - 1});
  assert.equal(result.reviewStatus, 'empty');
  assert.equal(result.context.selection.fallbackReason, 'request-too-large');
  assert.equal(result.context.selection.selectedMode, 'changed-regions');
  assert.equal(second.requests.length, 1);
  assert.equal(second.config.ledger.attempts.length, 1);
  assert.equal(JSON.parse(second.requests[0].messages[1].content).context.files[0].after.startLine > 1, true);
});

test('full-after falls back on transformed wire overhead without reserving the discarded request', async () => {
  const {config, requests} = setup();
  const original = config.transport, prepared = [], handles = new WeakMap();
  config.transport = {...original, prepare(body) {
    const handle = original.prepare(body), context = JSON.parse(body.messages[1].content).context;
    prepared.push(context.coverage.kind);
    const wrapped = {...handle, requestBytes: handle.requestBytes + (context.coverage.kind === 'full-candidate' ? 32768 : 0)};
    handles.set(wrapped, handle);
    return wrapped;
  }, send: (handle, options) => original.send(handles.get(handle), options)};
  const result = await runGatewayMentoredRepair(distantState(config));
  assert.deepEqual(prepared, ['full-candidate', 'all-changed-regions']);
  assert.equal(result.context.selection.fallbackReason, 'wire-too-large');
  assert.equal(result.reviewStatus, 'empty');
  assert.equal(requests.length, 1);
  assert.equal(config.ledger.attempts.length, 1);
});

test('null mentor and revision efforts omit the field on both wire requests', async () => {
  const {config, requests} = setup({answer: (body, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Use the revised value.'}]}
    : {edits: [{path: 'a.js', startLine: 1, search: 'new', replace: 'better'}]}});
  const result = await runGatewayMentoredRepair({...config, mentorReasoningEffort: null, workerReasoningEffort: null});
  assert.equal(result.passed, true);
  assert.equal(result.files[0].content, 'better');
  assert.equal(requests.length, 2);
  assert.ok(requests.every(body => !Object.hasOwn(body, 'reasoning_effort')));
  assert.equal(config.ledger.total(), 10);
});

test('omitting mentor effort options preserves the explicit default wire body', async () => {
  const implicit = setup(), explicit = setup();
  await runGatewayMentoredRepair(implicit.config);
  await runGatewayMentoredRepair({...explicit.config, mentorReasoningEffort: 'low', workerReasoningEffort: 'medium'});
  assert.deepEqual(implicit.requests, explicit.requests);
});

test('line-range mentor revisions preserve current-source boundaries without search text', async () => {
  const {config, requests} = setup({answer: (body, call) => {
    if (call === 1) return {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Revise this line.'}]};
    const schema = body.response_format.json_schema.schema.properties.edits.items;
    assert.ok(schema.required.includes('endLine'));
    assert.equal(Object.hasOwn(schema.properties, 'search'), false);
    return {edits: [{path: 'a.js', startLine: 1, endLine: 1, replace: 'better'}]};
  }});
  config.originals = [{path: 'a.js', content: 'old\nkeep\n'}];
  config.files = [{path: 'a.js', content: 'new\nkeep\n'}];
  const result = await runGatewayMentoredRepair({...config, editFormat: 'line-range', preserveLineBoundaries: true});
  assert.equal(result.passed, true);
  assert.equal(result.files[0].content, 'better\nkeep\n');
  assert.equal(requests.length, 2);
  assert.equal(config.ledger.total(), 10);
});

test('line-range mentor revisions reject escaped paths and invalid ranges', async () => {
  for (const edit of [
    {path: 'other.js', startLine: 1, endLine: 1, replace: 'better'},
    {path: 'a.js', startLine: 0, endLine: 1, replace: 'better'},
    {path: 'a.js', startLine: 1, endLine: 3, replace: 'better'},
  ]) {
    const {config, requests} = setup({answer: (body, call) => call === 1
      ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Revise.'}]} : {edits: [edit]}});
    const result = await runGatewayMentoredRepair({...config, editFormat: 'line-range'});
    assert.equal(result.passed, false);
    assert.equal(result.files, null);
    assert.ok(result.admissions.some(row => row.stage === 'worker-revision' && row.reason === 'invalid_edits'));
    assert.equal(requests.length, 2);
  }
});

test('invalid mentor edit options fail before verification or spending', async () => {
  for (const options of [
    {editFormat: 'guess'}, {preserveLineBoundaries: true},
    {editFormat: 'line-range', completeLineIndentation: true},
    {editFormat: 'line-range', preserveLineBoundaries: 'yes'},
  ]) {
    const {config, requests} = setup();
    config.verify = () => assert.fail('must reject before verification');
    await assert.rejects(runGatewayMentoredRepair({...config, ...options}), /invalid_gateway_mentor/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});


test('opt-in finding indentation normalization uses the exact declared source range', async () => {
  const source = '    if (weeks) {\n      days += weeks * 7\n    }';
  const quoted = '  if (weeks) {\n    days += weeks * 7\n  }';
  for (const enabled of [false, true]) {
    const {config, requests} = setup({answer: (body, call) => {
      if (call === 1) return {findings: [{path: 'a.js', startLine: 1, quote: quoted, reason: 'Add numerically.'}]};
      assert.equal(JSON.parse(body.messages[1].content).findings[0].quote, source);
      return {edits: [{path: 'a.js', startLine: 1, search: source, replace: 'fixed'}]};
    }});
    config.files = [{path: 'a.js', content: source}];
    const result = await runGatewayMentoredRepair({...config, normalizeFindingIndentation: enabled});
    assert.equal(result.reviewStatus, enabled ? 'findings' : 'rejected');
    assert.equal(requests.length, enabled ? 2 : 1);
    if (enabled) assert.equal(result.admissions[0].normalizedQuotes, 1);
  }
});

test('finding indentation normalization cannot change tokens, relocate, or quote blank lines', async () => {
  for (const finding of [
    {startLine: 1, quote: 'days += weeks * 8'},
    {startLine: 1, quote: 'days +=  weeks * 7'},
    {startLine: 2, quote: 'days += weeks * 7'},
    {startLine: 2, quote: '  '},
    {startLine: 1, quote: 'days += weeks * 7\nextra'},
  ]) {
    const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', reason: 'Fix.', ...finding}]})});
    config.files = [{path: 'a.js', content: '      days += weeks * 7\n\n'}];
    const result = await runGatewayMentoredRepair({...config, normalizeFindingIndentation: true});
    assert.equal(result.reviewStatus, 'rejected');
    assert.equal(requests.length, 1);
  }
});

test('finding indentation normalization preserves CRLF and visible-window boundaries', async () => {
  const source = '  old\r\n  new\r\n';
  const {config, requests} = setup({answer: (body, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 2, quote: 'new\r', reason: 'Fix.'}]}
    : (assert.equal(JSON.parse(body.messages[1].content).findings[0].quote, '  new\r'), {edits: []})});
  config.files = [{path: 'a.js', content: source}];
  const result = await runGatewayMentoredRepair({...config, normalizeFindingIndentation: true});
  assert.equal(result.reviewStatus, 'findings');
  assert.equal(requests.length, 2);
  const outside = setup({answer: () => ({findings: [{path: 'a.js', startLine: 1, quote: 'keep', reason: 'Fix.'}]})});
  outside.config.originals = [{path: 'a.js', content: '  keep\n'.repeat(200) + 'old'}];
  outside.config.files = [{path: 'a.js', content: '  keep\n'.repeat(200) + 'new'}];
  assert.equal((await runGatewayMentoredRepair({...outside.config, normalizeFindingIndentation: true})).reviewStatus, 'rejected');
});

test('invalid finding indentation option fails before spending', async () => {
  const {config, requests} = setup();
  await assert.rejects(runGatewayMentoredRepair({...config, normalizeFindingIndentation: 'yes'}), /invalid_gateway_mentor/);
  assert.equal(requests.length, 0);
  assert.equal(config.ledger.total(), 0);
});
