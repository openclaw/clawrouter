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

test('read-only context reaches both reviewer and revision without granting edit authority', async () => {
  const contextFiles = [{path: 'helper.js', content: 'export const required = "fixed";'}];
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Match helper.js.'}]}
    : {edits: [{path: 'a.js', startLine: 1, search: 'new', replace: 'fixed'}]}});
  const result = await runGatewayMentoredRepair({...config, contextFiles});
  assert.equal(result.files[0].content, 'fixed');
  for (const request of requests) {
    assert.deepEqual(JSON.parse(request.messages[1].content).contextFiles, contextFiles);
    assert.match(request.messages[0].content, /read-only/i);
  }
  assert.deepEqual(requests[0].response_format.json_schema.schema.properties.findings.items.properties.path.enum, ['a.js']);
  assert.deepEqual(Object.keys(result.contextDigests), ['helper.js']);
});

test('invalid and overlapping context inventories fail before verification or spending', async () => {
  for (const contextFiles of [
    null, [{path: '../helper.js', content: 'x'}], [{path: 'a.js', content: 'x'}],
    [{path: 'helper.js', content: 'x'}, {path: 'helper.js', content: 'y'}],
    [{path: 'helper.js', content: 2}], [{path: 'helper.js', content: 'x', secret: 'discard me'}],
  ]) {
    const {config, requests} = setup();
    config.verify = () => assert.fail('invalid context must fail before verification');
    await assert.rejects(runGatewayMentoredRepair({...config, contextFiles}), /invalid_gateway_mentor_context/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});

test('context bytes participate in the complete reviewer request limit', async () => {
  const {config, requests} = setup();
  const result = await runGatewayMentoredRepair({...config, maxContextBytes: 4096,
    contextFiles: [{path: 'helper.js', content: 'x'.repeat(4096)}]});
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(result.context.status, 'too-large');
  assert.equal(requests.length, 0);
  assert.equal(config.ledger.total(), 0);
});

test('context is snapshotted before an asynchronous verifier can mutate caller input', async () => {
  const contextFiles = [{path: 'helper.js', content: 'original context'}];
  const {config, requests} = setup();
  const originalVerify = config.verify;
  config.verify = async (...args) => { contextFiles[0].content = 'mutated'; return originalVerify(...args); };
  await runGatewayMentoredRepair({...config, contextFiles});
  assert.equal(JSON.parse(requests[0].messages[1].content).contextFiles[0].content, 'original context');
});

test('context cannot authorize findings or revision edits outside the candidate', async () => {
  const contextFiles = [{path: 'helper.js', content: 'reference'}];
  const outsideFinding = setup({answer: () => ({findings: [
    {path: 'helper.js', startLine: 1, quote: 'reference', reason: 'Change this.'},
  ]})});
  const reviewed = await runGatewayMentoredRepair({...outsideFinding.config, contextFiles});
  assert.equal(reviewed.reviewStatus, 'rejected');
  assert.equal(outsideFinding.requests.length, 1);
  const outsideEdit = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix this.'}]}
    : {edits: [{path: 'helper.js', startLine: 1, search: 'reference', replace: 'changed'}]}});
  const revised = await runGatewayMentoredRepair({...outsideEdit.config, contextFiles, maxRepairAttempts: 0});
  assert.equal(revised.files, null);
  assert.equal(revised.admissions.at(-1).reason, 'invalid_edits');
});

