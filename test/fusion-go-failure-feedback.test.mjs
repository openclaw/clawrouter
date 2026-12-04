import assert from 'node:assert/strict';
import test from 'node:test';
import { goFailureFeedback } from '../scripts/fusion-go-failure-feedback.mjs';

const names = ['TestSuite', 'TestSuite/bad', 'TestSuite/ok', 'TestOther'];
const fixture = () => ({ valid: true, passed: false, tests: 4, topLevelTests: 2,
  failed: ['TestSuite', 'TestSuite/bad'], events: [
    { Test: 'TestSuite/bad', Action: 'output', Output: 'useful failure\n' },
    { Test: 'TestSuite/bad', Action: 'fail' },
    { Test: 'TestSuite/ok', Action: 'output', Output: 'passing log\n'.repeat(2000) },
    { Test: 'TestSuite/ok', Action: 'pass' },
    { Test: 'TestSuite', Action: 'fail' },
    { Test: 'TestOther', Action: 'pass' },
    { Action: 'output', Output: 'package output must not be exposed' },
  ] });

test('passing output cannot push a failed child diagnostic out of the budget', () => {
  const value = fixture(), before = JSON.stringify(value);
  assert.ok(!value.events.map(e => e.Output ?? '').join('').slice(-8000).includes('useful failure'));
  assert.deepEqual(goFailureFeedback(value, names), {
    passed: false, tests: 4, failed: ['TestSuite/bad', 'TestSuite'], output: 'useful failure\n', outputTruncated: false,
  });
  assert.equal(JSON.stringify(value), before);
});

test('complete public identity and outcomes are required before output selection', () => {
  for (const mutate of [
    v => { v.valid = false; }, v => { v.tests--; }, v => { v.topLevelTests--; },
    v => { v.events[3].Action = 'skip'; }, v => { v.failed = ['TestSuite']; },
    v => { v.passed = true; }, v => { v.events[3].Test = 'TestSuite/bad'; },
    v => { v.events.push({ Test: 'TestHidden', Action: 'output', Output: 'private' }); },
  ]) {
    const value = fixture(); mutate(value);
    assert.throws(() => goFailureFeedback(value, names));
  }
  assert.throws(() => goFailureFeedback(fixture(), [...names, names[0]]));
  assert.throws(() => goFailureFeedback(fixture(), names.filter(n => n !== 'TestSuite')));
});

test('failed output has an explicit byte limit without breaking UTF-8', () => {
  const value = fixture(); value.events[0].Output = 'é'.repeat(10);
  const result = goFailureFeedback(value, names, { maxOutputBytes: 7 });
  assert.equal(result.output, 'é'.repeat(3));
  assert.equal(result.outputTruncated, true);
  assert.ok(Buffer.byteLength(result.output) <= 7);
  for (const limit of [0, -1, 1.5, 65537]) assert.throws(() => goFailureFeedback(value, names, { maxOutputBytes: limit }));
});

test('passing receipts return no diagnostic text', () => {
  const value = fixture(); value.passed = true; value.failed = [];
  value.events = value.events.map(e => ({ ...e, Action: e.Action === 'fail' ? 'pass' : e.Action }));
  assert.equal(goFailureFeedback(value, names).output, '');
});

test('only exact declared skips can enter review feedback', () => {
  const value = fixture(); value.events.at(-2).Action = 'skip'; value.skipped = ['TestOther'];
  const options = { expectedSkippedTests: ['TestOther'] };
  assert.throws(() => goFailureFeedback(value, names), /skipped_public_test/);
  assert.deepEqual(goFailureFeedback(value, names, options).skipped, ['TestOther']);
  for (const expectedSkippedTests of [['TestOther', 'TestOther'], ['TestMissing'], []])
    assert.throws(() => goFailureFeedback(value, names, { expectedSkippedTests }));
  const changed = structuredClone(value); changed.skipped = [];
  assert.throws(() => goFailureFeedback(changed, names, options), /public_skip_identity/);
  const all = { valid: true, passed: true, tests: 1, topLevelTests: 1, failed: [], skipped: ['TestOnly'],
    events: [{ Test: 'TestOnly', Action: 'skip' }] };
  assert.throws(() => goFailureFeedback(all, ['TestOnly'], { expectedSkippedTests: ['TestOnly'] }), /all_public_tests_skipped/);
});

test('accepts declared skip identities reported in Go event order', () => {
  const value = fixture();
  for (const event of value.events) {
    if (event.Action === 'pass') event.Action = 'skip';
  }
  value.skipped = Object.freeze(['TestSuite/ok', 'TestOther']);
  const expectedSkippedTests = ['TestOther', 'TestSuite/ok'];
  assert.deepEqual(goFailureFeedback(value, names, { expectedSkippedTests }).skipped, expectedSkippedTests);
});

test('literal slash labels do not require nonexistent intermediate test events', () => {
  for (const label of ['path/to/file', 'https://example.test/path', '/absolute/path', 'trailing/']) {
    const name = 'TestSuite/' + label;
    const value = { valid: true, passed: false, tests: 2, topLevelTests: 1,
      failed: [name, 'TestSuite'], events: [
        { Test: name, Action: 'output', Output: 'literal path failure\n' },
        { Test: name, Action: 'fail' }, { Test: 'TestSuite', Action: 'fail' },
      ] };
    assert.equal(goFailureFeedback(value, ['TestSuite', name]).output, 'literal path failure\n');
    assert.throws(() => goFailureFeedback(value, [name]), /missing_public_parent/);
    assert.throws(() => goFailureFeedback(value, ['TestSuite', 'TestSuite/unrelated']));
  }
});
