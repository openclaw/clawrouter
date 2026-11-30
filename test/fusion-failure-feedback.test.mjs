import assert from 'node:assert/strict';
import test from 'node:test';
import { firstTestFailureFeedback as first, compactRepairFeedback, compactNativeRepairFeedback } from '../scripts/fusion-failure-feedback.mjs';
import { runNativeCascade } from '../scripts/fusion-native-cascade.mjs';

const failure = (name, type = 'testCodeFailure') => `not ok 2 - ${name}\n  ---\n  duration_ms: <elapsed>\n  type: 'test'\n  failureType: '${type}'\n  error: 'Store should not be full after eviction'\n  expected: false\n  actual: true\n  stack: |-\n    at fixture.js:12:3\n  ...`;

test('retains first complete assertion while discarding variable cancellation tails', () => {
  const assertion = failure('cache eviction');
  const prefix = 'TAP version 13\nok 1 - passing test\n';
  assert.equal(first(prefix + assertion + '\n' + failure('cancelled', 'testAborted')), assertion);
  assert.equal(first(prefix + assertion + '\n' + failure('later assertion') + '\n# tests 3'), assertion);
  assert.match(first(assertion), /expected: false\n  actual: true/);
  assert.notEqual(first(assertion), first(assertion.replace('actual: true', 'actual: false')));
});

test('handles nested indentation and CRLF without changing diagnostic content', () => {
  const nested = failure('nested').split('\n').map(line => '    ' + line).join('\n');
  assert.equal(first('# Subtest: suite\n' + nested.replaceAll('\n', '\r\n')), nested);
});

test('ignores TODO, SKIP, wrapper failures and comment-shaped output', () => {
  for (const directive of ['TODO', 'SKIP']) {
    assert.equal(first(failure('ignored').replace('ignored', `ignored # ${directive}`) + '\n' + failure('real')), failure('real'));
  }
  for (const type of ['testAborted', 'cancelledByParent', 'subtestsFailed', 'unknown']) {
    assert.equal(first(failure('wrapper', type) + '\n' + failure('real')), failure('real'));
  }
  assert.equal(first(failure('comment').split('\n').map(line => '# ' + line).join('\n')), null);
});

test('rejects incomplete or malformed blocks and preserves supported failure types', () => {
  const input = failure('broken');
  for (const value of [input.slice(0, -5), input.replace('  ---', '---'), input.replace('  actual: true', 'actual: true'),
    input.replace("  failureType: 'testCodeFailure'", "  failureType: 'testCodeFailure'\n  failureType: 'testAborted'")]) {
    assert.equal(first(value), null);
  }
  for (const type of ['uncaughtException', 'unhandledRejection', 'testTimeoutFailure']) assert.equal(first(failure(type, type)), failure(type, type));
  assert.equal(first(''), null);
  for (const value of [null, undefined, {}, 42]) assert.throws(() => first(value), TypeError);
});

test('retains raw syntax/import diagnostics instead of selecting generic process wrappers', () => {
  for (const field of ['exitCode: 1', 'signal: SIGTERM']) {
    const wrapper = failure('file.test.mjs').replace("error: 'Store should not be full after eviction'", "error: 'test failed'")
      .replace('  stack: |-', `  ${field}\n  stack: |-`);
    assert.equal(first('# SyntaxError: invalid token\n' + wrapper), null);
    assert.equal(first(wrapper + '\n' + failure('real assertion')), failure('real assertion'));
  }
});

test('compact repair context keeps diagnostics when previous edits exceed the byte budget', () => {
  const publicFeedback = { passed: false, diagnostics: "Unexpected token '}'" };
  const small = { previousEdits: [{ search: 'old', replace: 'new' }], publicFeedback };
  const snapshot = structuredClone(small);
  assert.deepEqual(JSON.parse(compactRepairFeedback(small)).previousEdits, small.previousEdits);
  assert.deepEqual(small, snapshot);
  const large = compactRepairFeedback({ previousEdits: [{ search: 'x'.repeat(20000), replace: '' }], publicFeedback });
  assert.ok(Buffer.byteLength(large) <= 12000);
  assert.deepEqual(JSON.parse(large).publicFeedback, publicFeedback);
  assert.equal(Object.hasOwn(JSON.parse(large), 'previousEdits'), false);
});

test('oversized diagnostics remain an explicitly truncated JSON string excerpt', () => {
  for (const text of ['x', '\0', '✦', '🦊', '\ud800', '\\"']) {
    const feedback = compactRepairFeedback({ publicFeedback: { diagnostics: text.repeat(20000) } });
    assert.ok(Buffer.byteLength(feedback) <= 12000);
    const value = JSON.parse(feedback);
    assert.equal(value.diagnosticsTruncated, true);
    assert.equal(typeof value.feedbackExcerpt, 'string');
    assert.equal(Object.hasOwn(value, 'publicFeedback'), false);
  }
});