test('read-only context also counts toward a smaller revision cap', async () => {
  const {config, requests} = setup({answer: () => ({findings: [
    {path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix this.'},
  ]})});
  const result = await runGatewayMentoredRepair({...config, maxContextBytes: 8192,
    maxRevisionContextBytes: 1024, contextFiles: [{path: 'helper.js', content: 'x'.repeat(2048)}]});
  assert.equal(requests.length, 1);
  assert.equal(config.ledger.total(), 5);
  assert.equal(result.admissions.at(-1).reason, 'revision_context_too_large');
});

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

test('finding windows preserve absolute coordinates and full-file hashes in both edit formats', async () => {
  for (const editFormat of ['anchored', 'line-range']) {
    const content = Array.from({length: 30}, (_, i) => `line-${i + 1}\n`).join('');
    const {config, requests} = setup({answer: (body, call) => {
      if (call === 1) return {findings: [{path: 'a.js', startLine: 15, quote: 'line-15', reason: 'Revise.'}]};
      const prompt = JSON.parse(body.messages[1].content);
      assert.deepEqual(prompt.editableFiles[0].windows, [{startLine: 14, endLine: 16}]);
      assert.equal(prompt.editableFiles[0].lineCount, 30);
      assert.equal(prompt.editableFiles[0].content, '14|line-14\n15|line-15\n16|line-16\n');
      assert.equal(prompt.editableFiles[0].sha256, config.originalDigest);
      return {edits: [{path: 'a.js', startLine: 15, ...(editFormat === 'anchored'
        ? {search: 'line-15\n'} : {endLine: 15}), replace: 'fixed\n'}]};
    }});
    config.files = [{path: 'a.js', content}];
    config.originals = structuredClone(config.files);
    config.originalDigest = (await import('../scripts/fusion-workloads.mjs')).hash(content);
    const result = await runGatewayMentoredRepair({...config, editFormat, revisionContextLines: 1});
    assert.equal(result.passed, true);
    assert.equal(result.files[0].content, content.replace('line-15\n', 'fixed\n'));
    assert.equal(result.revisionContext.contextLines, 1);
    assert.equal(requests.length, 2);
  }
});

test('finding windows merge overlaps and omit files without findings', async () => {
  const {config} = setup({answer: (body, call) => {
    if (call === 1) return {findings: [
      {path: 'a.js', startLine: 4, quote: 'four', reason: 'Revise.'},
      {path: 'a.js', startLine: 2, quote: 'two', reason: 'Revise.'},
    ]};
    const prompt = JSON.parse(body.messages[1].content);
    assert.deepEqual(prompt.editableFiles.map(file => file.path), ['a.js']);
    assert.deepEqual(prompt.editableFiles[0].windows, [{startLine: 1, endLine: 5}]);
    assert.deepEqual(body.response_format.json_schema.schema.properties.edits.items.properties.path.enum, ['a.js']);
    return {edits: [{path: 'a.js', startLine: 2, search: 'two', replace: 'fixed'}]};
  }});
  config.task.editPaths.push('b.js');
  config.files = [{path: 'a.js', content: 'one\ntwo\nthree\nfour\nfive\nsix\n'}, {path: 'b.js', content: 'unchanged\n'}];
  config.originals = structuredClone(config.files);
  const result = await runGatewayMentoredRepair({...config, revisionContextLines: 1});
  assert.equal(result.passed, true);
  assert.equal(result.files[1].content, 'unchanged\n');
});

test('finding windows reject hidden paths and spans crossing either boundary', async () => {
  for (const edit of [
    {path: 'b.js', startLine: 1, search: 'hidden', replace: 'fixed'},
    {path: 'a.js', startLine: 1, search: 'one\ntwo', replace: 'fixed'},
    {path: 'a.js', startLine: 2, search: 'two\nthree', replace: 'fixed'},
  ]) {
    const {config, requests} = setup({answer: (_, call) => call === 1
      ? {findings: [{path: 'a.js', startLine: 2, quote: 'two', reason: 'Revise.'}]} : {edits: [edit]}});
    config.task.editPaths.push('b.js');
    config.files = [{path: 'a.js', content: 'one\ntwo\nthree\n'}, {path: 'b.js', content: 'hidden'}];
    config.originals = structuredClone(config.files);
    const result = await runGatewayMentoredRepair({...config, revisionContextLines: 0});
    assert.equal(result.passed, false);
    assert.equal(result.files, null);
    assert.equal(result.admissions.at(-1).reason, 'invalid_edits');
    assert.equal(requests.length, 2);
  }
});

test('windowed revisions reject oversized wire requests before reservation', async () => {
  const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Revise.'}]})});
  const base = config.transport;
  config.transport = {...base, prepare(body) {
    const handle = base.prepare(body);
    return body.response_format.json_schema.name === 'mentor_revision' ? {...handle, requestBytes: 131073} : handle;
  }};
  const result = await runGatewayMentoredRepair({...config, revisionContextLines: 0});
  assert.equal(result.passed, false);
  assert.equal(result.admissions.at(-1).reason, 'revision_context_too_large');
  assert.equal(requests.length, 1);
  assert.equal(config.ledger.attempts.length, 1);
});

test('invalid finding-window options fail before verification or spending', async () => {
  for (const options of [{revisionContextLines: -1}, {revisionContextLines: 21},
    {revisionContextLines: 1.5}, {revisionContextLines: '1'}, {revisionContextLines: 0, relocateUniqueSearch: true}]) {
    const {config, requests} = setup();
    config.verify = () => assert.fail('must reject before verification');
    await assert.rejects(runGatewayMentoredRepair({...config, ...options}), /invalid_gateway_mentor/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});

test('a failed windowed revision cannot reuse a stale finding for another paid repair', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Revise.'}]}
    : {edits: [{path: 'a.js', startLine: 1, search: 'new', replace: 'still-wrong'}]}});
  config.verify = async (_, {phase}) => ({valid: true, passed: phase === 'mentor-initial', compilerPassed: true, assertions: 1});
  const result = await runGatewayMentoredRepair({...config, revisionContextLines: 0});
  assert.equal(result.passed, false);
  assert.equal(requests.length, 2);
  assert.equal(result.admissions.at(-1).reason, 'stale_revision_findings');
  assert.equal(config.ledger.attempts.length, 2);
});

