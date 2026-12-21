// Caller-side workflow. The caller owns model adapters, budget reservations,
// isolated verification and artifact storage; this module makes no network calls.
const isPassed = result => result.verification.runtimePassed && result.verification.compilerPassed;
const acceptsDraft = result => isPassed(result) && result.verification.advisoryPassed !== false;
const compilerOnly = result => result.verification.runtimePassed && !result.verification.compilerPassed;
const validModel = id => typeof id === 'string' && Boolean(id.trim()) && id.length <= 256;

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

/** Ordered workers share only verified artifacts. Callers own provider admission,
 * durable budget reservations, stage-specific checks and cancellation cleanup. */
export async function runSequentialWorkflow({ stages, artifact, invoke, verify, onStep = () => {},
  initialCostMicros = 0, deadlineMs = 900000, signal: callerSignal }) {
  const plan = structuredClone(stages);
  if (!Array.isArray(plan) || plan.length < 1 || plan.length > 8
    || Array.from(plan).some(stage => !stage || typeof stage !== 'object' || Array.isArray(stage)
      || Object.keys(stage).sort().join(',') !== 'id,model'
      || typeof stage.id !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(stage.id) || !validModel(stage.model))
    || new Set(plan.map(stage => stage.id)).size !== plan.length
    || artifact === undefined || !Number.isSafeInteger(initialCostMicros) || initialCostMicros < 0
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000
    || [invoke, verify, onStep].some(callback => typeof callback !== 'function')) {
    throw new Error('invalid_sequential_workflow');
  }
  const started = performance.now(), steps = [];
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  let current = structuredClone(artifact), verification = null, costMicros = initialCostMicros, completedStages = 0;
  for (const [index, stage] of plan.entries()) {
    const before = performance.now(), final = index === plan.length - 1;
    const generated = structuredClone(await bounded(signal, () => invoke({ stage: stage.id, model: stage.model, index,
      final, artifact: structuredClone(current), signal })));
    if (!generated || !Object.hasOwn(generated, 'artifact') || generated.artifact === undefined
      || !Number.isSafeInteger(generated.costMicros) || generated.costMicros < 0
      || !Number.isSafeInteger(costMicros + generated.costMicros)) throw new Error('invalid_generation_receipt');
    costMicros += generated.costMicros;
    current = structuredClone(generated.artifact);
    if (current === null) verification = {runtimePassed: false, compilerPassed: false};
    else {
      const receipt = structuredClone(await bounded(signal, () => verify({ stage: stage.id, model: stage.model, index,
        final, artifact: structuredClone(current), signal })));
      if (!receipt || typeof receipt.runtimePassed !== 'boolean' || typeof receipt.compilerPassed !== 'boolean'
        || receipt.advisoryPassed !== undefined && typeof receipt.advisoryPassed !== 'boolean') {
        throw new Error('invalid_verification_receipt');
      }
      verification = receipt;
    }
    const stagePassed = verification.runtimePassed && verification.compilerPassed && verification.advisoryPassed !== false;
    if (stagePassed) completedStages++;
    const step = {stage: stage.id, model: stage.model, index, final, stagePassed,
      publicPassed: final && stagePassed, costMicros: generated.costMicros, elapsedMs: performance.now() - before};
    steps.push(step);
    await bounded(signal, () => onStep(structuredClone(step)));
    if (!stagePassed) break;
  }
  return {artifact: current, verification, steps, completedStages,
    publicPassed: completedStages === plan.length, costMicros, elapsedMs: performance.now() - started};
}

/**
 * Opt-in mentor review of an existing artifact, followed by one worker revision
 * and at most one public-check repair, with an optional artifact-admission retry.
 * The adapter must validate and ground
 * findings before returning them; null explicitly means an unusable review.
 * Callers own budget reservation, public-only verification and cancellation of
 * provider work. Errors stop execution without authorizing another call.
 */
