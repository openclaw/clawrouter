import assert from 'node:assert/strict';

async function bounded(signal, operation) {
  signal.throwIfAborted();
  let abort;
  const stopped = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
  try { return await Promise.race([Promise.resolve().then(() => { signal.throwIfAborted(); return operation(); }), stopped]); }
  finally { signal.removeEventListener('abort', abort); }
}

function verdict(value, dimensions) {
  const result = structuredClone(value);
  assert.ok(result && typeof result.passed === 'boolean', 'invalid_refinement_verdict');
  if (result.passed) {
    assert.ok(Array.isArray(result.quality) && result.quality.length >= 1 && result.quality.length <= 16
      && [...result.quality].every(score => Number.isFinite(score) && score >= 0)
      && (dimensions === undefined || result.quality.length === dimensions), 'invalid_refinement_quality');
  }
  return result;
}

export async function runVerifiedRefinement({ artifact, attempts, budgetMicros, initialCostMicros = 0,
  invoke, verify, onStep = () => {}, deadlineMs = 900000, signal: callerSignal, includePreviousAttempt = false, targetQuality }) {
  assert.ok(artifact !== null && artifact !== undefined, 'missing_refinement_baseline');
  assert.ok(Number.isSafeInteger(budgetMicros) && budgetMicros >= 0, 'invalid_refinement_budget');
  assert.ok(Number.isSafeInteger(initialCostMicros) && initialCostMicros >= 0, 'invalid_refinement_initial_cost');
  assert.ok(Number.isSafeInteger(deadlineMs) && deadlineMs >= 1 && deadlineMs <= 1800000, 'invalid_refinement_deadline');
  assert.ok(typeof invoke === 'function' && typeof verify === 'function' && typeof onStep === 'function', 'invalid_refinement_callback');
  assert.equal(typeof includePreviousAttempt, 'boolean', 'invalid_refinement_previous_attempt_option');
  if (targetQuality !== undefined) assert.ok(Array.isArray(targetQuality) && targetQuality.length >= 1 && targetQuality.length <= 16
    && [...targetQuality].every(score => Number.isFinite(score) && score >= 0), 'invalid_refinement_target');
  const target = targetQuality === undefined ? undefined : [...targetQuality];
  assert.ok(Array.isArray(attempts) && attempts.length >= 1 && attempts.length <= 8, 'invalid_refinement_attempts');
  const planned = structuredClone(attempts), ids = new Set();
  let maximumCostMicros = 0;
  for (const attempt of planned) {
    assert.ok(attempt && typeof attempt.id === 'string' && attempt.id.trim() && attempt.id.length <= 128
      && !ids.has(attempt.id), 'invalid_refinement_id');
    ids.add(attempt.id);
    assert.ok(typeof attempt.model === 'string' && attempt.model.trim() && attempt.model.length <= 256, 'invalid_refinement_model');
    assert.ok(Number.isSafeInteger(attempt.maxCostMicros) && attempt.maxCostMicros >= 0, 'invalid_refinement_cost_bound');
    maximumCostMicros += attempt.maxCostMicros;
    assert.ok(Number.isSafeInteger(maximumCostMicros) && maximumCostMicros <= budgetMicros
      && Number.isSafeInteger(initialCostMicros + maximumCostMicros), 'refinement_over_budget');
  }
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  let bestArtifact = structuredClone(artifact), checks = 0, costMicros = 0;
  const check = async (candidate, stage, id, model, dimensions) => {
    checks++;
    return verdict(await bounded(signal, () => verify({ artifact: structuredClone(candidate), stage, id, model, signal })), dimensions);
  };
  let best = await check(bestArtifact, 'baseline', null, null);
  assert.ok(best.passed, 'unverified_refinement_baseline');
  const baselineQuality = [...best.quality], steps = [];
  assert.ok(target === undefined || target.length === baselineQuality.length, 'invalid_refinement_target_dimensions');
  const targetReached = () => target !== undefined && best.quality.every((score, i) => score <= target[i]);
  let feedback = structuredClone(best), previousAttempt = null;
  for (const attempt of planned) {
    if (targetReached()) break;
    const generated = structuredClone(await bounded(signal, () => invoke({ ...attempt,
      baseline: { artifact: structuredClone(bestArtifact), verification: structuredClone(best) },
      feedback: structuredClone(feedback), signal,
      ...(includePreviousAttempt ? { previousAttempt: structuredClone(previousAttempt) } : {}) })));
    assert.ok(generated && Object.hasOwn(generated, 'artifact') && generated.artifact !== undefined
      && Number.isSafeInteger(generated.costMicros) && generated.costMicros >= 0
      && generated.costMicros <= attempt.maxCostMicros, 'invalid_refinement_generation');
    costMicros += generated.costMicros;
    let status, verification;
    if (generated.artifact === null) {
      status = 'unusable';
      verification = { passed: false, feedback: generated.feedback ?? 'No usable refinement.' };
    } else {
      verification = await check(generated.artifact, 'candidate', attempt.id, attempt.model, baselineQuality.length);
      if (!verification.passed) status = 'failed-verification';
      else if (verification.quality.every((score, i) => score <= best.quality[i])
        && verification.quality.some((score, i) => score < best.quality[i])) {
        status = 'accepted';
        bestArtifact = generated.artifact;
        best = verification;
      } else status = 'not-improved';
    }
    feedback = verification;
    const step = { id: attempt.id, model: attempt.model, costMicros: generated.costMicros, status,
      ...(verification.passed ? { quality: [...verification.quality] } : {}) };
    if (includePreviousAttempt) previousAttempt = { ...step, artifact: generated.artifact, verification };
    steps.push(step);
    await bounded(signal, () => onStep(structuredClone(step)));
  }
  signal.throwIfAborted();
  return { artifact: bestArtifact, verification: structuredClone(best), baselineQuality, quality: [...best.quality],
    improved: steps.some(step => step.status === 'accepted'), steps, checks, costMicros,
    totalCostMicros: initialCostMicros + costMicros, maximumCostMicros,
    ...(target === undefined ? {} : { stopReason: targetReached() ? 'target-reached' : 'attempts-exhausted',
      skippedAttempts: planned.length - steps.length }) };
}