test('critic and windowed revision have independent complete-request limits', async () => {
  for (const revisionBytes of [7000, 8001]) {
    const {config, requests} = setup({answer: (_, call) => call === 1
      ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Revise.'}]}
      : {edits: [{path: 'a.js', startLine: 1, search: 'new', replace: 'fixed'}]}});
    const base = config.transport, handles = new Map();
    config.transport = {...base, prepare(body) {
      const handle = base.prepare(body);
      handles.set(handle.requestSha256, handle);
      return {...handle, requestBytes: body.response_format.json_schema.name === 'grounded_review' ? 20000 : revisionBytes};
    }, send(handle, options) { return base.send(handles.get(handle.requestSha256), options); }};
    const result = await runGatewayMentoredRepair({...config, revisionContextLines: 0,
      maxContextBytes: 32768, maxRevisionContextBytes: 8000});
    assert.equal(result.context.wireBytes, 20000);
    assert.equal(result.revisionContext.maxBytes, 8000);
    assert.equal(result.revisionContext.wireBytes, revisionBytes);
    assert.equal(result.passed, revisionBytes <= 8000);
    assert.equal(requests.length, revisionBytes <= 8000 ? 2 : 1);
    assert.equal(config.ledger.attempts.length, requests.length);
  }
});

test('an explicit revision cap also bounds full-source revisions', async () => {
  const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Revise.'}]})});
  const result = await runGatewayMentoredRepair({...config, maxRevisionContextBytes: 512});
  assert.equal(result.revisionContext.mode, 'full');
  assert.equal(result.revisionContext.maxBytes, 512);
  assert.equal(result.admissions.at(-1).reason, 'revision_context_too_large');
  assert.equal(requests.length, 1);
  assert.equal(config.ledger.attempts.length, 1);
});

test('invalid revision caps fail before verification or spending', async () => {
  for (const maxRevisionContextBytes of [511, 262145, 8192.5, '8192']) {
    const {config, requests} = setup();
    config.verify = () => assert.fail('no verification');
    await assert.rejects(runGatewayMentoredRepair({...config, maxRevisionContextBytes}), /invalid_gateway_mentor/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});

test('complete-file revisions expose only grounded files and preserve the remaining candidate', async () => {
  const {config, requests} = setup({answer: (body, call) => {
    if (call === 1) return {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]};
    const prompt = JSON.parse(body.messages[1].content);
    assert.deepEqual(prompt.editableFiles.map(file => file.path), ['a.js']);
    assert.equal(prompt.editableFiles[0].content, 'new');
    assert.match(prompt.editableFiles[0].sha256, /^[a-f0-9]{64}$/);
    assert.equal(body.response_format.json_schema.schema.properties.files.minItems, 1);
    assert.match(body.messages[0].content, /complete corrected contents/i);
    return {files: [{path: 'a.js', content: 'fixed\nwith another line\n'}]};
  }});
  config.task.editPaths.push('b.js');
  config.originals.push({path: 'b.js', content: 'preserved'});
  config.files.push({path: 'b.js', content: 'preserved'});
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file'});
  assert.equal(result.passed, true);
  assert.deepEqual(result.files, [{path: 'a.js', content: 'fixed\nwith another line\n'}, {path: 'b.js', content: 'preserved'}]);
  assert.equal(result.revisionContext.mode, 'full-file');
  assert.equal(requests.length, 2);
});

test('critic token cap is quoted independently without shrinking complete-file revisions', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]}
    : {files: [{path: 'a.js', content: 'fixed'}]}});
  const quotes = [];
  config.ledger = new SpendLedger({trialBudgetMicros: 10000, campaignBudgetMicros: 10000, priorCostMicros: 0}, async () => {});
  config.pricing.quote = call => { quotes.push(call.maxCompletionTokens); return call.maxCompletionTokens; };
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file',
    maxCompletionTokens: 8192, maxMentorCompletionTokens: 1024});
  assert.equal(result.passed, true);
  assert.deepEqual(quotes, [1024, 8192]);
  assert.deepEqual(requests.map(body => body.max_completion_tokens), [1024, 8192]);
  assert.deepEqual(config.ledger.attempts.map(attempt => attempt.reservationMicros), [1024, 8192]);
});

test('omitted and null critic token caps preserve the shared limit', async () => {
  for (const options of [{}, {maxMentorCompletionTokens: null}]) {
    const {config, requests} = setup();
    await runGatewayMentoredRepair({...config, maxCompletionTokens: 64, ...options});
    assert.equal(requests[0].max_completion_tokens, 64);
  }
});

test('invalid critic token caps fail before verification, quotes or requests', async () => {
  for (const maxMentorCompletionTokens of [0, -1, 32769, 1.5, '1024', NaN, Infinity]) {
    const {config, requests} = setup();
    config.verify = () => assert.fail('verification');
    config.pricing.quote = () => assert.fail('quote');
    await assert.rejects(runGatewayMentoredRepair({...config, maxMentorCompletionTokens}), /invalid_gateway_mentor/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.attempts.length, 0);
  }
});