export async function runMentoredWorkflow({ models, artifact, initialCostMicros = 0,
  invoke, verify, onStep = () => {}, maxRepairAttempts = 1, repairRejectedArtifact = false,
  deadlineMs = 900000, signal: callerSignal }) {
  if (!models || !validModel(models.mentor) || !validModel(models.worker) || artifact === undefined
    || !Number.isSafeInteger(initialCostMicros) || initialCostMicros < 0 || ![0, 1].includes(maxRepairAttempts)
    || typeof repairRejectedArtifact !== 'boolean'
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000
    || typeof invoke !== 'function' || typeof verify !== 'function' || typeof onStep !== 'function') {
    throw new Error('invalid_mentored_workflow');
  }
  const { mentor, worker } = models;
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  const started = performance.now(), steps = [];
  let costMicros = initialCostMicros, reviewStatus = 'not-run';
  async function check(value, stage, model) {
    if (value === null) return { runtimePassed: false, compilerPassed: false };
    const result = await bounded(signal, () => verify({ artifact: structuredClone(value), stage, model, signal }));
    if (!result || typeof result.runtimePassed !== 'boolean' || typeof result.compilerPassed !== 'boolean'
      || (result.advisoryPassed !== undefined && typeof result.advisoryPassed !== 'boolean')) {
      throw new Error('invalid_verification_receipt');
    }
    return structuredClone(result);
  }
  async function call(stage, model, current, findings) {
    const before = performance.now();
    const result = await bounded(signal, () => invoke({ stage, model, signal,
      artifact: structuredClone(current.artifact), feedback: structuredClone(current.verification),
      findings: structuredClone(findings) }));
    if (!result || !Number.isSafeInteger(result.costMicros) || result.costMicros < 0
      || !Number.isSafeInteger(costMicros + result.costMicros)) throw new Error('invalid_generation_receipt');
    costMicros += result.costMicros;
    return { result, cost: result.costMicros, before };
  }
  async function record(stage, model, cost, before, extra) {
    const step = { stage, model, costMicros: cost, elapsedMs: performance.now() - before, ...extra };
    steps.push(step);
    await bounded(signal, () => onStep({ ...step }));
  }
  const finish = current => ({ ...current, publicPassed: isPassed(current), reviewStatus,
    steps, costMicros, elapsedMs: performance.now() - started });
  signal.throwIfAborted();
  let current = { artifact: structuredClone(artifact), verification: null };
  current.verification = await check(current.artifact, 'initial', null);
  if (current.artifact === null) return finish(current);
  const review = await call('mentor-review', mentor, current, null);
  if (!Object.hasOwn(review.result, 'findings') || (review.result.findings !== null
    && (!Array.isArray(review.result.findings) || review.result.findings.length > 4))) {
    throw new Error('invalid_review_receipt');
  }
  const findings = structuredClone(review.result.findings);
  reviewStatus = findings === null ? 'rejected' : findings.length ? 'findings' : 'empty';
  await record('mentor-review', mentor, review.cost, review.before, { reviewStatus });
  if (!findings?.length) return finish(current);
  let rejectedInput = null;
  for (let attempt = 0; attempt <= maxRepairAttempts; attempt++) {
    const stage = attempt === 0 ? 'worker-revision' : 'worker-repair';
    const input = current;
    const generated = await call(stage, worker, current, findings);
    if (!Object.hasOwn(generated.result, 'artifact') || generated.result.artifact === undefined) {
      throw new Error('invalid_generation_receipt');
    }
    const next = structuredClone(generated.result.artifact);
    if (repairRejectedArtifact && next === null && generated.result.rejection?.kind === 'artifact-validation') {
      if (!Object.hasOwn(generated.result.rejection, 'feedback') || generated.result.rejection.feedback === undefined) {
        throw new Error('invalid_generation_receipt');
      }
      rejectedInput = { artifact: structuredClone(input.artifact), verification: {
        runtimePassed: false, compilerPassed: false,
        feedback: { rejected: 'artifact-validation', diagnostics: structuredClone(generated.result.rejection.feedback),
          previousVerification: structuredClone(input.verification) },
      } };
    }
    current = { artifact: next, verification: await check(next, stage, worker) };
    await record(stage, worker, generated.cost, generated.before, {
      runtimePassed: current.verification.runtimePassed, compilerPassed: current.verification.compilerPassed });
    if (current.artifact === null || isPassed(current)) break;
  }
  if (rejectedInput) {
    const stage = 'worker-admission-repair';
    const generated = await call(stage, worker, rejectedInput, findings);
    if (!Object.hasOwn(generated.result, 'artifact') || generated.result.artifact === undefined) {
      throw new Error('invalid_generation_receipt');
    }
    const next = structuredClone(generated.result.artifact);
    current = { artifact: next, verification: await check(next, stage, worker) };
    await record(stage, worker, generated.cost, generated.before, {
      runtimePassed: current.verification.runtimePassed, compilerPassed: current.verification.compilerPassed });
  }
  return finish(current);
}

