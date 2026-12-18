import assert from 'node:assert/strict';
import test from 'node:test';
import { repairGoRedeclaration } from '../scripts/fusion-go-compiler-repair.mjs';

const path = 'internal/example/client.go';
const content = 'package example\nfunc f() {\n\tx := 1\n\tx := 2\n}\n';
const input = (filePath = path, diagnosticPath = filePath) => ({
  files: [{ path: filePath, content }], editPaths: [filePath],
  diagnostics: `# example\n${diagnosticPath}:4:4: no new variables on left side of :=\n`,
});

test('proposes only the compiler-marked assignment and keeps input immutable', () => {
  const original = input(), before = structuredClone(original), result = repairGoRedeclaration(original);
  assert.deepEqual(original, before);
  assert.equal(result.files[0].content, content.replace('\tx := 2', '\tx = 2'));
  assert.deepEqual(result.edits, [{ path, line: 4, column: 4 }]);
  assert.match(result.provenance[0].beforeSha256, /^[a-f0-9]{64}$/);
  assert.notEqual(result.provenance[0].beforeSha256, result.provenance[0].afterSha256);
});

test('matches root-package diagnostics from go build', () => {
  const result = repairGoRedeclaration(input('client.go', './client.go'));
  assert.deepEqual(result?.edits, [{ path: 'client.go', line: 4, column: 4 }]);
});

test('refuses unrelated diagnostics, withheld files, ambiguous locations and stale source', () => {
  for (const diagnostics of [
    `${path}:4:4: undefined: missing`,
    `${path}:4:4: no new variables on left side of :=\n${path}:5:1: other error`,
    'internal/example/client_test.go:4:4: no new variables on left side of :=',
    `/build/${path}:4:4: no new variables on left side of :=`,
    `./../${path}:4:4: no new variables on left side of :=`,
    `${path}:4:3: no new variables on left side of :=`,
    `${path}:40:4: no new variables on left side of :=`,
    '',
  ]) assert.equal(repairGoRedeclaration({ ...input(), diagnostics }), null);
  assert.equal(repairGoRedeclaration({ ...input(), files: [{ path, content: content.replace('\tx := 2', '\tx = 2') }] }), null);
  assert.equal(repairGoRedeclaration({ ...input(), editPaths: ['../client.go'] }), null);
});

test('repeated package builds propose one edit for the same compiler location', () => {
  const value = input('client.go', './client.go');
  value.diagnostics += value.diagnostics.replace('# example', '# example [example/internal.test]');
  value.diagnostics += value.diagnostics.replace('# example', '# example [example/status.test]');
  const before = structuredClone(value), result = repairGoRedeclaration(value);
  assert.deepEqual(value, before);
  assert.deepEqual(result.edits, [{path: 'client.go', line: 4, column: 4}]);
  assert.equal(result.provenance.length, 1);
  assert.equal(result.files[0].content, content.replace('\tx := 2', '\tx = 2'));
  assert.equal(repairGoRedeclaration({...value, diagnostics: value.diagnostics
    + './client.go:4:5: no new variables on left side of :=\n'}), null);
  assert.equal(repairGoRedeclaration({...value, diagnostics: value.diagnostics
    + './client.go:4:4: undefined: missing\n'}), null);
});

test('duplicate diagnostics do not consume the eight unique edit limit', () => {
  const value = input();
  value.files[0].content = 'package example\nfunc f() {\n\tx := 0\n' + '\tx := 1\n'.repeat(9) + '}\n';
  const diagnostic = line => `${path}:${line}:4: no new variables on left side of :=\n`;
  value.diagnostics = Array.from({length: 8}, (_, i) => diagnostic(i + 4)).join('');
  const result = repairGoRedeclaration({...value, diagnostics: value.diagnostics.repeat(2)});
  assert.equal(result.edits.length, 8);
  assert.equal(repairGoRedeclaration({...value, diagnostics: value.diagnostics + diagnostic(12)}), null);
});

test('does not rewrite multi-variable or inline statements; preserves CRLF and other files', () => {
  for (const line of ['\tx, y := 2, 3', '\t_ := 2', '\tif true { x := 2 }']) {
    const colon = Buffer.from(line).indexOf(':=') + 1;
    assert.equal(repairGoRedeclaration({ ...input(), files: [{ path, content: content.replace('\tx := 2', line) }],
      diagnostics: `${path}:4:${colon}: no new variables on left side of :=` }), null);
  }
  const other = { path: 'other.txt', content: 'unchanged' };
  const result = repairGoRedeclaration({ ...input(), files: [{ path, content: content.replaceAll('\n', '\r\n') }, other] });
  assert.equal(result.files[0].content, content.replace('\tx := 2', '\tx = 2').replaceAll('\n', '\r\n'));
  assert.deepEqual(result.files[1], other);
});