test('complete-file revisions reject missing, duplicate, ungrounded and oversized files', async () => {
  for (const payload of [
    {files: []}, {files: [{path: 'b.js', content: 'wrong'}]},
    {files: [{path: 'a.js', content: 'one'}, {path: 'a.js', content: 'two'}]},
    {files: [{path: 'a.js', content: 'fixed', extra: true}]},
    {files: [{path: 'a.js', content: 'x'.repeat(65537)}]},
    {files: [{path: 'a.js', content: 'fixed'}], extra: true}, {edits: []},
  ]) {
    const {config, requests} = setup({answer: (_, call) => call === 1
      ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]} : payload});
    config.task.editPaths.push('b.js');
    config.originals.push({path: 'b.js', content: 'preserved'});
    config.files.push({path: 'b.js', content: 'preserved'});
    const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file', maxRepairAttempts: 0});
    assert.equal(result.passed, false);
    assert.equal(result.files, null);
    assert.equal(result.admissions.at(-1).reason, 'invalid_edits');
    assert.equal(requests.length, 2);
  }
});

test('complete-file revision wire overhead is capped before reservation', async () => {
  const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]})});
  const base = config.transport;
  config.transport = {...base, prepare(body) {
    const handle = base.prepare(body);
    return body.response_format.json_schema.name === 'mentor_revision' ? {...handle, requestBytes: 32769} : handle;
  }};
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file'});
  assert.equal(result.passed, false);
  assert.equal(result.admissions.at(-1).reason, 'revision_context_too_large');
  assert.equal(requests.length, 1);
  assert.equal(config.ledger.attempts.length, 1);
});

test('complete-file mode rejects incompatible edit mechanics before spending', async () => {
  for (const option of [{revisionContextLines: 0}, {relocateUniqueSearch: true},
    {preserveLineBoundaries: true}, {completeLineIndentation: true}]) {
    const {config, requests} = setup();
    config.verify = () => assert.fail('no verification');
    await assert.rejects(runGatewayMentoredRepair({...config, editFormat: 'full-file', ...option}), /invalid_gateway_mentor/);
    assert.equal(requests.length, 0);
    assert.equal(config.ledger.total(), 0);
  }
});

test('full-file repair uses current files and feedback after the original quote changes', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]}
    : {files: [{path: 'a.js', content: call === 2 ? 'still wrong' : 'fixed'}]}});
  config.task.editPaths.push('b.js');
  config.originals.push({path: 'b.js', content: 'preserved'});
  config.files.push({path: 'b.js', content: 'preserved'});
  config.verify = async files => ({valid: true, passed: files[0].content === 'fixed', compilerPassed: true,
    assertions: 1, feedback: 'a.js still fails the public assertion'});
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file', reviewFailedCandidate: true});
  assert.equal(result.passed, true);
  assert.equal(requests.length, 3);
  assert.equal(result.costMicros, 15);
  assert.deepEqual(result.files, [{path: 'a.js', content: 'fixed'}, {path: 'b.js', content: 'preserved'}]);
  const first = JSON.parse(requests[1].messages[1].content), retry = JSON.parse(requests[2].messages[1].content);
  assert.equal(first.findings[0].quote, 'new');
  assert.deepEqual(retry.findings, [{path: 'a.js', reason: 'Fix.'}]);
  assert.equal(retry.editableFiles[0].content, 'still wrong');
  assert.notEqual(retry.editableFiles[0].sha256, first.editableFiles[0].sha256);
  assert.equal(retry.feedback.feedback, 'a.js still fails the public assertion');
  assert.deepEqual(requests[2].response_format.json_schema.schema.properties.files.items.properties.path.enum, ['a.js']);
  assert.match(requests[2].messages[0].content, /Earlier findings are background/);
});

for (const maxRepairAttempts of [0, 1]) test(`full-file retry keeps its configured call limit ${maxRepairAttempts}`, async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]}
    : {files: [{path: 'a.js', content: 'still wrong'}]}});
  config.verify = async () => ({valid: true, passed: false, compilerPassed: true, assertions: 1});
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file', reviewFailedCandidate: true, maxRepairAttempts});
  assert.equal(result.passed, false);
  assert.equal(result.files, null);
  assert.equal(requests.length, 2 + maxRepairAttempts);
  assert.equal(result.costMicros, (2 + maxRepairAttempts) * 5);
});

test('full-file retry cannot edit an unreviewed file', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]}
    : {files: [{path: call === 2 ? 'a.js' : 'b.js', content: 'still wrong'}]}});
  config.task.editPaths.push('b.js');
  config.originals.push({path: 'b.js', content: 'preserved'});
  config.files.push({path: 'b.js', content: 'preserved'});
  config.verify = async () => ({valid: true, passed: false, compilerPassed: true, assertions: 1});
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file', reviewFailedCandidate: true});
  assert.equal(result.passed, false);
  assert.equal(result.admissions.at(-1).reason, 'invalid_edits');
  assert.equal(requests.length, 3);
});

