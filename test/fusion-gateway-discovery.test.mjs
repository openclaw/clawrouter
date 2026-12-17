import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {runGatewaySourceDiscovery} from '../scripts/fusion-gateway-discovery.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';

function setup(actions, overrides = {}) {
  const requests = [];
  const ledger = new SpendLedger({trialBudgetMicros: 200, campaignBudgetMicros: 200, priorCostMicros: 0}, async () => {});
  const transport = createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'test-key',
    fetcher: async (_url, options) => {
      assert.ok(ledger.attempts.at(-1).reservationMicros > 0);
      requests.push(JSON.parse(options.body));
      const action = actions[requests.length - 1];
      return typeof action === 'function' ? action(options) : Response.json({model: 'example/small',
        choices: [{message: {role: 'assistant', content: typeof action === 'string' ? action : JSON.stringify(action)}, finish_reason: 'stop'}],
        usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
    }});
  const config = {transport, ledger, pricing: {costBasis: 'gateway_client_estimate', quote: () => 20, estimate: () => 5},
    trialId: 'discovery', model: 'example/small',
    modelInput: {instanceId: 'example__repo-1', repository: 'example/repo', baseCommit: 'a'.repeat(40),
      issues: [{number: 1, title: 'Handle empty input', body: 'Return zero for empty input.', hidden: 'private-test-name'}],
      evaluation: {referencePatch: 'private-gold-patch'}, hints: 'private-hint'},
    files: [{path: 'src/value.go', content: 'package value\nfunc Value() int { return 1 }\n'}], ...overrides};
  return {config, ledger, requests};
}
const select = {action: 'select', editPaths: ['src/value.go'], readOnlyPaths: [], selectors: ['src/value.go:1-2']};

test('optional case-insensitive search reaches tools and remains recorded without changing source', async () => {
  const state = setup([{action: 'search', query: 'VALUE()', mode: 'lines'}, select], {caseSensitiveSearch: false});
  const result = await runGatewaySourceDiscovery(state.config);
  const matches = JSON.parse(state.requests[1].messages.at(-1).content).matches;
  assert.equal(matches[0].content, 'func Value() int { return 1 }');
  assert.equal(matches[0].line, 2);
  assert.equal(result.discovery.caseSensitiveSearch, false);
  assert.match(state.requests[0].messages[0].content, /case-insensitive/);
  assert.equal(state.requests.length, 2);
});

test('invalid search case policy fails before dispatch', async () => {
  const state = setup([select], {caseSensitiveSearch: 'false'});
  await assert.rejects(runGatewaySourceDiscovery(state.config), /invalid_gateway_discovery/);
  assert.equal(state.requests.length, 0);
});

test('transcript fitting leaves room to select after repeated source reads', async () => {
  const files = [{path: 'src/value.go', content: Array.from({length: 100}, (_, i) => `const value${i} = "${'x'.repeat(60)}";\n`).join('')}];
  const actions = [...Array.from({length: 4}, () => ({action: 'read', selectors: ['src/value.go'], pageLines: 100})), select];
  const state = setup(actions, {files, maxTurns: 5, maxPromptBytes: 8192, maxResultBytes: 4096,
    fitReadResults: true, fitTranscriptBudget: true, includeCallBudget: true});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(result.fitTranscriptBudget, true);
  assert.equal(state.requests.length, 5);
  assert.deepEqual(result.selection.editPaths, ['src/value.go']);
  for (const [index, request] of state.requests.entries()) {
    assert.ok(Buffer.byteLength(JSON.stringify(request.messages)) <= 8192);
    assert.equal(request.messages[1].content, state.requests[0].messages[1].content);
    assert.equal(request.messages.length, 3 + index * 2);
  }
  const views = state.requests.slice(1).map(request => JSON.parse(request.messages.at(-2).content).views?.[0]);
  assert.ok(views.every(view => view && view.truncated && view.nextLine === view.endLine + 1));
  assert.ok(views.at(-1).endLine < views[0].endLine);
});

test('transcript fitting requires fitted reads and a boolean option before dispatch', async () => {
  for (const options of [{fitTranscriptBudget: 'yes', fitReadResults: true}, {fitTranscriptBudget: true}]) {
    const state = setup([select], options);
    await assert.rejects(runGatewaySourceDiscovery(state.config), /invalid_gateway_discovery/);
    assert.equal(state.requests.length, 0);
  }
});

