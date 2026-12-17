import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { completeAnchoredIndentation, applyAnchoredEdits } from '../scripts/fusion-anchored-edits.mjs';
import { runGatewayScopedRepair } from '../scripts/fusion-gateway-scoped-repair.mjs';
import { runGatewayFileRepair } from '../scripts/fusion-gateway-file-repair.mjs';
import { createFileCreationContract } from '../scripts/fusion-file-creations.mjs';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { SpendLedger } from '../scripts/fusion-agent-benchmark.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const task = { editPaths: ['src/value.mjs'], createPaths: [] };
const originals = [{ path: task.editPaths[0], content: 'export function value() {\n  return 1;\n}\n' }];
const expectedDigests = { [task.editPaths[0]]: hash(originals[0].content) };
const edit = { path: task.editPaths[0], startLine: 2, search: 'return 1;', replace: 'return 2;' };
const resolve = (edits, overrides = {}) => completeAnchoredIndentation({ task, originals, expectedDigests, edits, ...overrides });

test('indentation completion preserves exact source, inputs and normalized operations', () => {
  const before = structuredClone(edit), result = resolve([edit]);
  assert.deepEqual(result.completedLineIndentations, [0]);
  assert.deepEqual(result.edits, [{ ...edit, search: '  return 1;', replace: '  return 2;' }]);
  assert.equal(applyAnchoredEdits(task, originals, expectedDigests, result.edits)[0].content, 'export function value() {\n  return 2;\n}\n');
  assert.deepEqual(edit, before);
  assert.throws(() => applyAnchoredEdits(task, originals, expectedDigests, [edit]), /source_anchor_mismatch/);
  assert.deepEqual(resolve(result.edits).completedLineIndentations, []);
});

test('indentation completion preserves tabs, CRLF and whole-line deletion', () => {
  const files = [{ ...originals[0], content: '\treturn 1;\r\nkeep();' }], digests = { [edit.path]: hash(files[0].content) };
  const result = resolve([{ ...edit, startLine: 1, search: 'return 1;\r\n', replace: '' }], { originals: files, expectedDigests: digests });
  assert.equal(result.edits[0].search, '\treturn 1;\r\n');
  assert.equal(result.edits[0].replace, '');
  assert.equal(applyAnchoredEdits(task, files, digests, result.edits)[0].content, 'keep();');
});

test('indentation completion rejects wrong lines, partial indentation, prefixes and stale source', () => {
  for (const e of [{ ...edit, startLine: 1 }, { ...edit, search: ' return 1;' },
    { ...edit, search: '2|  return 1;' }, { ...edit, search: 'return 3;' }]) assert.throws(() => resolve([e]));
  assert.throws(() => resolve([edit], { expectedDigests: { [edit.path]: '0'.repeat(64) } }), /source_digest_mismatch/);
  assert.throws(() => resolve([{ ...edit, unexpected: true }]), /invalid_anchored_edit_keys/);
});

test('partial completion prepends only the exact missing source prefix when enabled', () => {
  for (const [indentation, supplied, ending] of [['    ', '  ', '\n'], ['\t  ', '  ', '\r\n'], ['  \t', '\t', '\n']]) {
    const files = [{...originals[0], content: `${indentation}return 1;${ending}`}];
    const e = {...edit, startLine: 1, search: `${supplied}return 1;${ending}`, replace: `${supplied}return 2;${ending}`};
    const before = structuredClone(e), digests = {[edit.path]: hash(files[0].content)};
    const result = resolve([e], {originals: files, expectedDigests: digests, allowPartialIndentation: true});
    assert.deepEqual(result.completedLineIndentations, [0]);
    assert.equal(result.edits[0].search, files[0].content);
    assert.equal(result.edits[0].replace, `${indentation}return 2;${ending}`);
    assert.equal(applyAnchoredEdits(task, files, digests, result.edits)[0].content, `${indentation}return 2;${ending}`);
    assert.deepEqual(e, before);
    assert.deepEqual(resolve(result.edits, {originals: files, expectedDigests: digests,
      allowPartialIndentation: true}).completedLineIndentations, []);
  }
});