test('full-file retry still reserves its cost before dispatch', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]}
    : {files: [{path: 'a.js', content: 'still wrong'}]}});
  config.ledger = new SpendLedger({trialBudgetMicros: 105, campaignBudgetMicros: 105, priorCostMicros: 0}, async () => {});
  config.verify = async () => ({valid: true, passed: false, compilerPassed: true, assertions: 1});
  await assert.rejects(runGatewayMentoredRepair({...config, editFormat: 'full-file', reviewFailedCandidate: true}), /budget|reservation/);
  assert.equal(requests.length, 2);
  assert.equal(config.ledger.total(), 10);
});

test('full-file retry checks the current request size before another reservation', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix.'}]}
    : {files: [{path: 'a.js', content: 'still wrong'}]}});
  const transport = config.transport;
  config.transport = {...transport, prepare(body) {
    const call = transport.prepare(body), payload = JSON.parse(body.messages[1].content);
    return payload.editableFiles?.[0].content === 'still wrong' ? {...call, requestBytes: 32769} : call;
  }};
  config.verify = async () => ({valid: true, passed: false, compilerPassed: true, assertions: 1});
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file', reviewFailedCandidate: true});
  assert.equal(result.passed, false);
  assert.equal(result.admissions.at(-1).reason, 'revision_context_too_large');
  assert.equal(requests.length, 2);
  assert.equal(config.ledger.attempts.length, 2);
});

test('current-only mode admits findings and revisions in unchanged selected files', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'helper.js', startLine: 1, quote: 'missing', reason: 'Implement the missing behavior.'}]}
    : {edits: [{path: 'helper.js', startLine: 1, search: 'missing', replace: 'implemented'}]}});
  config.task.editPaths.push('helper.js');
  config.originals.push({path: 'helper.js', content: 'missing'});
  config.files.push({path: 'helper.js', content: 'missing'});
  const result = await runGatewayMentoredRepair({...config, contextMode: 'full-after-only'});
  assert.equal(result.passed, true);
  assert.equal(result.files.find(file => file.path === 'helper.js').content, 'implemented');
  const context = JSON.parse(requests[0].messages[1].content).context;
  assert.equal(context.files.length, 2);
  assert.ok(context.files.every(file => !Object.hasOwn(file, 'before')));
  assert.deepEqual(requests[0].response_format.json_schema.schema.properties.findings.items.properties.path.enum, ['a.js', 'helper.js']);
});

test('current-only mode rejects request and wire overflow without a changed-region fallback', async () => {
  const initial = setup();
  const initialResult = await runGatewayMentoredRepair({...distantState(initial.config), contextMode: 'full-after-only'});
  const limited = setup();
  const result = await runGatewayMentoredRepair({...distantState(limited.config), contextMode: 'full-after-only',
    maxContextBytes: initialResult.context.requestBytes - 1});
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(limited.requests.length, 0);
  assert.equal(limited.config.ledger.attempts.length, 0);
  assert.equal(result.context.selection.selectedMode, 'full-after-only');
  const wire = setup();
  const original = wire.config.transport;
  let prepares = 0;
  wire.config.transport = {...original, prepare(body) {prepares++;return {...original.prepare(body), requestBytes: 65537};}};
  const rejected = await runGatewayMentoredRepair({...wire.config, contextMode: 'full-after-only'});
  assert.equal(rejected.reviewStatus, 'rejected');
  assert.equal(prepares, 1);
  assert.equal(wire.requests.length, 0);
  assert.equal(wire.config.ledger.attempts.length, 0);
});

function creditFailure({status = 400, type = 'invalid_request_error', message = 'Your credit balance is too low.'} = {}) {
  return Response.json({type: 'error', error: {type, message}}, {status,
    headers: {'x-clawrouter-upstream-provider': 'example', 'x-clawrouter-request-id': 'req_credit_rejected'}});
}

function creditSetup(options = {}) {
  const state = setup(), calls = [];
  state.config.transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'test-key',
    fetcher: async (_, request) => {calls.push(JSON.parse(request.body));return creditFailure(options);}});
  return {...state, calls};
}

test('credit errors remain fatal by default and keep their reservation', async () => {
  const {config, calls} = creditSetup();
  await assert.rejects(runGatewayMentoredRepair(config), /gateway_group_accounting_failed/);
  assert.equal(calls.length, 1);
  assert.equal(config.ledger.blocked, true);
  assert.equal(config.ledger.total(), 100);
  assert.equal(config.ledger.attempts[0].costMicros, null);
});

