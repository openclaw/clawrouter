import assert from 'node:assert/strict';
import test from 'node:test';
import { goTypeMismatchRepairHint } from '../scripts/fusion-go-failure-feedback.mjs';
import { identifyGoCompilerSyntaxError } from '../scripts/fusion-go-source-error.mjs';

const input = () => ({
  files: [{ path: 'distance.go', content: 'package distance\nfunc f() {\n var row []int\n row = make([]uint16, 10)\n row = make([]uint16, 32)\n}\n' }],
  editPaths: ['distance.go'],
  diagnostics: '# example/distance\n./distance.go:4:8: cannot use make([]uint16, 10) (value of type []uint16) as []int value in assignment\n./distance.go:5:8: cannot use make([]uint16, 32) (value of type []uint16) as []int value in assignment\n',
});

test('assignment mismatch feedback retains both errors for the one current editable file', () => {
  const value = input(), before = structuredClone(value), hint = goTypeMismatchRepairHint(value);
  assert.equal(hint.path, 'distance.go');
  assert.equal(hint.feedback, value.diagnostics.split('\n').slice(1, -1).join('\n').replaceAll('./distance.go', 'distance.go'));
  assert.deepEqual(value, before);
  assert.equal(identifyGoCompilerSyntaxError(value), null);
});

test('mixed, unlocated and out-of-scope failures do not become type repair hints', () => {
  for (const mutate of [
    v => { v.diagnostics += 'signal: killed\n'; },
    v => { v.diagnostics += 'distance.go:4:8: undefined: other\n'; },
    v => { v.diagnostics = v.diagnostics.replace('value in assignment', 'value in argument to g'); },
    v => { v.diagnostics = v.diagnostics.replace('./distance.go:4', '/work/distance.go:4'); },
    v => { v.diagnostics = v.diagnostics.replace('./distance.go:4', '../distance.go:4'); },
    v => { v.diagnostics = v.diagnostics.replace('./distance.go:4', 'other.go:4'); },
    v => { v.diagnostics = v.diagnostics.replace(':4:8:', ':0:8:'); },
    v => { v.diagnostics = v.diagnostics.replace(':4:8:', ':400:8:'); },
    v => { v.diagnostics = v.diagnostics.replace(':4:8:', ':4:800:'); },
    v => { v.diagnostics = v.diagnostics.replace(':4:8:', ':9007199254740992:8:'); },
    v => { v.editPaths = []; },
    v => { v.editPaths = ['other.go']; },
    v => { v.editPaths.push(v.editPaths[0]); },
    v => { v.files.push(v.files[0]); },
    v => { v.diagnostics = 'x'.repeat(12001); },
    v => { v.files[0].content = 'x'.repeat(256 * 1024 + 1); },
    v => { v.diagnostics = '# example\n'; },
    v => { v.diagnostics = '# one\n' + v.diagnostics; },
  ]) {
    const value = input(); mutate(value); assert.equal(goTypeMismatchRepairHint(value), null);
  }
  for (const value of [undefined, null, {}, []]) assert.equal(goTypeMismatchRepairHint(value), null);
});

test('errors spanning editable files still require the whole-task path', () => {
  const value = input();
  value.files.push({path: 'other.go', content: value.files[0].content}); value.editPaths.push('other.go');
  value.diagnostics = value.diagnostics.replace('./distance.go:5', './other.go:5');
  assert.equal(goTypeMismatchRepairHint(value), null);
});

test('test files and more than eight errors are excluded', () => {
  const value = input();
  value.files[0].path = 'distance_test.go'; value.editPaths = ['distance_test.go'];
  value.diagnostics = value.diagnostics.replaceAll('distance.go', 'distance_test.go');
  assert.equal(goTypeMismatchRepairHint(value), null);
  const repeated = input(); repeated.diagnostics = repeated.diagnostics.split('\n')[1] + '\n';
  assert.ok(goTypeMismatchRepairHint({...repeated, diagnostics: repeated.diagnostics.repeat(8)}));
  assert.equal(goTypeMismatchRepairHint({...repeated, diagnostics: repeated.diagnostics.repeat(9)}), null);
});

test('source columns count UTF-8 bytes and accept CRLF without changing input', () => {
  const value = {files: [{path: 'a.go', content: 'var 界 int\r\n'}], editPaths: ['a.go'],
    diagnostics: 'a.go:1:12: cannot use true as int value in assignment\r\n'};
  assert.ok(goTypeMismatchRepairHint(value));
  value.diagnostics = value.diagnostics.replace(':12:', ':13:');
  assert.equal(goTypeMismatchRepairHint(value), null);
});


test('argument and assignment mismatches share one source-bound repair hint', () => {
  const value = {files: [{path: 'value.go', content: 'package value\nfunc f(a int, b uint16) {\n c := min(a, b)\n var d int\n d = b\n _ = c; _ = d\n}\n'}],
    editPaths: ['value.go'], diagnostics: '# example\n./value.go:3:14: invalid argument: mismatched types int (previous argument) and uint16 (type of b)\n./value.go:5:6: cannot use b (variable of type uint16) as int value in assignment\n'};
  const before = structuredClone(value), hint = goTypeMismatchRepairHint(value);
  assert.equal(hint.path, 'value.go'); assert.equal(hint.feedback.split('\n').length, 2);
  assert.match(hint.feedback, /^value.go:3:14: invalid argument:/);
  assert.deepEqual(value, before); assert.equal(identifyGoCompilerSyntaxError(value), null);
  for (const change of [
    text => text.replace('mismatched types int (previous argument) and uint16 (type of b)', 'index out of bounds'),
    text => text.replace('(previous argument)', '(unrecognized)'),
    text => text.replace('value.go:3:14', 'value.go:30:14'),
    text => text.replace('value.go:3:14', 'other.go:3:14'),
  ]) assert.equal(goTypeMismatchRepairHint({...value, diagnostics: change(value.diagnostics)}), null);
});