test('partial completion preserves deletion and rejects changed indentation or source text', () => {
  const partial = {...edit, search: ' return 1;\n', replace: ''};
  const result = resolve([partial], {allowPartialIndentation: true});
  assert.equal(result.edits[0].replace, '');
  assert.equal(applyAnchoredEdits(task, originals, expectedDigests, result.edits)[0].content,
    'export function value() {\n}\n');
  for (const e of [{...partial, search: '\treturn 1;'}, {...partial, search: '   return 1;'},
    {...partial, search: ' return 3;'}, {...partial, startLine: 1}]) {
    assert.throws(() => resolve([e], {allowPartialIndentation: true}));
  }
  assert.deepEqual(resolve([{...partial, search: ' '}], {allowPartialIndentation: true}).completedLineIndentations, []);
  assert.throws(() => resolve([partial], {allowPartialIndentation: 'yes'}), /invalid_partial_indentation_option/);
  assert.throws(() => resolve([partial], {allowPartialIndentation: true,
    expectedDigests: {[edit.path]: '0'.repeat(64)}}), /source_digest_mismatch/);
});

test('scoped repair partial completion is separate from complete indentation and remains opt-in', async () => {
  for (const enabled of [false, true]) {
    const partial = {...edit, search: ' return 1;', replace: ' return 2;'};
    const ledger = new SpendLedger({trialBudgetMicros: 100, campaignBudgetMicros: 100, priorCostMicros: 0}, async () => {});
    let checks = 0;
    const result = await runGatewayScopedRepair({task, originals, expectedDigests, ledger,
      transport: createGatewayTransport({baseUrl: 'https://router.example', apiKey: 'fixture',
        fetcher: async () => Response.json({model: 'example/cheap',
          choices: [{message: {role: 'assistant', content: JSON.stringify({edits: [partial]})}, finish_reason: 'stop'}],
          usage: {prompt_tokens: 2, completion_tokens: 3, total_tokens: 5}})}),
      pricing: {costBasis: 'gateway_client_estimate', pins: [{model: 'example/cheap'}], quote: () => 10, estimate: () => 5},
      trialId: 'partial-indent', instruction: 'Return two.', workers: [{id: 'worker', path: edit.path, model: 'example/cheap'}],
      fallbackModel: 'example/cheap', initialOnly: true, expectedTests: 1, completeLineIndentation: true,
      completePartialLineIndentation: enabled,
      verify: async files => {checks++; assert.equal(files[0].content, 'export function value() {\n  return 2;\n}\n');
        return {valid: true, assertions: 1, passed: true};}});
    assert.equal(result.passed, enabled);
    assert.equal(checks, Number(enabled));
    assert.equal(result.costMicros, 5);
    if (enabled) assert.equal(result.admissions[0].completedLineIndentations, 1);
  }
});

test('normalization rechecks overlap and expanded text limits', () => {
  assert.throws(() => resolve([edit, edit]), /overlapping_anchored_edits/);
  assert.throws(() => resolve([{ ...edit, replace: 'x'.repeat(16000) }]), /invalid_anchored_edit_text/);
});