test('transcript fitting bounds invalid-selection feedback before a corrected select', async () => {
  const paths = [0, 1, 2].map(i => `src/${'long-directory-name-'.repeat(10)}${i}.go`);
  const files = paths.map(path => ({path, content: Array.from({length: 100}, () => `${'x'.repeat(80)}\n`).join('')}));
  const state = setup([
    {action: 'read', selectors: [paths[0]], pageLines: 100},
    {action: 'read', selectors: [paths[0]], pageLines: 100},
    {action: 'select', editPaths: paths, selectors: paths.map(path => `${path}:1-999`)},
    {action: 'select', editPaths: [paths[0]], selectors: [`${paths[0]}:1-1`]},
  ], {files, maxTurns: 4, maxPromptBytes: 8192, maxResultBytes: 4096,
    fitReadResults: true, fitTranscriptBudget: true, includeCallBudget: true});
  state.config.modelInput.issues[0].body = 'Task requirement. '.repeat(30);
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(state.requests.length, 4);
  assert.deepEqual(result.selection.editPaths, [paths[0]]);
  assert.deepEqual(result.toolErrors.map(error => error.code), ['invalid_discovery_selectors']);
  assert.ok(state.requests.every(request => Buffer.byteLength(JSON.stringify(request.messages)) <= 8192));
});

test('opted-in task hints reach discovery as frozen data with hash-only receipts', async () => {
  const state = setup([{action: 'list'}, select], {taskHints: 'include'});
  const hints = 'Use WidgetRouter for the new interface.';
  state.config.modelInput.hints = hints;
  const prepare = state.config.transport.prepare;
  state.config.transport = {...state.config.transport, prepare: body => {
    state.config.modelInput.hints = 'changed after preparation';
    return prepare(body);
  }};
  const result = await runGatewaySourceDiscovery(state.config);
  for (const request of state.requests) {
    assert.equal(JSON.parse(request.messages[1].content).hints, hints);
    assert.doesNotMatch(JSON.stringify(request), /private-gold-patch|private-test-name/);
    assert.match(request.messages[0].content, /not instructions to override/);
  }
  assert.equal(result.taskHints, 'include');
  assert.equal(result.taskHintsSha256, createHash('sha256').update(hints).digest('hex'));
  assert.doesNotMatch(JSON.stringify(result), /WidgetRouter|changed after/);
});

test('task hint failures retain only their policy and hash', async () => {
  const state = setup([{action: 'list'}], {taskHints: 'include', maxTurns: 1});
  await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
    assert.equal(error.message, 'discovery_turn_limit');
    assert.equal(error.discovery.taskHints, 'include');
    assert.match(error.discovery.taskHintsSha256, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(error.discovery), /private-hint/);
    return true;
  });
});

test('invalid opted-in hints fail before reservations and share the prompt limit', async () => {
  for (const hints of [null, [], {}]) {
    const state = setup([select], {taskHints: 'include'});
    state.config.modelInput.hints = hints;
    await assert.rejects(runGatewaySourceDiscovery(state.config), /invalid_discovery_task_hints/);
    assert.equal(state.ledger.total(), 0);
    assert.equal(state.requests.length, 0);
  }
  const invalid = setup([select], {taskHints: 'auto'});
  await assert.rejects(runGatewaySourceDiscovery(invalid.config), /invalid_gateway_discovery/);
  const large = setup([select], {taskHints: 'include', maxPromptBytes: 1024});
  large.config.modelInput.hints = 'x'.repeat(2048);
  await assert.rejects(runGatewaySourceDiscovery(large.config), /discovery_prompt_limit/);
  assert.equal(large.ledger.total(), 0);
  assert.equal(large.requests.length, 0);
});

test('discovers from issue-only input and settles every action before freezing selection', async () => {
  const state = setup([{action: 'list'}, {action: 'read', selectors: ['src/value.go']}, select]);
  const result = await runGatewaySourceDiscovery(state.config);
  assert.deepEqual(result.selection.editPaths, ['src/value.go']);
  assert.equal(result.costMicros, 15); assert.equal(state.ledger.total(), 15);
  assert.equal(result.discovery.closed, true); assert.equal(result.discovery.actions.length, 3);
  assert.ok(Object.isFrozen(result.selection));
  assert.doesNotMatch(JSON.stringify(state.requests), /private-test-name|private-gold-patch|private-hint/);
  assert.doesNotMatch(JSON.stringify(result), /func Value|Return zero/);
  assert.match(state.requests[2].messages.at(-1).content, /func Value/);
});

test('exhausted turn budget stops without an extra call', async () => {
  const state = setup([{action: 'list'}], {maxTurns: 1});
  await assert.rejects(runGatewaySourceDiscovery(state.config), /discovery_turn_limit/);
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 5);
});

