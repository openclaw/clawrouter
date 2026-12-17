import assert from 'node:assert/strict';

function preservationReceipt(value, testsSha256, expectedTests) {
  const {valid, passed, testsSha256: reportedDigest, tests, failed, skipped, cancelled} = value ?? {};
  assert.ok(valid === true && typeof passed === 'boolean'
    && reportedDigest === testsSha256 && tests === expectedTests
    && skipped === 0 && cancelled === 0
    && Number.isSafeInteger(failed) && failed >= 0 && failed <= expectedTests
    && passed === (failed === 0), 'invalid_preservation_receipt');
  return {valid: true, passed, testsSha256, tests: expectedTests, failed, skipped: 0, cancelled: 0};
}

export function createPreservationPrecheck({testsSha256, expectedTests, baseline, reference, test}) {
  assert.ok(typeof testsSha256 === 'string' && /^[a-f0-9]{64}$/.test(testsSha256)
    && Number.isSafeInteger(expectedTests) && expectedTests > 0
    && typeof test === 'function', 'invalid_preservation_precheck');
  assert.ok(preservationReceipt(baseline, testsSha256, expectedTests).passed,
    'preservation_baseline_failed');
  assert.ok(preservationReceipt(reference, testsSha256, expectedTests).passed,
    'preservation_reference_failed');
  return async opened => preservationReceipt(await test(opened), testsSha256, expectedTests);
}

// Reject failed public tests before compilation; acceptance still requires both.
export async function verifyPublicCandidate({ open, precheck, test, compile, expectedTests }) {
  assert.ok(Number.isSafeInteger(expectedTests) && expectedTests > 0, 'invalid_expected_tests');
  assert.ok(precheck === undefined || typeof precheck === 'function', 'invalid_precheck');
  const start = performance.now(), opened = await open();
  try {
    const preliminary = precheck === undefined ? undefined : await precheck(opened);
    if (precheck !== undefined && preliminary?.passed !== true) {
      return { precheck: preliminary,
        tests: { valid: false, passed: false, skipped: true, reason: 'precheck_failed' },
        runtimePassed: false, compiler: { passed: false, skipped: true, reason: 'precheck_failed' },
        runtime: opened.runtime, totalMs: performance.now() - start };
    }
    const tests = await test(opened);
    const eligible = tests?.valid === true && tests.passed === true
      && tests.skipped === 0 && tests.tests === expectedTests;
    const compiler = eligible ? await compile(opened.box)
      : { passed: false, skipped: true, reason: 'public_tests_failed' };
    return { ...(precheck === undefined ? {} : { precheck: preliminary }),
      tests, runtimePassed: eligible, compiler, runtime: opened.runtime, totalMs: performance.now() - start };
  } finally {
    await opened.box.close();
  }
}
