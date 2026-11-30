// Project a complete, flat Go test receipt onto an explicit public test partition.
// Package-level output is excluded because it may contain withheld diagnostics.
import assert from 'node:assert/strict';

export function goPublicFeedbackFromFull(full, publicNames, fullNames) {
  assert.equal(full?.valid, true, 'invalid_full_receipt');
  assert.equal(full.tests, fullNames.length, 'incomplete_full_receipt');
  assert.equal(full.topLevelTests, fullNames.length, 'incomplete_full_receipt');
  assert.equal(new Set(fullNames).size, fullNames.length);
  assert.equal(new Set(publicNames).size, publicNames.length);
  assert.ok(publicNames.length && publicNames.every(name => fullNames.includes(name)), 'invalid_public_partition');
  const terminal = full.events.filter(e => e.Test && !e.Test.includes('/') && ['pass', 'fail', 'skip'].includes(e.Action));
  assert.deepEqual(terminal.map(e => e.Test).sort(), [...fullNames].sort(), 'full_test_identity');
  assert.ok(terminal.every(e => e.Action !== 'skip'), 'skipped_full_test');
  const failed = terminal.filter(e => e.Action === 'fail').map(e => e.Test);
  assert.deepEqual([...full.failed].sort(), [...failed].sort(), 'full_failure_identity');
  assert.equal(full.passed, failed.length === 0, 'full_pass_identity');
  const selected = failed.filter(name => publicNames.includes(name));
  return { passed: selected.length === 0, tests: publicNames.length, failed: selected,
    output: full.events.filter(e => e.Test && publicNames.some(name => e.Test === name || e.Test.startsWith(name + '/')))
      .map(e => e.Output ?? '').join('').slice(-8000) };
}