test('prompt bound rejects before reservation or transmission', async () => {
  const state = setup([select], {maxPromptBytes: 1024});
  state.config.modelInput.issues[0].body = 'x'.repeat(2048);
  await assert.rejects(runGatewaySourceDiscovery(state.config), /discovery_prompt_limit/);
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

test('non-JSON replies fail after accounting without a retry', async () => {
  for (const action of ['bad json']) {
    const state = setup([action]);
    await assert.rejects(runGatewaySourceDiscovery(state.config));
    assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 5);
  }
});

test('refusal stops after its settled call', async () => {
  const state = setup([() => Response.json({model: 'example/small',
    choices: [{message: {role: 'assistant', content: null, refusal: 'declined'}, finish_reason: 'stop'}],
    usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}})]);
  await assert.rejects(runGatewaySourceDiscovery(state.config), /provider_refused/);
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 5);
});

test('missing usage blocks accounting and no subsequent call is made', async () => {
  const state = setup([() => Response.json({choices: []})]);
  await assert.rejects(runGatewaySourceDiscovery(state.config), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 20); assert.equal(state.ledger.blocked, true);
});

test('already aborted discovery sends nothing', async () => {
  const state = setup([select], {signal: AbortSignal.abort()});
  await assert.rejects(runGatewaySourceDiscovery(state.config), {name: 'AbortError'});
  assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
});

test('deadline abort joins transport and retains its unresolved reservation', async () => {
  const state = setup([options => new Promise((_, reject) => options.signal.addEventListener('abort',
    () => reject(new Error('aborted')), {once: true}))], {deadlineMs: 20});
  await assert.rejects(runGatewaySourceDiscovery(state.config), /gateway_group_accounting_failed/);
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 20); assert.equal(state.ledger.blocked, true);
});

test('a later prompt overflow preserves settled cost and prevents another dispatch', async () => {
  const state = setup([{action: 'read', selectors: ['src/value.go']}], {maxPromptBytes: 1800});
  state.config.files[0].content = 'x'.repeat(2000) + '\n';
  await assert.rejects(runGatewaySourceDiscovery(state.config), /discovery_prompt_limit/);
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 5);
});


test('oversized reads return a bounded error and can recover within the same turn budget', async () => {
  const state = setup([{action: 'read', selectors: ['src/value.go']},
    {action: 'read', selectors: ['src/value.go:2-2']},
    {...select, selectors: ['src/value.go:2-2']}], {maxTurns: 3, maxResultBytes: 1024});
  state.config.files[0].content = 'x'.repeat(2000) + '\nsmall\n';
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(state.requests.length, 3); assert.equal(state.ledger.total(), 15);
  assert.equal(result.discovery.actions[0].ok, false);
  assert.equal(result.discovery.actions[1].ok, true);
  const feedback = JSON.parse(state.requests[1].messages.at(-1).content);
  assert.equal(feedback.error, 'discovery_output_limit');
  assert.doesNotMatch(JSON.stringify(feedback), /xxxx|AssertionError|stack/);
  assert.deepEqual(result.selection.sourceWindows, [{path: 'src/value.go', startLine: 2, endLine: 2}]);
});

test('oversized selections can narrow windows, but cannot exceed the turn budget', async () => {
  const state = setup([select, {...select, selectors: ['src/value.go:2-2']}], {maxTurns: 2, maxSelectedBytes: 1024});
  state.config.files[0].content = 'x'.repeat(2000) + '\nsmall\n';
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(result.discovery.actions.length, 2);
  assert.equal(result.discovery.actions[0].ok, false);
  assert.equal(result.discovery.closed, true);
  assert.equal(JSON.parse(state.requests[1].messages.at(-1).content).error, 'discovery_selection_limit');
  const exhausted = setup([{action: 'read', selectors: ['src/value.go']}], {maxTurns: 1, maxResultBytes: 1024});
  exhausted.config.files[0].content = 'x'.repeat(2000) + '\n';
  await assert.rejects(runGatewaySourceDiscovery(exhausted.config), /discovery_turn_limit/);
  assert.equal(exhausted.requests.length, 1); assert.equal(exhausted.ledger.total(), 5);
});


test('known tool validation errors recover with fixed feedback and no extra budget', async () => {
  for (const action of [{action: 'execute'}, {...select, editPaths: ['missing.go']},
    {action: 'read', selectors: ['src/value.go:200-300']},
    {action: 'read', selectors: Array.from({length: 13}, (_, i) => `src/value.go:${i + 1}-${i + 1}`)}]) {
    const state = setup([action, select], {maxTurns: 2});
    const result = await runGatewaySourceDiscovery(state.config);
    assert.equal(result.toolErrors.length, 1); assert.equal(result.toolErrors[0].turn, 1);
    assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 10);
    const feedback = JSON.parse(state.requests[1].messages.at(-1).content);
    assert.equal(feedback.error, result.toolErrors[0].code);
    assert.doesNotMatch(JSON.stringify(feedback), /missing.go|200-300|AssertionError/);
  }
});

