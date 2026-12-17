import assert from 'node:assert/strict';
import { runVerifiedWorkflow } from './fusion-verified-workflow.mjs';

// The caller owns model admission, accounting and isolated native execution.
export async function runNativeCascade({ draftModel, fallbackModel, expectedTests, invokeAndVerify,
  signal, deadlineMs, onStep, fallbackMode = 'fresh', fallbackAttempts = 1, draftAttempts = 1, repairMissingDraft = true, maxAttempts,
  requireCompilerVerification = false }) {
  assert.ok(Number.isSafeInteger(expectedTests) && expectedTests > 0, 'invalid_expected_tests');
  assert.equal(typeof invokeAndVerify, 'function', 'invalid_native_adapter');
  assert.ok(['fresh', 'repair'].includes(fallbackMode), 'invalid_native_fallback_mode');
  assert.equal(typeof requireCompilerVerification, 'boolean', 'invalid_compiler_verification_option');
  const checks = [], verdicts = [];
  let publicFeedback = null;
  const result = await runVerifiedWorkflow({ strategy: 'cascade', fallbackMode, fallbackAttempts, draftAttempts, repairMissingDraft, maxAttempts,
    models: { draft: draftModel, repair: fallbackModel }, signal, deadlineMs, onStep,
    invoke: async ({ stage, model, signal: callSignal, draft }) => {
      const phase = stage === 'draft' ? 'initial' : stage === 'draft-repair' ? 'initial-repair'
        : stage === 'strong-fallback' ? 'fallback' : 'fallback-repair';
      const context = phase === 'initial-repair' || phase === 'fallback-repair' || phase === 'fallback' && fallbackMode === 'repair'
        ? { draft, feedback: publicFeedback } : {};
      const receipt = await invokeAndVerify({ phase, model, signal: callSignal, ...context });
      assert.ok(receipt && Object.hasOwn(receipt, 'artifact'), 'missing_native_artifact');
      const tests = receipt.tests, passed = tests?.passed, compilerPassed = tests?.compilerPassed;
      if (receipt.artifact === null) {
        assert.equal(tests, null, 'tests_without_native_artifact');
      } else {
        assert.equal(tests?.valid, true, 'incomplete_native_verification');
        if (tests.kind === 'compile-failed' || tests.kind === 'runtime-failed') {
          assert.equal(passed, false, 'contradictory_compiler_verification');
          assert.equal(compilerPassed, tests.kind === 'runtime-failed', 'incomplete_compiler_verification');
          assert.equal(tests.assertions, 0, 'native_verification_count');
        } else {
          assert.equal(tests.assertions, expectedTests, 'native_verification_count');
        }
        assert.equal(typeof passed, 'boolean', 'invalid_native_verdict');
        assert.ok(compilerPassed === undefined || typeof compilerPassed === 'boolean', 'incomplete_compiler_verification');
        assert.ok(!requireCompilerVerification || typeof compilerPassed === 'boolean', 'incomplete_compiler_verification');
        assert.ok(!(passed && compilerPassed === false), 'contradictory_compiler_verification');
        for (const counter of ['skipped', 'cancelled', 'todo']) {
          assert.ok(!(counter in tests) || tests[counter] === 0, 'incomplete_native_verification');
        }
      }
      const needsFeedback = (maxAttempts === undefined || checks.length + 1 < maxAttempts) && (phase === 'initial' && (fallbackMode === 'repair'
        || draftAttempts === 2 && (repairMissingDraft || receipt.artifact !== null))
        || phase === 'initial-repair' && fallbackMode === 'repair'
        || phase === 'fallback' && fallbackAttempts === 2);
      if (needsFeedback && passed !== true) {
        const feedback = receipt.publicFeedback;
        assert.ok(feedback === undefined || typeof feedback === 'string'
          && Buffer.byteLength(feedback) <= 12000, 'invalid_native_public_feedback');
        publicFeedback = feedback ?? null;
      }
      // Native test parsers may return class instances. Keep the receipt intact;
      // runVerifiedWorkflow separately clones candidate artifacts for isolation.
      checks.push(receipt);
      verdicts.push({ runtimePassed: passed, compilerPassed: compilerPassed ?? passed });
      return { artifact: receipt.artifact, costMicros: receipt.costMicros };
    },
    verify: async () => {
      return { ...verdicts.at(-1) };
    },
  });
  return { ...result, checks };
}
