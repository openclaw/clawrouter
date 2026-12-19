import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {locatePythonDiagnostic} from '../scripts/fusion-python-diagnostic-windows.mjs';
import {SourceDiscovery} from '../scripts/fusion-source-discovery.mjs';
import {createDiscoveryRepairPlan} from '../scripts/fusion-discovery-handoff.mjs';

const sourceRevision = 'a'.repeat(40);
const message = 'A date field needs exactly one input column.';
const source = [
  'DETAIL = "A date field needs exactly one input column."',
  ...Array(15).fill(''),
  'class Encoder:',
  '    def validate(self, items):',
  '        if len(items) > 1:',
  '            raise ValueError(DETAIL)',
  '        return items[0]',
  ...Array(20).fill(''),
  '    def transform(self, items):',
  '        return self.encode(self.validate(items))',
].join('\n');
const path = 'encoder.py';
const files = [{path, content: source}, {path: 'comment.py', content: '# ' + message}];

test('proposes bounded source that the existing repair handoff can revalidate', () => {
  const policy = {files, sourceRevision};
  const result = locatePythonDiagnostic({...policy, message});
  assert.equal(result.path, path);
  assert.equal(result.sourceSha256, createHash('sha256').update(source).digest('hex'));
  const selection = new SourceDiscovery(policy).execute({action: 'select', editPaths: [path], selectors: result.selectors});
  assert.equal(selection.sourceManifestSha256, result.sourceManifestSha256);
  assert.equal(selection.sourcePolicySha256, result.sourcePolicySha256);
  const plan = createDiscoveryRepairPlan({...policy, selection, workerModel: 'fixture/writer'});
  assert.deepEqual(plan.workers[0].sourceWindows, [
    {startLine: 1, endLine: 1}, {startLine: 18, endLine: 21}, {startLine: 40, endLine: 43},
  ]);
});

test('does not grant edit access to a read-only source', () => {
  const policy = {files, sourceRevision, readOnlyPaths: [path]};
  const result = locatePythonDiagnostic({...policy, message});
  assert.equal(result.reason, 'matched');
  assert.throws(() => new SourceDiscovery(policy).execute({
    action: 'select', editPaths: [path], selectors: result.selectors,
  }), /discovery_readonly_path/);
});

test('abstains when equal evidence points to different raising functions', () => {
  const options = {files: [...files, {path: 'another.py', content: source}], sourceRevision, message};
  for (const order of [options.files, [...options.files].reverse()]) {
    const result = locatePythonDiagnostic({...options, files: order});
    assert.equal(result.reason, 'ambiguous');
    assert.deepEqual(result.selectors, []);
  }
});

test('uses a direct inline literal and respects a one-line allowance', () => {
  const content = `def check():\n    raise ValueError("${message}")\n`;
  const result = locatePythonDiagnostic({files: [{path, content}], sourceRevision, message, maxLines: 1});
  assert.deepEqual(result.selectors, ['encoder.py:2-2']);
});

test('handles dynamic diagnostics, unrelated comments and unparsable source by abstaining', () => {
  const snapshot = [
    {path: 'report.py', content: 'def go(e):\n    raise ValueError(e)\n# ' + message},
    {path: 'broken.py', content: 'def (\n# ' + message},
  ];
  assert.equal(locatePythonDiagnostic({files: snapshot, sourceRevision, message}).reason, 'no_match');
  assert.equal(locatePythonDiagnostic({files, sourceRevision, message: 'bad column'}).reason, 'no_match');
});


test('does not attribute a parameter with the same name as a module constant to that constant', () => {
  const shadow = 'DETAIL = "A date field needs exactly one input column."\ndef check(DETAIL):\n    raise ValueError(DETAIL)';
  const result = locatePythonDiagnostic({files: [{path, content: shadow}], sourceRevision, message});
  assert.equal(result.reason, 'no_match');
});

test('declines a multiline raising expression that cannot fit the allowance', () => {
  const content = 'def check():\n    raise ValueError(\n        "A date field needs exactly one input column."\n    )\n';
  const result = locatePythonDiagnostic({files: [{path, content}], sourceRevision, message, maxLines: 1});
  assert.equal(result.reason, 'line_budget');
  assert.deepEqual(result.selectors, []);
});

test('preserves CRLF positions in the native selector', () => {
  const options = {sourceRevision, message};
  assert.deepEqual(locatePythonDiagnostic({...options, files}).selectors,
    locatePythonDiagnostic({...options, files: [{path, content: source.replaceAll('\n', '\r\n')}]}).selectors);
});

test('does not borrow a string from a different dictionary member or a rebound module name', () => {
  const dictionary = 'DETAIL = {"left": "A date field needs exactly one input column.", "right": "unrelated"}';
  const sources = [
    dictionary + '\ndef check():\n    raise ValueError(DETAIL["right"])',
    `DETAIL = "${message}"\nfrom project import DETAIL\ndef check():\n    raise ValueError(DETAIL)`,
    `DETAIL = "${message}"\nif configured:\n    DETAIL = str(configured)\ndef check():\n    raise ValueError(DETAIL)`,
  ];
  for (const content of sources) {
    assert.equal(locatePythonDiagnostic({files: [{path, content}], sourceRevision, message}).reason, 'no_match');
  }
});

test('drops optional context by encoded bytes and abstains if the raise itself is too large', () => {
  const huge = '界'.repeat(500);
  const snapshot = [{path, content: `def check():\n    data = "${huge}"\n    raise ValueError("${message}")\n`}];
  const options = {files: snapshot, sourceRevision, message, maxSelectedBytes: 1024};
  const result = locatePythonDiagnostic(options);
  assert.deepEqual(result.selectors, ['encoder.py:3-3']);
  new SourceDiscovery(options).execute({action: 'select', editPaths: [path], selectors: result.selectors});
  const oversized = [{path, content: `def check():\n    raise ValueError("${message} ${huge}")\n`}];
  assert.equal(locatePythonDiagnostic({...options, files: oversized}).reason, 'byte_budget');
});