test('explicit credit fallback retains only the verified candidate and held cost', async () => {
  const {config, calls} = creditSetup();
  let verified = 0;
  config.verify = async () => {verified++;return {valid: true, passed: true, compilerPassed: true, assertions: 1};};
  const result = await runGatewayMentoredRepair({...config, initialCostMicros: 7, retainVerifiedOnCreditError: true});
  assert.deepEqual(result.files, config.files);
  assert.notEqual(result.files, config.files);
  assert.equal(result.passed, true);
  assert.equal(result.reviewStatus, 'unavailable');
  assert.equal(result.reason, 'reviewer-insufficient-credit');
  assert.equal(result.budgetBlocked, true);
  assert.equal(result.unknownCostMicros, 100);
  assert.equal(result.costMicros, 107);
  assert.equal(result.attempts[0].metadata.routerRequestId, 'req_credit_rejected');
  assert.equal(result.attempts[0].costMicros, null);
  assert.equal(config.ledger.blocked, true);
  assert.equal(config.ledger.total(), 100);
  assert.equal(config.ledger.attempts[0].costMicros, null);
  assert.equal(verified, 1);
  assert.equal(calls.length, 1);
});

for (const options of [
  {status: 429}, {status: 500}, {type: 'authentication_error'}, {message: 'Invalid output format.'},
]) test(`credit fallback rejects unrelated provider failure ${JSON.stringify(options)}`, async () => {
  const {config, calls} = creditSetup(options);
  await assert.rejects(runGatewayMentoredRepair({...config, retainVerifiedOnCreditError: true}), /gateway_group_accounting_failed/);
  assert.equal(calls.length, 1);
  assert.equal(config.ledger.blocked, true);
});

test('credit fallback cannot approve a failed initial candidate', async () => {
  const {config, calls} = creditSetup();
  config.verify = async () => ({valid: true, passed: false, compilerPassed: true, assertions: 1});
  await assert.rejects(runGatewayMentoredRepair({...config, reviewFailedCandidate: true,
    retainVerifiedOnCreditError: true}), /gateway_group_accounting_failed/);
  assert.equal(calls.length, 1);
  assert.equal(config.ledger.blocked, true);
});

test('credit fallback cannot replace a failed worker revision with the initial candidate', async () => {
  const {config} = setup();
  let calls = 0;
  config.transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'test-key', fetcher: async () => {
    if (++calls > 1) return creditFailure();
    return Response.json({model: 'upstream', service_tier: 'default',
      choices: [{message: {role: 'assistant', content: JSON.stringify({findings: [
        {path: 'a.js', startLine: 1, quote: 'new', reason: 'Needs revision.'},
      ]})}, finish_reason: 'stop'}], usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }});
  await assert.rejects(runGatewayMentoredRepair({...config, retainVerifiedOnCreditError: true}), /gateway_group_accounting_failed/);
  assert.equal(calls, 2);
  assert.equal(config.ledger.blocked, true);
  assert.equal(config.ledger.total(), 105);
});

test('credit fallback does not suppress cancellation', async () => {
  const {config} = setup(), controller = new AbortController();
  config.transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'test-key', fetcher: async () => {
    controller.abort();return creditFailure();
  }});
  await assert.rejects(runGatewayMentoredRepair({...config, signal: controller.signal, retainVerifiedOnCreditError: true}), /abort/i);
});

test('credit fallback requires a boolean before verification or spending', async () => {
  const {config, requests} = setup();
  config.verify = () => assert.fail('must not verify invalid configuration');
  await assert.rejects(runGatewayMentoredRepair({...config, retainVerifiedOnCreditError: 'true'}), /invalid_gateway_mentor/);
  assert.equal(requests.length, 0);
});

test('credit fallback cannot return before the blocked reservation is persisted', async () => {
  const {config, calls} = creditSetup();
  config.ledger.persist = async () => {if (calls.length) throw new Error('storage_unavailable');};
  await assert.rejects(runGatewayMentoredRepair({...config, retainVerifiedOnCreditError: true}), /storage_unavailable/);
  assert.equal(calls.length, 1);
  assert.equal(config.ledger.blocked, true);
  assert.equal(config.ledger.attempts[0].costMicros, null);
});

test('credit fallback observes cancellation during the final reservation write', async () => {
  const {config, calls} = creditSetup(), controller = new AbortController();
  let entered, release, writesAfterFailure = 0, settled = false;
  const writing = new Promise(resolve => {entered = resolve;});
  const finishWrite = new Promise(resolve => {release = resolve;});
  config.ledger.persist = async () => {
    if (calls.length && ++writesAfterFailure === 2) {entered();await finishWrite;}
  };
  const running = runGatewayMentoredRepair({...config, signal: controller.signal, retainVerifiedOnCreditError: true});
  running.then(() => {settled = true;}, () => {settled = true;});
  await writing;
  controller.abort();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  release();
  await assert.rejects(running, /abort/i);
  assert.equal(config.ledger.blocked, true);
  assert.equal(config.ledger.attempts[0].costMicros, null);
  assert.equal(calls.length, 1);
});

