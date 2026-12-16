export {goTypeMismatchRepairHint} from './fusion-go-type-feedback.mjs';
export {GoSourceConstraintError, GoSourceSyntaxError, identifyGoBuildConstraintError, identifyGoCompilerSyntaxError, identifyGoSourceSyntaxError} from './fusion-go-source-error.mjs';
import assert from 'node:assert/strict';

// The roster must describe only the public tests actually executed, including
// nested tests. This validates a public receipt; it does not project a full run.
export function goFailureFeedback(result, expectedNames, { maxOutputBytes = 8000, expectedSkippedTests = [] } = {}) {
  assert.equal(result?.valid, true, 'invalid_public_receipt');
  assert.ok(Array.isArray(expectedNames) && expectedNames.length > 0, 'invalid_public_roster');
  assert.ok(expectedNames.every(name => typeof name === 'string' && name.length > 0), 'invalid_public_roster');
  const roster = new Set(expectedNames);
  assert.equal(roster.size, expectedNames.length, 'duplicate_public_test');
  for (const name of roster) {
    // A t.Run label can contain slashes without emitting intermediate tests.
    const separator = name.indexOf('/');
    if (separator !== -1) assert.ok(roster.has(name.slice(0, separator)), 'missing_public_parent');
  }
  assert.equal(result.tests, expectedNames.length, 'incomplete_public_receipt');
  assert.equal(result.topLevelTests, expectedNames.filter(name => !name.includes('/')).length, 'incomplete_public_receipt');
  assert.ok(Number.isSafeInteger(maxOutputBytes) && maxOutputBytes > 0 && maxOutputBytes <= 65536, 'invalid_output_limit');
  assert.ok(Array.isArray(result.events), 'invalid_public_events');
  assert.ok(result.events.every(event => (!event.Test || roster.has(event.Test))
    && (event.Output === undefined || typeof event.Output === 'string')), 'unexpected_public_event');
  const terminal = result.events.filter(event => event.Test && ['pass', 'fail', 'skip'].includes(event.Action));
  assert.deepEqual(terminal.map(event => event.Test).sort(), [...roster].sort(), 'public_test_identity');
  assert.ok(Array.isArray(expectedSkippedTests) && expectedSkippedTests.every(name => roster.has(name))
    && new Set(expectedSkippedTests).size === expectedSkippedTests.length, 'invalid_public_skips');
  const skipped = terminal.filter(event => event.Action === 'skip').map(event => event.Test).sort();
  assert.deepEqual(skipped, [...expectedSkippedTests].sort(), 'skipped_public_test');
  const recordedSkips = result.skipped ?? [];
  assert.ok(Array.isArray(recordedSkips), 'public_skip_identity');
  assert.deepEqual([...recordedSkips].sort(), skipped, 'public_skip_identity');
  assert.ok(terminal.some(event => event.Action !== 'skip'), 'all_public_tests_skipped');
  const failed = terminal.filter(event => event.Action === 'fail').map(event => event.Test);
  assert.deepEqual([...result.failed].sort(), [...failed].sort(), 'public_failure_identity');
  assert.equal(result.passed, failed.length === 0, 'public_pass_identity');
  const failures = new Set(failed);
  const bytes = Buffer.from(result.events.filter(event => failures.has(event.Test)).map(event => event.Output ?? '').join(''));
  let start = Math.max(0, bytes.length - maxOutputBytes);
  // A bounded tail must not start in the middle of a UTF-8 code point.
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
  return { passed: result.passed, tests: result.tests, failed, ...(skipped.length ? { skipped } : {}),
    output: bytes.subarray(start).toString('utf8'), outputTruncated: bytes.length > maxOutputBytes };
}