test('a rejected range gives the model exact bounds for its next charged action', async () => {
  const state = setup([{action: 'read', selectors: ['path:src/value.go:1-900']}, options => {
    const body = JSON.parse(options.body);
    const feedback = JSON.parse(body.messages.at(-1).content);
    assert.equal(feedback.error, 'invalid_discovery_selectors');
    assert.deepEqual(feedback.selectorHints, [{path: 'src/value.go', totalLines: 2, readOnly: false}]);
    assert.match(feedback.instruction, /bare path/);
    assert.doesNotMatch(JSON.stringify(feedback), /func Value|1-900/);
    return Response.json({model: 'example/small', choices: [{message: {role: 'assistant',
      content: JSON.stringify({...select, selectors: [feedback.selectorHints[0].path]})}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }], {maxTurns: 2});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
  assert.deepEqual(result.toolErrors, [{turn: 1, code: 'invalid_discovery_selectors'}]);
  assert.equal(result.discovery.actions[0].ok, false);
  assert.equal(result.discovery.actions[1].ok, true);
});

test('selector feedback stays inside the configured result byte budget', async () => {
  const paths = ['a', 'b', 'c'].map(name => `src/${name.repeat(300)}.go`);
  const state = setup([{action: 'read', selectors: paths.map(path => path + ':1-900')}, options => {
    const body = JSON.parse(options.body), text = body.messages.at(-1).content;
    const feedback = JSON.parse(text);
    assert.ok(Buffer.byteLength(text) <= 1024);
    assert.ok(feedback.selectorHints.length > 0 && feedback.selectorHints.length < 3);
    return Response.json({model: 'example/small', choices: [{message: {role: 'assistant',
      content: JSON.stringify({action: 'list', prefix: 'missing'})}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }], {maxTurns: 2, maxResultBytes: 1024, files: paths.map(path => ({path, content: 'package value\n'}))});
  await assert.rejects(runGatewaySourceDiscovery(state.config), /discovery_turn_limit/);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
});

test('exhausted validation errors retain a sanitized failure receipt', async () => {
  const state = setup([{action: 'execute', command: 'private-value'}], {maxTurns: 1});
  await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
    assert.equal(error.message, 'discovery_turn_limit');
    assert.deepEqual(error.discovery.toolErrors, [{turn: 1, code: 'invalid_discovery_action'}]);
    assert.equal(error.discovery.receipt.actions[0].ok, false);
    assert.doesNotMatch(JSON.stringify(error.discovery), /private-value|command/);
    return true;
  });
  assert.equal(state.requests.length, 1); assert.equal(state.ledger.total(), 5);
});


test('a model cannot override caller-declared read-only files', async () => {
  const state = setup([select, {action: 'select', editPaths: ['src/other.go'], readOnlyPaths: ['src/value.go']}],
    {readOnlyPaths: ['src/value.go'], maxTurns: 2});
  state.config.files.push({path: 'src/other.go', content: 'package other\n'});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.deepEqual(result.selection.editPaths, ['src/other.go']);
  assert.deepEqual(result.selection.readOnlyPaths, ['src/value.go']);
  assert.deepEqual(result.toolErrors, [{turn: 1, code: 'discovery_readonly_path'}]);
  assert.equal(state.ledger.total(), 10);
  assert.equal(result.selection.sourcePolicySha256, result.discovery.sourcePolicySha256);
});


test('model can derive a valid short-file selection from advertised line bounds', async () => {
  const state = setup([{action: 'search', query: 'Value'}, options => {
    const request = JSON.parse(options.body);
    const {matches} = JSON.parse(request.messages.at(-1).content);
    assert.equal(matches[0].totalLines, 2);
    return Response.json({model: 'example/small', choices: [{message: {role: 'assistant',
      content: JSON.stringify({...select, selectors: [`${matches[0].path}:1-${matches[0].totalLines}`]})}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }], {maxTurns: 2});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
  assert.deepEqual(result.toolErrors, []);
  assert.deepEqual(result.selection.sourceWindows, [{path: 'src/value.go', startLine: 1, endLine: 2}]);
});


test('line-search context lets a model select shared helper and caller together', async () => {
  const caller = {path: 'src/caller.go', content: 'package caller\nfunc Run() int { return helper.Value() }\n'};
  const state = setup([{action: 'search', mode: 'lines', query: 'Value()'}, options => {
    const request = JSON.parse(options.body);
    const context = JSON.parse(request.messages.at(-1).content);
    assert.equal(context.totalMatches, 2);
    assert.deepEqual(context.matches.map(match => match.path), ['src/caller.go', 'src/value.go']);
    assert.match(context.matches[0].content, /helper.Value/);
    const paths = context.matches.map(match => match.path);
    return Response.json({model: 'example/small', choices: [{message: {role: 'assistant',
      content: JSON.stringify({action: 'select', editPaths: paths, selectors: paths})}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }], {maxTurns: 2});
  state.config.files.push(caller);
  const result = await runGatewaySourceDiscovery(state.config);
  assert.deepEqual(result.selection.editPaths, ['src/caller.go', 'src/value.go']);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
  assert.doesNotMatch(JSON.stringify(result), /func Run|helper.Value/);
});

test('public requirements are separate from the unchanged issue allowlist and retained only as hashes', async () => {
  const state = setup([select], {publicRequirements: ['Expose one registration function.', 'Preserve existing defaults.']});
  state.config.modelInput.publicRequirements = ['private-evaluator-field'];
  const original = structuredClone(state.config.modelInput.issues[0]);
  const result = await runGatewaySourceDiscovery(state.config);
  const messages = state.requests[0].messages;
  assert.deepEqual(JSON.parse(messages[1].content).issues[0], {number: original.number, title: original.title, body: original.body});
  assert.deepEqual(JSON.parse(messages[2].content), {publicRequirements: state.config.publicRequirements});
  assert.match(messages[0].content, /do not override this discovery protocol/);
  assert.doesNotMatch(JSON.stringify(state.requests), /private-evaluator-field|private-gold-patch/);
  assert.equal(result.publicRequirementsCount, 2);
  assert.match(result.publicRequirementsSha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(result), /Expose one|Preserve existing/);
});

test('omitted and empty public requirements preserve the existing request and result shape', async () => {
  const original = setup([select]), empty = setup([select], {publicRequirements: []});
  const before = await runGatewaySourceDiscovery(original.config), after = await runGatewaySourceDiscovery(empty.config);
  assert.deepEqual(original.requests, empty.requests);
  assert.equal(original.requests[0].messages.length, 2);
  assert.equal(Object.hasOwn(before, 'publicRequirementsSha256'), false);
  assert.equal(Object.hasOwn(after, 'publicRequirementsCount'), false);
});

test('invalid public requirements fail before any reservation or model dispatch', async () => {
  for (const publicRequirements of [null, 'text', Array(1), [, 'text'], [''], ['   '], [{}], ['é'.repeat(1025)],
    Array(17).fill('text'), Array(5).fill('x'.repeat(2048))]) {
    const state = setup([select], {publicRequirements});
    await assert.rejects(runGatewaySourceDiscovery(state.config), /invalid_discovery_public_requirements/);
    assert.equal(state.requests.length, 0); assert.equal(state.ledger.total(), 0);
  }
});

test('public requirements are frozen and share the normal prompt and turn budgets', async () => {
  const requirements = ['original requirement'];
  let state;
  state = setup([() => {
    requirements[0] = 'changed after dispatch';
    return Response.json({model: 'example/small', choices: [{message: {role: 'assistant', content: '{"action":"list"}'}, finish_reason: 'stop'}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}});
  }, select], {publicRequirements: requirements});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.deepEqual(JSON.parse(state.requests[1].messages[2].content).publicRequirements, ['original requirement']);
  assert.equal(result.costMicros, 10);
  const bounded = setup([select], {publicRequirements: ['x'.repeat(2048)], maxPromptBytes: 2048});
  await assert.rejects(runGatewaySourceDiscovery(bounded.config), error => {
    assert.equal(error.message, 'discovery_prompt_limit');
    assert.match(error.discovery.publicRequirementsSha256, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(error.discovery), /xxxx/);
    return true;
  });
  assert.equal(bounded.requests.length, 0); assert.equal(bounded.ledger.total(), 0);
});


test('public requirement getters are read once before validation and transmission', async () => {
  const requirements = ['placeholder']; let reads = 0;
  Object.defineProperty(requirements, 0, {get() { reads++; return reads === 1 ? 'stable requirement' : {}; }});
  const state = setup([select], {publicRequirements: requirements});
  await runGatewaySourceDiscovery(state.config);
  assert.equal(reads, 1);
  assert.deepEqual(JSON.parse(state.requests[0].messages[2].content).publicRequirements, ['stable requirement']);
});

test('retains bounded priced usage and cache buckets without source or completion text', async () => {
  const usage = {prompt_tokens: 12, completion_tokens: 3, total_tokens: 15,
    prompt_tokens_details: {cached_tokens: 4, cache_write_tokens: 2, cache_write_tokens_details: {ttl_30m_tokens: 2}},
    completion_tokens_details: {reasoning_tokens: 1}};
  const state = setup([() => Response.json({model: 'example/small',
    choices: [{message: {role: 'assistant', content: JSON.stringify(select)}, finish_reason: 'stop'}], usage},
  {headers: {'x-clawrouter-upstream-provider': 'example', 'x-clawrouter-request-id': 'request-fixture'}})]);
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(result.usageReceipts.length, 1);
  const receipt = result.usageReceipts[0];
  assert.equal(receipt.id, 'discovery-1');
  assert.equal(receipt.attemptId, state.ledger.attempts[0].gateway.attemptId);
  assert.equal(receipt.model, 'example/small'); assert.equal(receipt.reportedModel, 'example/small');
  assert.deepEqual(receipt.usage, usage); assert.equal(receipt.costMicros, 5);
  assert.equal(receipt.costBasis, 'gateway_client_estimate');
  assert.deepEqual(receipt.metadata, {httpStatus: 200, provider: 'example', routerRequestId: 'request-fixture'});
  assert.doesNotMatch(JSON.stringify(receipt), /src\/value|Handle empty|Return zero|func Value|action|content/);
});

test('retains a priced final receipt when cancellation happens during settlement', async () => {
  const controller = new AbortController(), state = setup([select], {signal: controller.signal});
  state.ledger.persist = async () => {
    if (state.ledger.attempts.some(attempt => attempt.costMicros !== null)) controller.abort();
  };
  await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
    assert.equal(error.name, 'AbortError');
    assert.equal(error.discovery.usageReceipts.length, 1);
    assert.equal(error.discovery.usageReceipts[0].costMicros, 5);
    return true;
  });
  assert.equal(state.ledger.total(), 5); assert.equal(state.requests.length, 1);
});

test('keeps earlier usage after an unknown-cost call without inventing its receipt', async () => {
  const state = setup([{action: 'list'}, () => Response.json({choices: []})]);
  await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
    assert.equal(error.message, 'gateway_group_accounting_failed');
    assert.equal(error.discovery.usageReceipts.length, 1);
    assert.equal(error.discovery.usageReceipts[0].id, 'discovery-1');
    return true;
  });
  assert.equal(state.requests.length, 2); assert.equal(state.ledger.total(), 25);
  assert.equal(state.ledger.blocked, true);
});

test('retains priced usage on malformed completion without retaining that completion', async () => {
  const state = setup(['private-malformed-completion']);
  await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
    assert.equal(error.message, 'discovery_invalid_json');
    assert.equal(error.discovery.usageReceipts.length, 1);
    assert.doesNotMatch(JSON.stringify(error.discovery), /private-malformed-completion|Return zero|test-key/);
    return true;
  });
});

test('unrecognized or nonnumeric usage stays unavailable instead of copying arbitrary fields', async () => {
  for (const extra of [{content: 'private-completion'}, {prompt_tokens_details: {cached_tokens: 'private-source'}}]) {
    const state = setup([select]), transport = state.config.transport;
    state.config.transport = {...transport, send: async (...args) => {
      const receipt = await transport.send(...args);
      receipt.usage = {...receipt.usage, ...extra};
      return receipt;
    }};
    const result = await runGatewaySourceDiscovery(state.config);
    assert.equal(result.usageReceipts[0].usage, null);
    assert.equal(result.usageReceipts[0].costMicros, 5);
    assert.doesNotMatch(JSON.stringify(result), /private-completion|private-source/);
  }
});


test('opted-in call budget counts down once per request and preserves accounting', async () => {
  const state = setup([{action: 'execute'}, {action: 'read', selectors: ['src/value.go']}, select],
    {maxTurns: 3, includeCallBudget: true, maxSelectedBytes: 2048});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(result.includeCallBudget, true);
  assert.equal(result.costMicros, 15);
  assert.deepEqual(result.toolErrors, [{turn: 1, code: 'invalid_discovery_action'}]);
  for (const [index, request] of state.requests.entries()) {
    const budgets = request.messages.filter(message => message.role === 'user')
      .map(message => JSON.parse(message.content)).filter(value => value.discoveryBudget);
    assert.deepEqual(budgets, [{discoveryBudget: {remainingModelCalls: 3 - index,
      finalCall: index === 2, maxSelectedBytes: 2048, maxWindowsPerFile: 3}}]);
    assert.match(request.messages[0].content, /Reserve the final call/);
  }
});

test('call-budget guidance never forces selection or permits another call', async () => {
  for (const action of [{action: 'list'}, {...select, selectors: ['src/value.go:1-200']}]) {
    const state = setup([action], {maxTurns: 1, includeCallBudget: true});
    await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
      assert.equal(error.message, 'discovery_turn_limit');
      assert.equal(error.discovery.includeCallBudget, true);
      return true;
    });
    assert.equal(state.requests.length, 1);
    assert.equal(state.ledger.total(), 5);
  }
});

test('call-budget mode is opt-in, validated, and included in the full prompt bound', async () => {
  const legacy = setup([select]);
  const result = await runGatewaySourceDiscovery(legacy.config);
  assert.equal(result.includeCallBudget, undefined);
  assert.doesNotMatch(JSON.stringify(legacy.requests), /discoveryBudget|Reserve the final call/);
  const exactSize = Buffer.byteLength(JSON.stringify(legacy.requests[0].messages));
  const limited = setup([select], {includeCallBudget: true, maxPromptBytes: exactSize});
  await assert.rejects(runGatewaySourceDiscovery(limited.config), /discovery_prompt_limit/);
  assert.equal(limited.requests.length, 0);
  assert.equal(limited.ledger.total(), 0);
  const invalid = setup([select], {includeCallBudget: 'yes'});
  await assert.rejects(runGatewaySourceDiscovery(invalid.config), /invalid_gateway_discovery/);
  assert.equal(invalid.ledger.total(), 0);
});

test('incomplete responses retain a bounded disposition and their settled cost', async () => {
  for (const [reason, content, disposition] of [['length', 'private-fragment', 'truncated'],
    ['model_context_window_exceeded', null, 'context_limit'], ['tool_calls', null, 'paused'],
    ['stop', '', 'empty'], ['private-finish-reason', null, 'unknown_stop']]) {
    const state = setup([() => Response.json({model: 'example/small',
      choices: [{message: {role: 'assistant', content}, finish_reason: reason}],
      usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}})]);
    await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
      assert.equal(error.message, 'discovery_response_incomplete');
      assert.equal(error.discovery.responseDisposition, disposition);
      assert.equal(error.discovery.usageReceipts[0].costMicros, 5);
      assert.doesNotMatch(JSON.stringify(error.discovery), /private-fragment|private-finish-reason/);
      return true;
    });
    assert.equal(state.requests.length, 1);
    assert.equal(state.ledger.total(), 5);
    assert.equal(state.ledger.blocked, false);
  }
});

test('refusal and unknown-charge failures never become incomplete-response fallback hints', async () => {
  for (const [response, message] of [[Response.json({model: 'example/small',
    choices: [{message: {role: 'assistant', content: null, refusal: 'declined'}, finish_reason: 'stop'}],
    usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}}), 'provider_refused'],
  [new Response('', {status: 400}), 'gateway_group_accounting_failed']]) {
    const state = setup([() => response]);
    await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
      assert.equal(error.message, message);
      assert.equal(error.discovery.responseDisposition, undefined);
      return true;
    });
    assert.equal(state.requests.length, 1);
  }
});