// A retained verdict must describe bytes that later adapters cannot mutate.
function assertUnsharedReviewData(root) {
  if (typeof SharedArrayBuffer === 'undefined') return;
  const pending = [root], seen = new Set();
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (value instanceof SharedArrayBuffer ||
      ((ArrayBuffer.isView(value) || (typeof WebAssembly !== 'undefined' && value instanceof WebAssembly.Memory)) &&
        value.buffer instanceof SharedArrayBuffer)) {
      throw new Error('shared_review_data_cannot_be_retained');
    }
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) continue;
    if (value instanceof Map) {
      for (const [key, entry] of value) pending.push(key, entry);
    } else if (value instanceof Set) {
      for (const entry of value) pending.push(entry);
    } else {
      for (const key of Object.getOwnPropertyNames(value)) pending.push(value[key]);
    }
  }
}

/**
 * Review and edit an existing artifact in one call, with at most one repair.
 * A caller-supplied predicate may request one more review/repair pair. Callers
 * own public-only verification, request construction, admission and budgets.
 */
export async function runDirectReviewWorkflow({ model, artifact, initialCostMicros = 0,
  invoke, verify, shouldReview = () => false, onStep = () => {}, maxRepairAttempts = 1, retainPassingOnRegression = false,
  deadlineMs = 900000, signal: callerSignal }) {
  if (!validModel(model) || artifact === undefined || !Number.isSafeInteger(initialCostMicros)
    || initialCostMicros < 0 || ![0, 1].includes(maxRepairAttempts) || typeof retainPassingOnRegression !== 'boolean'
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000
    || [invoke, verify, shouldReview, onStep].some(value => typeof value !== 'function')) {
    throw new Error('invalid_direct_review_workflow');
  }
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  const inputArtifact = structuredClone(artifact), steps = [], started = performance.now();
  let costMicros = initialCostMicros, followupRequested = false;
  async function check(value, stage, feedback) {
    if (retainPassingOnRegression && value !== null) assertUnsharedReviewData(value);
    if (value === null) return { runtimePassed: false, compilerPassed: false,
      feedback: structuredClone(feedback ?? 'No usable revision.') };
    const result = await bounded(signal, () => verify({ artifact: structuredClone(value), stage, model, signal }));
    if (!result || typeof result.runtimePassed !== 'boolean' || typeof result.compilerPassed !== 'boolean'
      || (result.advisoryPassed !== undefined && typeof result.advisoryPassed !== 'boolean')) {
      throw new Error('invalid_verification_receipt');
    }
    const snapshot = structuredClone(result);
    if (retainPassingOnRegression) assertUnsharedReviewData(snapshot);
    return snapshot;
  }
  let current = { artifact: structuredClone(inputArtifact), verification: null };
  current.verification = await check(current.artifact, 'initial');
  let lastPassing = retainPassingOnRegression && isPassed(current) ? { stage: 'initial', result: current } : null;
  async function pass(prefix) {
    let usable = current.artifact;
    for (let attempt = 0; attempt <= maxRepairAttempts; attempt++) {
      const stage = prefix + (attempt === 0 ? '-review' : '-repair'), before = performance.now();
      const generated = await bounded(signal, () => invoke({ stage, model, signal,
        artifact: structuredClone(usable), feedback: structuredClone(current.verification) }));
      if (!generated || !Object.hasOwn(generated, 'artifact') || generated.artifact === undefined
        || !Number.isSafeInteger(generated.costMicros) || generated.costMicros < 0
        || !Number.isSafeInteger(costMicros + generated.costMicros)) throw new Error('invalid_generation_receipt');
      const cost = generated.costMicros;
      costMicros += cost;
      const next = structuredClone(generated.artifact);
      current = { artifact: next, verification: await check(next, stage, generated.feedback) };
      const step = { stage, model, costMicros: cost, elapsedMs: performance.now() - before,
        runtimePassed: current.verification.runtimePassed, compilerPassed: current.verification.compilerPassed };
      steps.push(step);
      await bounded(signal, () => onStep({ ...step }));
      if (isPassed(current)) {
        if (retainPassingOnRegression) lastPassing = { stage, result: current };
        break;
      }
      if (next !== null) usable = next;
    }
  }
  const finish = () => {
    const retained = current.artifact !== null && !isPassed(current) ? lastPassing : null;
    const selected = retained?.result ?? current;
    return { ...selected, publicPassed: isPassed(selected), followupRequested,
      ...(retainPassingOnRegression ? { retainedFrom: retained?.stage ?? null } : {}),
      steps, costMicros, elapsedMs: performance.now() - started };
  };
  signal.throwIfAborted();
  if (current.artifact === null) return finish();
  await pass('direct');
  if (current.artifact !== null) {
    const decision = await bounded(signal, () => shouldReview({ artifact: structuredClone(current.artifact),
      inputArtifact: structuredClone(inputArtifact), verification: structuredClone(current.verification), signal }));
    if (typeof decision !== 'boolean') throw new Error('invalid_followup_decision');
    followupRequested = decision;
    if (decision) await pass('followup');
  }
  return finish();
}

