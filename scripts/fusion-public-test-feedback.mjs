// Project a complete, flat Go test receipt onto an explicit public test partition.
// Package-level output is excluded because it may contain withheld diagnostics.
import assert from 'node:assert/strict';

export function goPublicFeedbackFromFull(full, publicNames, fullNames) {
  assert.equal(full?.valid, true, 'invalid_full_receipt');
  assert.equal(full.tests, fullNames.length, 'incomplete_full_receipt');
  assert.equal(full.topLevelTests, fullNames.length, 'incomplete_full_receipt');
  const roster = new Set(fullNames);
  const exposed = new Set(publicNames);
  assert.equal(roster.size, fullNames.length);
  assert.equal(exposed.size, publicNames.length);
  assert.ok(publicNames.length && publicNames.every(name => roster.has(name)), 'invalid_public_partition');
  assert.ok(full.events.every(e => !e.Test || (roster.has(e.Test) && !e.Test.includes('/'))), 'unexpected_test_event');
  const terminal = full.events.filter(e => e.Test && ['pass', 'fail', 'skip'].includes(e.Action));
  assert.deepEqual(terminal.map(e => e.Test).sort(), [...fullNames].sort(), 'full_test_identity');
  assert.ok(terminal.every(e => e.Action !== 'skip'), 'skipped_full_test');
  const failed = terminal.filter(e => e.Action === 'fail').map(e => e.Test);
  assert.deepEqual([...full.failed].sort(), [...failed].sort(), 'full_failure_identity');
  assert.equal(full.passed, failed.length === 0, 'full_pass_identity');
  const selected = failed.filter(name => exposed.has(name));
  return { passed: selected.length === 0, tests: publicNames.length, failed: selected,
    output: full.events.filter(e => exposed.has(e.Test))
      .map(e => e.Output ?? '').join('').slice(-8000) };
}