for (const fileOperations of [false, true]) {
  for (const enabled of [false, true]) test(`${fileOperations ? 'file' : 'scoped'} repair completes indentation only when enabled: ${enabled}`, async () => {
    const inventory = [{ path: 'src', kind: 'directory' }, { path: edit.path, kind: 'file', sha256: expectedDigests[edit.path] }];
    const sourceRevision = 'a'.repeat(40), ledger = new SpendLedger({ trialBudgetMicros: 100, campaignBudgetMicros: 100, priorCostMicros: 0 }, async () => {});
    let checks = 0;
    const createPaths = fileOperations ? ['src/helper.mjs'] : [];
    const config = { task: { ...task, createPaths }, originals, expectedDigests, sourceRevision, inventory,
      ...(fileOperations ? { strategy: 'joint', creationContract: createFileCreationContract({ sourceRevision, inventory, createPaths }) } : {}),
      transport: createGatewayTransport({ baseUrl: 'https://router.example', apiKey: 'fixture', fetcher: async () => Response.json({ model: 'example/cheap',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ edits: [edit], ...(fileOperations ? { creations: [{ path: createPaths[0], content: 'export const helper = true;' }] } : {}) }) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } }) }),
      pricing: { costBasis: 'gateway_client_estimate', pins: [{ model: 'example/cheap' }], quote: () => 10, estimate: () => 5 }, ledger,
      trialId: 'indent', instruction: 'Return two.', workers: [edit.path, ...createPaths].map((path, index) => ({ id: 'worker-' + index, path, model: 'example/cheap' })),
      fallbackModel: 'example/cheap', expectedTests: 1, completeLineIndentation: enabled,
      verify: async candidate => { checks++; const files = fileOperations ? candidate.files : candidate;
        execFileSync(process.execPath, ['--input-type=module', '-e', files.find(file => file.path === edit.path).content + '\nif (value() !== 2) process.exit(1);']);
        return { valid: true, assertions: 1, passed: true }; } };
    const result = await (fileOperations ? runGatewayFileRepair(config) : runGatewayScopedRepair(config));
    assert.equal(result.passed, enabled); assert.equal(checks, enabled ? 1 : 0);
    if (enabled) { assert.equal(result.admissions[0].completedLineIndentations, 1); assert.equal(result.costMicros, 5); }
  });
}

test('indentation completion composes with exact relocation while preserving original coordinates', () => {
  const files = [{ ...originals[0], content: originals[0].content + 'export const other = 1;\n' }];
  const edits = [edit, { path: edit.path, startLine: 1, search: 'export const other = 1;', replace: 'export const other = 2;' }];
  const options = { originals: files, expectedDigests: { [edit.path]: hash(files[0].content) }, relocateUniqueSearch: true };
  const result = resolve(edits, options);
  assert.deepEqual(result.completedLineIndentations, [0]);
  assert.equal(result.edits[1].startLine, 1);
  assert.equal(applyAnchoredEdits(task, files, options.expectedDigests, result.edits, { relocateUniqueSearch: true })[0].content,
    'export function value() {\n  return 2;\n}\nexport const other = 2;\n');
  assert.equal(edits[0].search, 'return 1;');
  assert.throws(() => resolve(edits, { ...options, relocateUniqueSearch: false }), /source_anchor_mismatch/);
});

test('combined normalization rejects ambiguous, overlapping and stale anchors', () => {
  const files = [{ ...originals[0], content: 'same();\nother();\nsame();\n' }];
  const options = { originals: files, expectedDigests: { [edit.path]: hash(files[0].content) }, relocateUniqueSearch: true };
  assert.throws(() => resolve([{ ...edit, startLine: 2, search: 'same();', replace: 'fixed();' }], options), /source_anchor_not_unique/);
  const exact = { ...edit, search: '  return 1;' };
  assert.throws(() => resolve([exact, { ...exact, startLine: 1 }], { relocateUniqueSearch: true }), /overlapping_anchored_edits/);
  assert.throws(() => resolve([exact], { relocateUniqueSearch: true, expectedDigests: { [edit.path]: '0'.repeat(64) } }), /source_digest_mismatch/);
  assert.throws(() => resolve([edit], { relocateUniqueSearch: 'yes' }), /invalid_anchor_relocation_option/);
  assert.throws(() => resolve([{ ...edit, startLine: 1 }], { relocateUniqueSearch: true }), /source_anchor_not_unique/);
});