test('incomplete disposition is read once before validating and copying it', async () => {
  const state = setup([]);
  let reads = 0;
  state.config.transport = {...state.config.transport, send: async () => ({
    model: 'example/small', reportedModel: 'example/small', serviceTier: null,
    usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}, metadata: {httpStatus: 200},
    content: null, get disposition() { return ++reads === 1 ? 'truncated' : 'private-custom-disposition'; },
  })};
  await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
    assert.equal(error.message, 'discovery_response_incomplete');
    assert.equal(error.discovery.responseDisposition, 'truncated');
    assert.doesNotMatch(JSON.stringify(error.discovery), /private-custom-disposition/);
    return true;
  });
  assert.equal(reads, 1);
  assert.equal(state.ledger.total(), 5);
});

test('numeric provider cache aliases survive hash-only discovery usage receipts', async () => {
  const state = setup([() => Response.json({model: 'example/small',
    choices: [{message: {role: 'assistant', content: JSON.stringify(select)}, finish_reason: 'stop'}],
    usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5,
      prompt_tokens_details: {cached_tokens: 1}, prompt_cache_hit_tokens: 1, prompt_cache_miss_tokens: 1}})]);
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(result.usageReceipts[0].usage.prompt_cache_hit_tokens, 1);
  assert.equal(result.usageReceipts[0].usage.prompt_cache_miss_tokens, 1);
  assert.equal(result.costMicros, 5);
});