/**
 * Execute a fixed, at-most-six-call repair workflow. Artifacts and verification
 * feedback must be structured-cloneable. invoke must reserve a conservative
 * budget before dispatch, report the actual cost, and honor signal. Errors stop
 * the workflow; they never authorize another provider call or a model fallback.
 */
export async function runVerifiedWorkflow({ models, invoke, verify, recoverArtifact, shouldRepairDraft, onStep = () => {}, strategy = 'fusion',
  fallbackMode = 'fresh', fallbackAttempts = 1, draftAttempts = 1, repairMissingDraft = true, maxAttempts,
  deadlineMs = 900000, signal: callerSignal }) {
  const requiredModels = strategy === 'cascade' ? ['draft', 'repair'] : ['draft', 'repair', 'compiler'];
  if (!['fusion', 'strong', 'cascade'].includes(strategy) || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000
    || !['fresh', 'repair'].includes(fallbackMode) || (fallbackMode === 'repair' && strategy !== 'cascade')
    || ![1, 2].includes(draftAttempts) || (draftAttempts !== 1 && strategy !== 'cascade')
    || (maxAttempts !== undefined && (strategy !== 'cascade' || !Number.isSafeInteger(maxAttempts)
      || maxAttempts < 1 || maxAttempts > draftAttempts + fallbackAttempts))
    || typeof repairMissingDraft !== 'boolean' || (!repairMissingDraft && strategy !== 'cascade')
    || ![1, 2].includes(fallbackAttempts) || (fallbackAttempts !== 1 && strategy !== 'cascade')
    || typeof invoke !== 'function' || typeof verify !== 'function' || typeof onStep !== 'function'
    || (recoverArtifact !== undefined && typeof recoverArtifact !== 'function')
    || (shouldRepairDraft !== undefined && (typeof shouldRepairDraft !== 'function' || strategy !== 'cascade'))
    || !models || requiredModels.some(k => !validModel(models[k]))
    || (models.compiler !== undefined && !validModel(models.compiler))
    || (models.runtimeRepair !== undefined && !validModel(models.runtimeRepair))
    || (models.admissionRepair !== undefined && !validModel(models.admissionRepair))) {
    throw new Error('invalid_verified_workflow');
  }
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  const started = performance.now(), steps = []; let totalCostMicros = 0;
  const callLimit = strategy === 'fusion' ? 6 : strategy === 'cascade' ? (maxAttempts ?? draftAttempts + fallbackAttempts) : 2;
  const validateVerification = value => {
    if (!value || typeof value.runtimePassed !== 'boolean' || typeof value.compilerPassed !== 'boolean'
      || (value.advisoryPassed !== undefined && typeof value.advisoryPassed !== 'boolean')) {
      throw new Error('invalid_verification_receipt');
    }
    return value;
  };
  async function attempt(stage, model, previous = null) {
    if (steps.length >= callLimit) throw new Error('verified_workflow_call_limit');
    const before = performance.now();
    const generated = await bounded(signal, () => invoke({ stage, model, signal,
      draft: previous ? structuredClone(previous.artifact) : null,
      feedback: previous ? structuredClone(previous.verification) : null }));
    if (!generated || !Object.hasOwn(generated, 'artifact') || generated.artifact === undefined
      || !Number.isSafeInteger(generated.costMicros) || generated.costMicros < 0
      || !Number.isSafeInteger(totalCostMicros + generated.costMicros)) {
      throw new Error('invalid_generation_receipt');
    }
    totalCostMicros += generated.costMicros;
    let artifact = structuredClone(generated.artifact);
    let verification = validateVerification(artifact === null
      ? { runtimePassed: false, compilerPassed: false, feedback: generated.feedback ?? 'No usable draft.' }
      : await bounded(signal, () => verify({ artifact: structuredClone(artifact), stage, model, signal })));
    let recovery;
    if (recoverArtifact !== undefined && artifact !== null && !isPassed({ verification })) {
      verification = structuredClone(verification);
      recovery = { status: 'declined', originalRuntimePassed: verification.runtimePassed,
        originalCompilerPassed: verification.compilerPassed };
      const recovered = await bounded(signal, () => recoverArtifact({ artifact: structuredClone(artifact),
        verification: structuredClone(verification), stage, model, signal }));
      if (recovered !== null) {
        if (!recovered || typeof recovered !== 'object' || Array.isArray(recovered)
          || Object.keys(recovered).length !== 1 || !Object.hasOwn(recovered, 'artifact')
          || recovered.artifact === null || recovered.artifact === undefined) {
          throw new Error('invalid_recovery_receipt');
        }
        const nextArtifact = structuredClone(recovered.artifact);
        const nextVerification = validateVerification(await bounded(signal, () => verify({
          artifact: structuredClone(nextArtifact), stage, model, signal })));
        recovery.status = acceptsDraft({ verification: nextVerification }) ? 'accepted' : 'rejected';
        if (recovery.status === 'accepted') {
          artifact = nextArtifact;
          verification = structuredClone(nextVerification);
        }
      }
    }
    const step = { stage, model, costMicros: generated.costMicros, runtimePassed: verification.runtimePassed,
      compilerPassed: verification.compilerPassed,
      ...(verification.advisoryPassed === undefined ? {} : { advisoryPassed: verification.advisoryPassed }),
      ...(recovery === undefined ? {} : { recovery }), elapsedMs: performance.now() - before };
    steps.push(step);
    await bounded(signal, () => onStep(structuredClone(step)));
    return { artifact, verification: structuredClone(verification) };
  }
  const finish = (result, passed = isPassed(result)) => ({ passed, artifact: result.artifact, verification: result.verification,
    steps, costMicros: totalCostMicros, elapsedMs: performance.now() - started });
  if (strategy === 'cascade') {
    let first = await attempt('draft', models.draft);
    if (acceptsDraft(first) || steps.length === callLimit) return finish(first, acceptsDraft(first));
    let repairDraft = draftAttempts === 2 && (repairMissingDraft || first.artifact !== null);
    if (repairDraft && shouldRepairDraft !== undefined) {
      repairDraft = await bounded(signal, () => shouldRepairDraft({ artifact: structuredClone(first.artifact),
        verification: structuredClone(first.verification), signal }));
      if (typeof repairDraft !== 'boolean') throw new Error('invalid_draft_repair_decision');
    }
    if (repairDraft) {
      first = await attempt('draft-repair', models.draft, first);
      if (acceptsDraft(first) || steps.length === callLimit) return finish(first, acceptsDraft(first));
    }
    const fallback = await attempt('strong-fallback', models.repair, fallbackMode === 'repair' ? first : null);
    return finish(isPassed(fallback) || fallbackAttempts === 1 || steps.length === callLimit ? fallback
      : await attempt('strong-fallback-repair', models.repair, fallback));
  }
  if (strategy === 'strong') {
    const first = await attempt('strong-initial', models.repair);
    return finish(isPassed(first) ? first : await attempt('strong-repair', models.repair, first));
  }
  const draft = await attempt('draft', models.draft);
  if (isPassed(draft)) return finish(draft);
  if (draft.artifact === null && models.admissionRepair !== undefined) {
    const repaired = await attempt('draft-admission', models.admissionRepair, draft);
    if (isPassed(repaired)) return finish(repaired);
  }
  if (compilerOnly(draft)) {
    const repaired = await attempt('draft-compiler', models.compiler, draft);
    if (isPassed(repaired)) return finish(repaired);
  }
  if (!draft.verification.runtimePassed && draft.verification.compilerPassed && models.runtimeRepair !== undefined) {
    const repaired = await attempt('draft-runtime', models.runtimeRepair, draft);
    if (isPassed(repaired)) return finish(repaired);
  }
  // Failed specialist repairs cannot replace the original draft as repair input.
  const semantic = await attempt('semantic-repair', models.repair, draft);
  if (isPassed(semantic)) return finish(semantic);
  if (compilerOnly(semantic)) {
    const repaired = await attempt('semantic-compiler', models.compiler, semantic);
    if (isPassed(repaired)) return finish(repaired);
  }
  const restart = await attempt('strong-restart', models.repair);
  return finish(isPassed(restart) ? restart : await attempt('strong-repair', models.repair, restart));
}

