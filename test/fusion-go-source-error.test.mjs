import assert from 'node:assert/strict';
import test from 'node:test';
import {GoSourceSyntaxError, identifyGoSourceSyntaxError} from '../scripts/fusion-go-failure-feedback.mjs';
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