test('treats structural pattern captures as bindings in module and function scopes', () => {
  for (const pattern of ['{"code": DETAIL}', '[*DETAIL]', '{"code": _, **DETAIL}']) {
    for (const scope of ['module', 'function']) {
      const capture = `match event:\n    case ${pattern}:\n        pass\n`;
      const code = scope === 'module' ? capture + 'def check():\n    raise ValueError(DETAIL)'
        : 'def check(event):\n' + capture.trimEnd().split('\n').map(line => '    ' + line).join('\n') + '\n    raise ValueError(DETAIL)';
      const content = `DETAIL = "${message}"\n${code}`;
      assert.equal(locatePythonDiagnostic({files: [{path, content}], sourceRevision, message}).reason, 'no_match');
    }
  }
});

test('matches the format string of a percent-formatted exception without borrowing argument text', () => {
  const content = `def check():\n    raise ValueError("A date field needs exactly one input column: %s" % "the parcel arrived in the wrong week")`;
  assert.equal(locatePythonDiagnostic({files: [{path, content}], sourceRevision, message}).reason, 'matched');
  const unrelated = locatePythonDiagnostic({files: [{path, content}], sourceRevision, message: 'the parcel arrived in the wrong week'});
  assert.equal(unrelated.reason, 'no_match');
});

test('allocates the same line budget to traceback sites in multiple files and hands off read-only callers', () => {
  const files = ['lib/wrapper.py', 'lib/impl.py'].map(path => ({path, content: 'pass\r\n'.repeat(40)}));
  files[0].content += 'outsideSelectedWindow'.repeat(3500);
  const policy = {files, sourceRevision, readOnlyPaths: ['lib/wrapper.py']};
  const frames = [{path: 'runner.py', line: 2}, {path: 'lib/wrapper.py', line: 16}, {path: 'lib/impl.py', line: 25}];
  const found = locatePythonDiagnostic({...policy, message: '', frames, maxLines: 8});
  assert.equal(found.evidence, 'traceback');
  assert.deepEqual(found.selectors, ['lib/impl.py:24-27', 'lib/wrapper.py:15-18']);
  const discovery = new SourceDiscovery(policy);
  const selection = discovery.execute({action: 'select', editPaths: ['lib/impl.py'], readOnlyPaths: policy.readOnlyPaths, selectors: found.selectors});
  assert.deepEqual(selection.sourceHashes, found.sourceHashes);
  assert.equal(selection.sourceManifestSha256, found.sourceManifestSha256);
  const plan = createDiscoveryRepairPlan({...policy, selection, workerModel: 'fixture/writer', readOnlyContext: 'selected-windows'});
  assert.deepEqual(plan.workers[0].sourceWindows, [{startLine: 24, endLine: 27}]);
  assert.equal(plan.contextFiles[0].path, 'lib/wrapper.py');
  assert.match(plan.contextFiles[0].content, /15\|pass/);
  assert.doesNotMatch(plan.contextFiles[0].content, /outsideSelectedWindow/);
});

test('deduplicates recursion and overlapping context, prioritizing the three innermost distinct frames', () => {
  const files = [{path, content: 'pass\n'.repeat(100)}];
  const frames = [1, 60, 18, 19, 19, 60].map(line => ({path, line}));
  const found = locatePythonDiagnostic({files, sourceRevision, message: '', frames, maxLines: 9});
  assert.equal(found.path, path);
  assert.equal(found.sourceHashes[path], found.sourceSha256);
  assert.equal(found.selectors.length, 2);
  const selection = new SourceDiscovery({files, sourceRevision}).execute({action: 'select', editPaths: [path], selectors: found.selectors});
  const spans = selection.sourceWindows;
  assert.equal(spans.reduce((sum, {startLine, endLine}) => sum + endLine - startLine + 1, 0), 9);
  for (const line of [18, 19, 60]) assert.ok(spans.some(w => w.startLine <= line && line <= w.endLine));
  assert.ok(spans.every(w => w.startLine > 1));
});

test('preserves every selected frame under the byte and line budgets or abstains', () => {
  const files = [{path, content: 'outer\n' + 'é'.repeat(510) + '\ninner'}];
  const locate = (lines, options = {}) => locatePythonDiagnostic({files, sourceRevision, message: '',
    frames: lines.map(line => ({path, line})), maxSelectedBytes: 1024, ...options});
  assert.deepEqual(locate([1, 3]).selectors, [path + ':1-1', path + ':3-3']);
  assert.deepEqual(locate([2, 3]).selectors, []);
  assert.equal(locate([2, 3]).reason, 'byte_budget');
  assert.equal(locate([1, 3], {maxLines: 1}).reason, 'line_budget');
  assert.equal(locate([4]).reason, 'frame_out_of_range');
  assert.equal(locate([1], {files: [{path, content: 'one\rtwo'}]}).reason, 'unsupported_line_endings');
});

test('unrelated frames fall back to literal evidence and malformed frames cannot select a source', () => {
  const policy = {files, sourceRevision, message};
  const original = locatePythonDiagnostic(policy);
  assert.deepEqual(locatePythonDiagnostic({...policy, frames: [{path: '/other/encoder.py', line: 1}]}), original);
  assert.deepEqual(locatePythonDiagnostic({...policy, frames: []}), original);
  for (const frames of [null, ['encoder.py:1'], [{path, line: 0}], [undefined], new Array(1025)]) {
    assert.throws(() => locatePythonDiagnostic({...policy, frames}), /invalid_python_traceback_frames/);
  }
});
