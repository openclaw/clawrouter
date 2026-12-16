import assert from 'node:assert/strict';
import test from 'node:test';
import {GoSourceConstraintError, GoSourceSyntaxError, identifyGoBuildConstraintError, identifyGoSourceSyntaxError} from '../scripts/fusion-go-failure-feedback.mjs';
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