for (const enabled of [false, true]) test(`exact review quote relocation is explicit: ${enabled}`, async () => {
  const {config, requests} = setup({answer: (body, call) => {
    if (call === 1) return {findings: [{path: 'a.js', startLine: 3, quote: 'needle', reason: 'Replace the value.'}]};
    const finding = JSON.parse(body.messages[1].content).findings[0];
    assert.equal(finding.startLine, 2);
    assert.equal(finding.quote, 'needle');
    return {files: [{path: 'a.js', content: 'lead\nfixed\nend'}]};
  }});
  config.originals = [{path: 'a.js', content: 'lead\nold\nend'}];
  config.files = [{path: 'a.js', content: 'lead\nneedle\nend'}];
  const result = await runGatewayMentoredRepair({...config, relocateUniqueFindingQuotes: enabled, editFormat: 'full-file'});
  assert.equal(requests.length, enabled ? 2 : 1);
  assert.equal(result.reviewStatus, enabled ? 'findings' : 'rejected');
  assert.equal(result.files[0].content, enabled ? 'lead\nfixed\nend' : 'lead\nneedle\nend');
  if (enabled) assert.equal(result.admissions[0].relocatedQuotes, 1);
});

for (const [content, quote] of [
  ['needle\nmiddle\nneedle', 'needle'],
  ['prefix needle suffix\nother', 'needle'],
  ['needle\nother', 'Needle'],
  ['\tneedle\nother', 'needle'],
]) test(`review relocation refuses ambiguous or nonliteral anchors ${JSON.stringify(content)}`, async () => {
  const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', startLine: 2, quote, reason: 'Fix it.'}]})});
  config.originals = [{path: 'a.js', content: 'old'}];
  config.files = [{path: 'a.js', content}];
  const result = await runGatewayMentoredRepair({...config, relocateUniqueFindingQuotes: true, normalizeFindingIndentation: true});
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(requests.length, 1);
});

test('review relocation cannot reveal an exact quote outside the visible window', async () => {
  const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', startLine: 61,
    quote: 'const cache = {};', reason: 'Change the hidden declaration.'}]})});
  const result = await runGatewayMentoredRepair({...distantState(config), contextMode: 'changed-regions', relocateUniqueFindingQuotes: true});
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(requests.length, 1);
});

test('review relocation rejects a duplicate quote even when the other match is hidden', async () => {
  const {config, requests} = setup({answer: () => ({findings: [{path: 'a.js', startLine: 61,
    quote: 'needle', reason: 'Change the visible occurrence.'}]})});
  config.originals = [{path: 'a.js', content: 'needle\n' + 'unchanged\n'.repeat(60) + 'old'}];
  config.files = [{path: 'a.js', content: config.originals[0].content.replace(/old$/, 'needle')}];
  const result = await runGatewayMentoredRepair({...config, contextMode: 'changed-regions', relocateUniqueFindingQuotes: true});
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(requests.length, 1);
});

test('review relocation preserves exact CRLF source bytes', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 3, quote: 'needle\r', reason: 'Replace this line.'}]}
    : {files: [{path: 'a.js', content: 'lead\r\nfixed\r\nend'}]}});
  config.originals = [{path: 'a.js', content: 'lead\r\nold\r\nend'}];
  config.files = [{path: 'a.js', content: 'lead\r\nneedle\r\nend'}];
  const result = await runGatewayMentoredRepair({...config, editFormat: 'full-file', relocateUniqueFindingQuotes: true});
  assert.equal(result.admissions[0].relocatedQuotes, 1);
  assert.equal(result.files[0].content, 'lead\r\nfixed\r\nend');
  assert.equal(JSON.parse(requests[1].messages[1].content).findings[0].quote, 'needle\r');
});

test('review relocation cannot turn two findings into duplicate source ranges', async () => {
  const {config, requests} = setup({answer: () => ({findings: [1, 3].map(startLine => ({path: 'a.js', startLine,
    quote: 'needle', reason: 'Same source target.'}))})});
  config.originals = [{path: 'a.js', content: 'lead\nold\nend'}];
  config.files = [{path: 'a.js', content: 'lead\nneedle\nend'}];
  const result = await runGatewayMentoredRepair({...config, relocateUniqueFindingQuotes: true});
  assert.equal(result.reviewStatus, 'rejected');
  assert.equal(requests.length, 1);
});

