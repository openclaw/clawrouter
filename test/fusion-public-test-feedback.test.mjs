import assert from 'node:assert/strict';
import test from 'node:test';
import { goPublicFeedbackFromFull } from '../scripts/fusion-public-test-feedback.mjs';

const fixture = () => ({ valid: true, passed: false, tests: 3, topLevelTests: 3,
  failed: ['TestOld', 'TestHidden'], events: [
    { Test: 'TestNew', Action: 'pass' },
    { Test: 'TestOld', Action: 'output', Output: 'PUBLIC_FAILURE' },
    { Test: 'TestOld', Action: 'fail' },
    { Test: 'TestHidden', Action: 'output', Output: 'HIDDEN_FAILURE' },
    { Test: 'TestHidden', Action: 'fail' },
    { Action: 'output', Output: 'PACKAGE_OUTPUT_UNSAFE' },
  ] });
const names = ['TestNew', 'TestOld', 'TestHidden'];

test('acceptance projection exposes only selected tests and their output', () => {
  const result = fixture(), snapshot = JSON.stringify(result);
  assert.deepEqual(goPublicFeedbackFromFull(result, ['TestNew', 'TestOld'], names), {
    passed: false, tests: 2, failed: ['TestOld'], output: 'PUBLIC_FAILURE',
  });
  assert.deepEqual(goPublicFeedbackFromFull(result, ['TestNew'], names), {
    passed: true, tests: 1, failed: [], output: '',
  });
  assert.equal(JSON.stringify(result), snapshot);
});

test('acceptance projection rejects incomplete or inconsistent receipt identities', () => {
  for (const mutate of [
    value => { value.valid = false; },
    value => { value.tests = 2; },
    value => { value.topLevelTests = 2; },
    value => { value.events.pop(); value.events.pop(); },
    value => { value.events[0].Test = 'TestUnexpected'; },
    value => { value.events[0].Action = 'skip'; },
    value => { value.failed = ['TestOld']; },
    value => { value.passed = true; },
  ]) {
    const value = fixture(); mutate(value);
    assert.throws(() => goPublicFeedbackFromFull(value, ['TestNew', 'TestOld'], names));
  }
  assert.throws(() => goPublicFeedbackFromFull(fixture(), ['TestAbsent'], names));
  assert.throws(() => goPublicFeedbackFromFull(fixture(), ['TestOld', 'TestOld'], names));
});

test('a flat receipt rejects events from undeclared tests', () => {
  for (const event of [
    { Test: 'TestOld/format', Action: 'pass' },
    { Test: 'TestOld/format', Action: 'output', Output: 'child diagnostic' },
    { Test: 'TestExtra', Action: 'output', Output: 'unlisted diagnostic' },
  ]) {
    const value = fixture();
    value.events.push(event);
    assert.throws(() => goPublicFeedbackFromFull(value, ['TestOld'], names), /unexpected_test_event/);
  }
});

