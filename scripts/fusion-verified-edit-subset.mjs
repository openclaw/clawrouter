import assert from 'node:assert/strict';
import {applyAnchoredEdits} from './fusion-anchored-edits.mjs';

function* combinations(length, count, start = 0, prefix = []) {
  if (prefix.length === count) {yield prefix; return;}
  for (let i = start; i <= length - count + prefix.length; i++) {
    yield* combinations(length, count, i + 1, [...prefix, i]);
  }
}

export async function selectVerifiedEditSubset({task, originals, expectedDigests, edits, verify,
  maxVerifications = 32, maxRemovedEdits = 1}) {
  assert.equal(typeof verify, 'function');
  assert.ok(Number.isSafeInteger(maxVerifications) && maxVerifications >= 1 && maxVerifications <= 128);
  assert.ok(Number.isSafeInteger(maxRemovedEdits) && maxRemovedEdits >= 0 && maxRemovedEdits <= 7);
  const snapshot = structuredClone({task, originals, expectedDigests, edits});
  const apply = indices => applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests,
    indices.map(i => snapshot.edits[i]));
  const all = snapshot.edits.map((_, i) => i), originalCandidate = apply(all), attempts = [];
  const check = async (indices, files) => {
    const passed = await verify(structuredClone(files));
    assert.equal(typeof passed, 'boolean', 'invalid_subset_verdict');
    attempts.push({retainedIndices: [...indices], passed});
    return passed;
  };
  if (await check(all, originalCandidate)) return {files: originalCandidate, retainedIndices: all, attempts, budgetExhausted: false};
  const minimum = Math.max(1, all.length - maxRemovedEdits);
  for (let count = all.length - 1; count >= minimum; count--) {
    for (const indices of combinations(all.length, count)) {
      if (attempts.length === maxVerifications) return {files: null, retainedIndices: null, attempts, budgetExhausted: true};
      const files = apply(indices);
      if (await check(indices, files)) return {files, retainedIndices: indices, attempts, budgetExhausted: false};
    }
  }
  return {files: null, retainedIndices: null, attempts, budgetExhausted: false};
}