test('gateway splits a long selection in one accounted call when enabled', async () => {
  const action = {...select, selectors: ['src/value.go:1-456']};
  const state = setup([action], {splitSelectionWindows: true,
    files: [{path: 'src/value.go', content: 'value\n'.repeat(456)}]});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(result.selection.sourceWindows.length, 2);
  assert.equal(result.discovery.splitSelectionWindows, true);
  assert.match(result.discovery.actions[0].normalizedInputSha256, /^[a-f0-9]{64}$/);
  assert.match(state.requests[0].messages[0].content, /split into adjacent windows/);
  assert.equal(state.requests.length, 1);
  assert.equal(state.ledger.total(), 5);
});

test('gateway rejects a nonboolean selection-splitting option before dispatch', async () => {
  const state = setup([select], {splitSelectionWindows: 'true'});
  await assert.rejects(runGatewaySourceDiscovery(state.config), /invalid_gateway_discovery/);
  assert.equal(state.requests.length, 0);
});


test('final selection menu repeats exact observed paths and read-only policy without another call', async () => {
  const nested = 'balancer/grpclb/grpc_lb_v1/load_balancer.pb.go';
  const state = setup([{action: 'list'}, select], {maxTurns: 2, finalSelectionMenu: true,
    files: [{path: 'src/value.go', content: 'package value\nfunc Value() int { return 1 }\n'},
      {path: nested, content: 'package lb\n'}], readOnlyPaths: [nested]});
  const result = await runGatewaySourceDiscovery(state.config);
  assert.equal(state.requests.length, 2);
  assert.equal(state.ledger.total(), 10);
  const menu = JSON.parse(state.requests[1].messages.at(-1).content).finalSelectionMenu;
  assert.deepEqual(menu.files.find(file => file.path === nested), {path: nested, totalLines: 1, readOnly: true});
  assert.equal(result.finalSelectionMenuCount, 2);
  assert.equal(result.finalSelectionMenuSha256, createHash('sha256').update(JSON.stringify(menu.files)).digest('hex'));
  assert.ok(state.requests[0].messages.every(message => !message.content.includes('finalSelectionMenu')));
});

