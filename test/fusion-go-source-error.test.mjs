import assert from 'node:assert/strict';
import test from 'node:test';
import {GoSourceConstraintError, GoSourceSyntaxError, identifyGoBuildConstraintError, identifyGoCompilerSyntaxError, identifyGoSourceSyntaxError} from '../scripts/fusion-go-failure-feedback.mjs';
const failed = stderr => Object.assign(new Error('command_failed'), {stderr});
test('inspector syntax failure is bound to the requested source path', () => {
  const error = identifyGoSourceSyntaxError(failed('panic: exponential.go:9:2: expected declaration, found "math/rand/v2"\n\ngoroutine 1 [running]:\n'), 'exponential.go');
  assert.ok(error instanceof GoSourceSyntaxError);
  assert.equal(error.path, 'exponential.go'); assert.equal(error.line, 9); assert.equal(error.column, 2);
  assert.equal(error.diagnostics, 'exponential.go:9:2: expected declaration, found "math/rand/v2"');
  assert.ok(!error.diagnostics.includes('goroutine'));
});
test('unrelated command failures and unsafe paths stay infrastructure failures', () => {
  for (const [error, path] of [[failed('permission denied'), 'a.go'], [failed('panic: b.go:1:1: expected package'), 'a.go'],
    [failed('panic: a.go:0:1: expected package'), 'a.go'], [failed('panic: ../a.go:1:1: expected package'), '../a.go'],
    [{message: 'command_failed', stderr: 'panic: a.go:1:1: expected package'}, 'a.go']]) {
    assert.equal(identifyGoSourceSyntaxError(error, path), null);
  }
});

test('build constraint syntax binds only the inspected path', () => {
  const error=identifyGoBuildConstraintError(failed('panic: value.go: parsing //go:build line: missing close paren\n\ngoroutine 1 [running]:'),'value.go');
  assert.ok(error instanceof GoSourceConstraintError);assert.equal(error.reason,'invalid-build-tag');
  assert.equal(error.diagnostics,'value.go: missing close paren');
  assert.equal(identifyGoBuildConstraintError(failed('panic: other.go: parsing //go:build line: missing close paren'),'value.go'),null);
  assert.equal(identifyGoBuildConstraintError(failed('panic: value.go: runtime fault'),'value.go'),null);
});
test('source constraint reasons are explicit and never infer an infrastructure failure',()=>{
 for(const reason of ['external-import','cgo-import','embedded-files','missing-local-package','invalid-build-tag'])assert.equal(new GoSourceConstraintError('value.go',reason).reason,reason);
 for(const reason of ['network-timeout','disk-full','unknown'])assert.throws(()=>new GoSourceConstraintError('value.go',reason));
 assert.throws(()=>new GoSourceConstraintError('../value.go','external-import'));
});

test('nested build tags use inspector basename while preserving requested path',()=>{
 const failure=failed('panic: value.go: parsing //go:build line: missing close paren');
 const error=identifyGoBuildConstraintError(failure,'pkg/value.go');
 assert.equal(error.path,'pkg/value.go');assert.equal(error.reason,'invalid-build-tag');
 assert.equal(identifyGoBuildConstraintError(failed('panic: other/value.go: parsing //go:build line: bad tag'),'pkg/value.go'),null);
});

const compilerInput = () => ({files: [{path: 'nested/value.go', content: 'package value\n\nanswer := 42\n'}],
  editPaths: ['nested/value.go'], diagnostics: '# example/nested [example/nested.test]\nnested/value.go:3:1: syntax error: non-declaration statement outside function body\n'});

test('native compiler syntax locations bind to an editable candidate source', () => {
  const input = compilerInput(), original = structuredClone(input);
  const error = identifyGoCompilerSyntaxError(input);
  assert.ok(error instanceof GoSourceSyntaxError);
  assert.deepEqual([error.path, error.line, error.column], ['nested/value.go', 3, 1]);
  assert.equal(error.diagnostics, 'nested/value.go:3:1: syntax error: non-declaration statement outside function body');
  assert.deepEqual(input, original);
  assert.equal(identifyGoCompilerSyntaxError({...input, diagnostics: input.diagnostics.replace('nested/value.go:3', './nested/value.go:3')}).path, error.path);
});

test('multiple syntax diagnostics must remain in one editable file', () => {
  const input = compilerInput();
  input.diagnostics += 'nested/value.go:3:7: syntax error: unexpected :=\n';
  assert.equal(identifyGoCompilerSyntaxError(input).line, 3);
  input.files.push({path: 'other.go', content: 'bad\n'}); input.editPaths.push('other.go');
  input.diagnostics += 'other.go:1:1: syntax error: unexpected name\n';
  assert.equal(identifyGoCompilerSyntaxError(input), null);
});

test('unbound, non-syntax, incomplete and infrastructure diagnostics stay unclassified', () => {
  const changes = [
    value => { value.diagnostics = ''; },
    value => { value.diagnostics = 'permission denied'; },
    value => { value.diagnostics += 'signal: killed\n'; },
    value => { value.diagnostics = value.diagnostics.replace('syntax error: non-declaration statement outside function body', 'undefined: answer'); },
    value => { value.diagnostics = value.diagnostics.replace('nested/value.go:3', '/build/nested/value.go:3'); },
    value => { value.diagnostics = value.diagnostics.replace('nested/value.go:3', '../nested/value.go:3'); },
    value => { value.diagnostics = value.diagnostics.replace(':3:1:', ':9:1:'); },
    value => { value.diagnostics = value.diagnostics.replace(':3:1:', ':3:99:'); },
    value => { value.diagnostics = value.diagnostics.replace(':3:1:', ':9007199254740992:1:'); },
    value => { value.editPaths = []; },
    value => { value.editPaths = ['other.go']; },
    value => { value.editPaths.push(value.editPaths[0]); },
    value => { value.files.push(value.files[0]); },
    value => { value.diagnostics = 'x'.repeat(12001); },
  ];
  for (const mutate of changes) { const input = compilerInput(); mutate(input); assert.equal(identifyGoCompilerSyntaxError(input), null); }
  assert.equal(identifyGoCompilerSyntaxError(), null);
  assert.equal(identifyGoCompilerSyntaxError({files: [{path: 'value_test.go', content: 'x'}], editPaths: ['value_test.go'],
    diagnostics: 'value_test.go:1:1: syntax error: unexpected name'}), null);
});

test('compiler columns use UTF-8 bytes and preserve CRLF source', () => {
  const input = {files: [{path: 'value.go', content: 'package value\r\nvar text = "界"\r\n'}], editPaths: ['value.go'],
    diagnostics: 'value.go:2:17: syntax error: unexpected newline\r\n'};
  assert.equal(identifyGoCompilerSyntaxError(input).column, 17);
  input.diagnostics = input.diagnostics.replace(':17:', ':18:');
  assert.equal(identifyGoCompilerSyntaxError(input), null);
});