test('compact context captures public feedback once and rejects invalid input', () => {
  let reads = 0;
  const text = compactRepairFeedback({ previousEdits: [{ search: 'x'.repeat(20000) }],
    publicFeedback: { toJSON() { reads++; return { diagnostics: 'error' }; } } });
  assert.equal(reads, 1);
  assert.deepEqual(JSON.parse(text).publicFeedback, { diagnostics: 'error' });
  for (const publicFeedback of [undefined, null, 1, false, () => {}]) {
    assert.throws(() => compactRepairFeedback({ publicFeedback }), TypeError);
  }
  assert.throws(() => compactRepairFeedback({ previousEdits: {}, publicFeedback: 'error' }), TypeError);
});

test('diagnostic excerpts end at a complete Unicode code point', () => {
  for (const prefix of ['', 'a']) {
    const publicFeedback = prefix + '🦊'.repeat(5000);
    const { feedbackExcerpt } = JSON.parse(compactRepairFeedback({ publicFeedback }));
    assert.ok(feedbackExcerpt.isWellFormed());
    assert.equal(feedbackExcerpt, '"' + prefix + '🦊'.repeat(999));
  }
});

test('native feedback preserves fitting payload bytes and supports missing artifacts', () => {
  const previousFiles = [{ path: 'index.js', content: 'original' }];
  const publicFeedback = { valid: true, passed: false, assertions: 1 };
  const snapshot = structuredClone({ previousFiles, publicFeedback });
  const text = compactNativeRepairFeedback({ previousFiles, publicFeedback });
  assert.equal(text, JSON.stringify({
    instruction: 'Repair your previous attempt against the public test feedback. Return edits against the original source above.',
    previousFiles, publicFeedback,
  }));
  assert.deepEqual({ previousFiles, publicFeedback }, snapshot);
  assert.equal(JSON.parse(compactNativeRepairFeedback({ publicFeedback: null })).previousFiles, null);
  assert.equal(JSON.parse(compactNativeRepairFeedback({ publicFeedback: null })).publicFeedback, null);
  for (const value of [undefined, 1, false, () => {}]) {
    assert.throws(() => compactNativeRepairFeedback({ publicFeedback: value }), TypeError);
  }
  assert.throws(() => compactNativeRepairFeedback({ previousFiles: {}, publicFeedback }), TypeError);
});

test('native source overflow keeps diagnostics and explicitly records omitted files', () => {
  const publicFeedback = { passed: false, diagnostics: 'expected one callback, received two' };
  const text = compactNativeRepairFeedback({
    previousFiles: [{ path: 'large.js', content: 'x'.repeat(20000) }], publicFeedback,
  });
  assert.ok(Buffer.byteLength(text) <= 12000);
  const payload = JSON.parse(text);
  assert.deepEqual(payload.publicFeedback, publicFeedback);
  assert.equal(payload.previousFilesOmitted, true);
  assert.equal(Object.hasOwn(payload, 'previousFiles'), false);
  assert.equal(Object.hasOwn(payload, 'diagnosticsTruncated'), false);
});

test('native diagnostic overflow produces a bounded Unicode-safe excerpt', () => {
  for (const value of ['\0', '🦊', '\ud800', '\\"']) {
    const text = compactNativeRepairFeedback({ publicFeedback: value.repeat(20000) });
    assert.ok(Buffer.byteLength(text) <= 12000);
    const payload = JSON.parse(text);
    assert.equal(payload.previousFilesOmitted, true);
    assert.equal(payload.diagnosticsTruncated, true);
    assert.equal(payload.feedbackExcerpt.isWellFormed(), true);
  }
});

test('native cascade accepts compact diagnostics without changing its verification gate', async () => {
  let calls = 0;
  const result = await runNativeCascade({ draftModel: 'cheap', fallbackModel: 'strong', expectedTests: 1,
    fallbackMode: 'repair', invokeAndVerify: async request => {
      if (calls++ === 0) return { artifact: [{ path: 'index.js', content: 'x'.repeat(20000) }], costMicros: 1,
        tests: { valid: true, passed: false, assertions: 1 },
        publicFeedback: compactNativeRepairFeedback({ previousFiles: [{ path: 'index.js', content: 'x'.repeat(20000) }],
          publicFeedback: { diagnostics: 'callback called twice' } }) };
      assert.equal(JSON.parse(request.feedback).publicFeedback.diagnostics, 'callback called twice');
      return { artifact: [{ path: 'index.js', content: 'fixed' }], costMicros: 2,
        tests: { valid: true, passed: false, assertions: 1 } };
    } });
  assert.equal(calls, 2); assert.equal(result.costMicros, 3); assert.equal(result.passed, false);
});