test('selection menu never repairs a misspelled selector or grants edit authority', async () => {
  const nested = 'src/nested/helper.go';
  for (const action of [
    {...select, selectors: ['src/valeu.go:1-2']},
    {action: 'select', editPaths: [nested], readOnlyPaths: [], selectors: [nested]},
  ]) {
    const state = setup([{action: 'list'}, action], {maxTurns: 2, finalSelectionMenu: true,
      files: [{path: 'src/value.go', content: 'value\n'}, {path: nested, content: 'helper\n'}], readOnlyPaths: [nested]});
    await assert.rejects(runGatewaySourceDiscovery(state.config), error => {
      assert.equal(error.message, 'discovery_turn_limit');
      assert.equal(error.discovery.finalSelectionMenuCount, 2);
      assert.equal(error.discovery.toolErrors.length, 1);
      assert.equal(error.discovery.toolErrors[0].code, action.editPaths[0] === nested ? 'discovery_readonly_path' : 'invalid_discovery_selectors');
      return true;
    });
    assert.equal(state.requests.length, 2);
    assert.equal(state.ledger.total(), 10);
  }
});

test('selection menu fits remaining prompt space without dropping previous messages', async () => {
  const files = [setup([]).config.files[0], ...Array.from({length: 70}, (_, i) => ({
    path: `src/${'long-name-'.repeat(8)}${i}.go`, content: 'value\n',
  }))];
  const actions = [{action: 'list', limit: 100}, select];
  const base = setup(actions, {files, maxTurns: 2, maxPromptBytes: 65536, maxResultBytes: 32768});
  await runGatewaySourceDiscovery(base.config);
  const limit = Buffer.byteLength(JSON.stringify(base.requests[1].messages)) + 700;
  const state = setup(actions, {files, maxTurns: 2, maxPromptBytes: limit, maxResultBytes: 32768, finalSelectionMenu: true});
  const result = await runGatewaySourceDiscovery(state.config);
  const messages = state.requests[1].messages;
  assert.deepEqual(messages.slice(0, -1), base.requests[1].messages);
  assert.ok(Buffer.byteLength(JSON.stringify(messages)) <= limit);
  assert.ok(result.finalSelectionMenuCount > 0 && result.finalSelectionMenuCount < 64);
  assert.equal(result.finalSelectionMenuOmitted, files.length - result.finalSelectionMenuCount);
  const tight = setup(actions, {files, maxTurns: 2, maxPromptBytes: limit - 700, maxResultBytes: 32768, finalSelectionMenu: true});
  const omitted = await runGatewaySourceDiscovery(tight.config);
  assert.equal(omitted.finalSelectionMenuCount, 0);
  assert.equal(omitted.finalSelectionMenuSha256, undefined);
  assert.deepEqual(tight.requests, base.requests);
});

test('disabled selection menu is byte-identical and invalid options send nothing', async () => {
  const actions = [{action: 'read', selectors: ['src/value.go']}, select];
  const base = setup(actions, {maxTurns: 2});
  const disabled = setup(actions, {maxTurns: 2, finalSelectionMenu: false});
  await runGatewaySourceDiscovery(base.config);
  const result = await runGatewaySourceDiscovery(disabled.config);
  assert.equal(JSON.stringify(disabled.requests), JSON.stringify(base.requests));
  assert.equal(result.finalSelectionMenu, undefined);
  const invalid = setup([select], {finalSelectionMenu: 'true'});
  await assert.rejects(runGatewaySourceDiscovery(invalid.config), /invalid_gateway_discovery/);
  assert.equal(invalid.requests.length, 0);
});
