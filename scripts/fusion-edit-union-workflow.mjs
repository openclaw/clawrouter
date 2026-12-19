import assert from 'node:assert/strict';
import { anchoredSources, applyAnchoredEdits } from './fusion-anchored-edits.mjs';
import { mergeVerifiedEdits, validateEditUnionRecovery } from './fusion-verified-edit-union.mjs';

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

export async function runEditUnionWorkflow({ task, originals, expectedDigests, models, budgetMicros,
  invoke, verify, onStep = () => {}, maxVerifications = 32, deadlineMs = 900000, signal: callerSignal,
  tryUnionWithoutBase = false, tryFilePairsWithoutBase = false, tryCandidatePairsWithoutBase = false, candidatePairOrder = 'input' }) {
  assert.equal(typeof invoke, 'function', 'missing_candidate_invoker');
  assert.equal(typeof verify, 'function', 'missing_edit_verifier');
  assert.equal(typeof onStep, 'function', 'invalid_workflow_observer');
  validateEditUnionRecovery({ tryUnionWithoutBase, tryFilePairsWithoutBase, tryCandidatePairsWithoutBase, candidatePairOrder }, task, originals);
  assert.ok(Number.isSafeInteger(deadlineMs) && deadlineMs >= 1 && deadlineMs <= 1800000, 'invalid_workflow_deadline');
  assert.ok(Number.isSafeInteger(budgetMicros) && budgetMicros >= 0, 'invalid_workflow_budget');
  assert.ok(Array.isArray(models) && models.length >= 1 && models.length <= 8, 'invalid_candidate_models');
  assert.ok(Number.isSafeInteger(maxVerifications) && maxVerifications >= models.length && maxVerifications <= 128,
    'invalid_verification_limit');
  const snapshot = structuredClone({ task, originals, expectedDigests, models });
  const ids = new Set();
  let maximumCostMicros = 0;
  for (const candidate of snapshot.models) {
    assert.ok(candidate && typeof candidate.id === 'string' && candidate.id.length > 0 && candidate.id.length <= 128
      && !ids.has(candidate.id), 'invalid_candidate_id');
    ids.add(candidate.id);
    assert.ok(typeof candidate.model === 'string' && candidate.model.trim() && candidate.model.length <= 256,
      'invalid_candidate_model');
    assert.ok(Number.isSafeInteger(candidate.maxCostMicros) && candidate.maxCostMicros >= 0, 'invalid_candidate_cost_bound');
    maximumCostMicros += candidate.maxCostMicros;
    assert.ok(Number.isSafeInteger(maximumCostMicros) && maximumCostMicros <= budgetMicros, 'candidate_pool_over_budget');
  }
  const sources = anchoredSources(snapshot.task, snapshot.originals);
  assert.ok(snapshot.expectedDigests && typeof snapshot.expectedDigests === 'object' && !Array.isArray(snapshot.expectedDigests),
    'invalid_source_digests');
  assert.deepEqual(Object.keys(snapshot.expectedDigests).sort(), sources.map(source => source.path).sort(), 'source_digest_inventory');
  for (const source of sources) assert.equal(source.sha256, snapshot.expectedDigests[source.path], 'source_digest_mismatch');
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  const candidates = [], calls = [];
  let costMicros = 0;
  for (const candidate of snapshot.models) {
    const generated = await bounded(signal, () => invoke({ id: candidate.id, model: candidate.model,
      maxCostMicros: candidate.maxCostMicros, task: structuredClone(snapshot.task), sources: structuredClone(sources), signal }));
    assert.ok(generated && Number.isSafeInteger(generated.costMicros) && generated.costMicros >= 0
      && generated.costMicros <= candidate.maxCostMicros, 'invalid_generation_cost');
    costMicros += generated.costMicros;
    assert.ok(Number.isSafeInteger(costMicros) && costMicros <= budgetMicros, 'candidate_pool_over_budget');
    const edits = structuredClone(generated.edits);
    if (edits !== null) {
      applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests, edits);
      candidates.push({ id: candidate.id, costMicros: generated.costMicros, edits });
    }
    const call = { id: candidate.id, model: candidate.model, costMicros: generated.costMicros, usable: edits !== null };
    calls.push(call);
    await bounded(signal, () => onStep({ ...call }));
  }
  signal.throwIfAborted();
  const result = candidates.length ? await mergeVerifiedEdits({ task: snapshot.task, originals: snapshot.originals,
    expectedDigests: snapshot.expectedDigests, candidates, maxVerifications, tryUnionWithoutBase, tryFilePairsWithoutBase, tryCandidatePairsWithoutBase, candidatePairOrder,
    verify: files => bounded(signal, () => verify({ files, signal })) })
    : { baseId: null, files: null, edits: [], contributors: [], decisions: [], checks: 0,
      verifiedCandidates: [], budgetExhausted: false };
  signal.throwIfAborted();
  return { ...result, calls, costMicros, maximumCostMicros };
}
