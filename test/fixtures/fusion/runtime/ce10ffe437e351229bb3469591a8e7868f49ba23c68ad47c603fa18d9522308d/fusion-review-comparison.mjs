import assert from 'node:assert/strict';
import {runDirectReviewWorkflow, runVerifiedWorkflow} from './fusion-verified-workflow.mjs';

const reviewNames = ['cross-review', 'cheap-review', 'strong-review'];
const validModel = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 256;

export async function compareReviewPolicies({models, invoke, verify,
  prefixOrder = ['cheap', 'strong'], order = reviewNames, deadlineMs = 900000, signal}) {
  const prefixes = Array.isArray(prefixOrder) ? [...prefixOrder] : [];
  const reviews = Array.isArray(order) ? [...order] : [];
  assert.ok(models && validModel(models.cheap) && validModel(models.strong) && models.cheap !== models.strong, 'invalid_review_models');
  assert.ok(prefixes.length === 2 && new Set(prefixes).size === 2 && prefixes.every(x => ['cheap', 'strong'].includes(x)), 'invalid_review_prefix_order');
  assert.ok(reviews.length === 3 && new Set(reviews).size === 3 && reviews.every(x => reviewNames.includes(x)), 'invalid_review_order');
  assert.ok(typeof invoke === 'function' && typeof verify === 'function', 'invalid_review_callbacks');
  assert.ok(Number.isSafeInteger(deadlineMs) && deadlineMs > 0 && deadlineMs <= 1800000, 'invalid_review_deadline');
  const pool = structuredClone(models), sharedSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(deadlineMs)]) : AbortSignal.timeout(deadlineMs);
  const drafts = {}, branches = {}, physicalCalls = [];
  let physicalCostMicros = 0;
  async function dispatch(branch, request, stage = request.stage) {
    assert.ok(physicalCalls.length < 5, 'review_comparison_call_limit');
    sharedSignal.throwIfAborted();
    const result = await invoke({branch, stage, model: request.model, signal: request.signal,
      artifact: structuredClone(request.artifact ?? request.draft ?? null),
      feedback: structuredClone(request.feedback ?? null)});
    assert.ok(result && Object.hasOwn(result, 'artifact') && result.artifact !== undefined
      && Number.isSafeInteger(result.costMicros) && result.costMicros >= 0
      && Number.isSafeInteger(physicalCostMicros + result.costMicros), 'invalid_review_generation');
    const receipt = {artifact: structuredClone(result.artifact), costMicros: result.costMicros,
      ...(result.feedback === undefined ? {} : {feedback: structuredClone(result.feedback)})};
    physicalCostMicros += result.costMicros;
    physicalCalls.push({branch, stage, model: request.model, costMicros: result.costMicros});
    return receipt;
  }
  for (const name of prefixes) {
    drafts[name] = await runVerifiedWorkflow({models: {draft: pool[name], repair: pool[name]}, strategy: 'cascade',
      maxAttempts: 1, deadlineMs, signal: sharedSignal,
      invoke: request => dispatch(name + '-draft', request),
      verify: request => verify({...request, branch: name + '-draft'})});
  }
  for (const name of reviews) {
    sharedSignal.throwIfAborted();
    const prefix = drafts[name === 'strong-review' ? 'strong' : 'cheap'];
    const model = name === 'cheap-review' ? pool.cheap : pool.strong;
    let result, tailCostMicros, mode;
    if (prefix.artifact === null) {
      mode = 'admission-retry';
      result = await runVerifiedWorkflow({models: {draft: model, repair: model}, strategy: 'cascade',
        maxAttempts: 1, deadlineMs, signal: sharedSignal,
        invoke: request => dispatch(name, {...request, feedback: prefix.verification}, mode),
        verify: request => verify({...request, stage: mode, branch: name})});
      tailCostMicros = result.costMicros;
    } else {
      mode = 'review';
      result = await runDirectReviewWorkflow({model, artifact: prefix.artifact, initialCostMicros: prefix.costMicros,
        maxRepairAttempts: 0, deadlineMs, signal: sharedSignal,
        invoke: request => dispatch(name, request),
        verify: request => {
          if (request.stage === 'initial') {
            assert.deepEqual(request.artifact, prefix.artifact, 'changed_review_prefix');
            return Promise.resolve(structuredClone(prefix.verification));
          }
          return verify({...request, branch: name});
        }});
      tailCostMicros = result.costMicros - prefix.costMicros;
    }
    assert.ok(Number.isSafeInteger(tailCostMicros) && tailCostMicros >= 0
      && Number.isSafeInteger(prefix.costMicros + tailCostMicros), 'invalid_review_attribution');
    const reviewedPass = (mode === 'review' ? result.publicPassed : result.passed)
      && result.verification.advisoryPassed !== false;
    const retainedPrefix = !reviewedPass && prefix.passed;
    branches[name] = {mode, result, retainedPrefix,
      artifact: structuredClone(retainedPrefix ? prefix.artifact : result.artifact),
      verification: structuredClone(retainedPrefix ? prefix.verification : result.verification),
      publicPassed: reviewedPass || retainedPrefix,
      tailCostMicros, tailElapsedMs: result.elapsedMs,
      attributedCostMicros: prefix.costMicros + tailCostMicros,
      attributedElapsedMs: prefix.elapsedMs + result.elapsedMs};
  }
  return {drafts, branches, prefixOrder: prefixes, order: reviews, physicalCalls, physicalCostMicros};
}