export function snapshotPublicChecks(result, requiredKeys) {
  if (result === null) return null;
  if (!result || typeof result !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(result))) {
    throw new Error('invalid_public_checks');
  }
  const entries = Reflect.ownKeys(result).map(id => [id, Object.getOwnPropertyDescriptor(result, id)?.value]);
  if (!entries.length || entries.some(([id, passed]) => typeof id !== 'string' || !id.trim() || typeof passed !== 'boolean')) {
    throw new Error('invalid_public_checks');
  }
  const checks = Object.fromEntries(entries);
  if (requiredKeys && (entries.length !== requiredKeys.length || requiredKeys.some(id => !Object.hasOwn(checks, id)))) {
    throw new Error('public_check_ids_changed');
  }
  return checks;
}

/** Try independent text artifacts until every public check passes or the writers are exhausted. */
export async function runPublicCheckCascade({ artifact, models, invoke, verify,
  reportCheckChanges = false, deadlineMs = 900000, signal: callerSignal }) {
  const writers = Array.isArray(models) ? [...models] : [];
  if (typeof artifact !== 'string' || writers.length < 1 || writers.length > 2 || !writers.every(validModel) ||
    typeof invoke !== 'function' || typeof verify !== 'function' || typeof reportCheckChanges !== 'boolean' ||
    !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000) {
    throw new Error('invalid_public_check_cascade');
  }
  const timeout = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
  const check = (source, ids) => bounded(signal, async () =>
    snapshotPublicChecks(await verify({ artifact: source, signal }), ids));
  let checks = await check(artifact);
  if (!checks) throw new Error('original_public_checks_unavailable');
  const ids = Object.keys(checks);
  const steps = [];
  let selected = artifact, selectedAttempt = 0, knownCost = 0, missingCost = false;
  for (const model of writers) {
    if (ids.every(id => checks[id])) break;
    const attempt = steps.length + 1;
    const receipt = await bounded(signal, () => invoke({ model, attempt, artifact, signal }));
    const candidate = receipt?.artifact, cost = receipt?.costMicros;
    if ((candidate !== null && typeof candidate !== 'string') ||
      (cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || !Number.isSafeInteger(knownCost + cost)))) {
      throw new Error('invalid_public_check_generation');
    }
    if (cost === null) missingCost = true;
    else knownCost += cost;
    const proposed = candidate === null ? null : await check(candidate, ids);
    const accepted = proposed !== null && ids.every(id => !checks[id] || proposed[id]) &&
      ids.some(id => !checks[id] && proposed[id]);
    const step = { model, accepted, costMicros: cost };
    if (reportCheckChanges) {
      step.checkChanges = proposed === null ? null : {
        gained: ids.filter(id => !checks[id] && proposed[id]),
        lost: ids.filter(id => checks[id] && !proposed[id]),
      };
    }
    if (accepted) {
      selected = candidate;
      selectedAttempt = attempt;
      checks = proposed;
    }
    steps.push(step);
  }
  return { artifact: selected, checks, selectedAttempt, steps, costMicros: missingCost ? null : knownCost };
}