test('review relocation does not relocate a stale finding after a windowed revision', async () => {
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'needle', reason: 'Fix the line.'}]}
    : {edits: [{path: 'a.js', startLine: 2, search: 'needle', replace: 'fixed\nneedle'}]}});
  config.originals = [{path: 'a.js', content: 'lead\nold\nend'}];
  config.files = [{path: 'a.js', content: 'lead\nneedle\nend'}];
  let verifications = 0;
  config.verify = async () => ({valid: true, passed: ++verifications === 1, compilerPassed: true, assertions: 1});
  const result = await runGatewayMentoredRepair({...config, relocateUniqueFindingQuotes: true, revisionContextLines: 1, maxRepairAttempts: 1});
  assert.equal(result.passed, false);
  assert.equal(requests.length, 2);
  assert.equal(result.admissions.at(-1).reason, 'stale_revision_findings');
});

test('invalid review quote relocation option fails before verification or spending', async () => {
  const {config, requests} = setup();
  config.verify = () => assert.fail('invalid option must not verify');
  await assert.rejects(runGatewayMentoredRepair({...config, relocateUniqueFindingQuotes: 'true'}), /invalid_gateway_mentor/);
  assert.equal(requests.length, 0);
  assert.equal(config.ledger.total(), 0);
});

for (const [name, answer, expected] of [
  ['review shape', {unexpected: []}, {code: 'invalid_review_shape'}],
  ['finding shape', {findings: [{path: 'a.js', startLine: 0, quote: 'new', reason: 'Fix it.'}]},
    {code: 'invalid_finding_shape', findingIndex: 0}],
  ['range overflow', {findings: [{path: 'a.js', startLine: Number.MAX_SAFE_INTEGER, quote: 'new\nnew\nnew', reason: 'Fix it.'}]},
    {code: 'invalid_line_range', findingIndex: 0}],
  ['unreviewed path', {findings: [{path: 'private-source.js', startLine: 1, quote: 'private text', reason: 'Private reason.'}]},
    {code: 'path_not_reviewed', findingIndex: 0}],
  ['empty quote', {findings: [{path: 'a.js', startLine: 1, quote: '', reason: 'Fix it.'}]},
    {code: 'empty_quote', findingIndex: 0}],
  ['hidden range', {findings: [{path: 'a.js', startLine: 2, quote: 'new', reason: 'Fix it.'}]},
    {code: 'range_not_visible', findingIndex: 0}],
  ['nonliteral quote', {findings: [{path: 'a.js', startLine: 1, quote: 'invented private text', reason: 'Private reason.'}]},
    {code: 'quote_mismatch', findingIndex: 0}],
  ['duplicate range', {findings: Array.from({length: 2}, () => ({path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix it.'}))},
    {code: 'duplicate_range', findingIndex: 1}],
]) test(`review rejection identifies ${name} without source text or another call`, async () => {
  const {config, requests} = setup({answer: () => answer});
  const result = await runGatewayMentoredRepair(config);
  assert.equal(result.reviewStatus, 'rejected');
  assert.deepEqual(result.files, config.files);
  assert.equal(result.findingCount, 0);
  assert.deepEqual(result.admissions, [{stage: 'mentor-review', status: 'rejected', reason: 'ungrounded_findings', findingError: expected}]);
  assert.equal(requests.length, 1);
  assert.equal(result.costMicros, 5);
  assert.equal(config.ledger.total(), 5);
});

test('a later invalid quote rejects the entire review and identifies its index', async () => {
  const {config, requests} = setup({answer: () => ({findings: [
    {path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix it.'},
    {path: 'a.js', startLine: 1, quote: 'overescaped\\"text\\"', reason: 'Fix this too.'},
  ]})});
  config.verify = async () => ({valid: true, passed: false, compilerPassed: true, assertions: 1});
  const result = await runGatewayMentoredRepair({...config, reviewFailedCandidate: true, normalizeFindingIndentation: true, relocateUniqueFindingQuotes: true});
  assert.deepEqual(result.admissions[0].findingError, {code: 'quote_mismatch', findingIndex: 1});
  assert.equal(result.findingCount, 0);
  assert.equal(result.files, null);
  assert.equal(requests.length, 1);
  assert.equal(config.ledger.total(), 5);
});

test('explicit larger caps retain complete source through review and revision', async () => {
  const suffix = '// preserved\n'.repeat(9000);
  const {config, requests} = setup({answer: (_, call) => call === 1
    ? {findings: [{path: 'a.js', startLine: 1, quote: 'new', reason: 'Fix the first line.'}]}
    : {edits: [{path: 'a.js', startLine: 1, search: 'new', replace: 'fixed'}]}});
  const originals = [{path: 'a.js', content: 'old\n' + suffix}], files = [{path: 'a.js', content: 'new\n' + suffix}];
  const result = await runGatewayMentoredRepair({...config, originals, files, contextMode: 'full-after-only',
    maxContextBytes: 262144, maxRevisionContextBytes: 262144});
  assert.equal(result.passed, true);
  assert.equal(requests.length, 2);
  assert(result.context.requestBytes > 131072);
  assert.equal(result.files[0].content, 'fixed\n' + suffix);
  assert.equal(config.ledger.attempts.length, 2);
  assert.equal(config.ledger.total(), 10);
});
