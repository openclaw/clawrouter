import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyAnchoredEdits } from './fusion-anchored-edits.mjs';

export async function mergeVerifiedEdits({ task, originals, candidates, verify, maxVerifications = 32 }) {
  assert.equal(typeof verify, 'function', 'missing_edit_verifier');
  assert.ok(Array.isArray(candidates) && candidates.length > 0 && candidates.length <= 8, 'invalid_edit_candidates');
  assert.ok(Number.isSafeInteger(maxVerifications) && maxVerifications >= candidates.length && maxVerifications <= 128,
    'invalid_verification_limit');
  const snapshot = structuredClone({ task, originals, candidates });
  const digests = Object.fromEntries(snapshot.originals.map(file =>
    [file.path, createHash('sha256').update(file.content).digest('hex')]));
  const apply = edits => applyAnchoredEdits(snapshot.task, snapshot.originals, digests, edits);
  const ids = new Set();
  const prepared = snapshot.candidates.map(candidate => {
    assert.ok(candidate && typeof candidate.id === 'string' && candidate.id.length > 0 && candidate.id.length <= 128
      && !ids.has(candidate.id), 'invalid_edit_candidate_id');
    ids.add(candidate.id);
    assert.ok(Number.isSafeInteger(candidate.costMicros) && candidate.costMicros >= 0, 'invalid_edit_candidate_cost');
    return { ...candidate, files: apply(candidate.edits) };
  });
  let checks = 0;
  const check = async files => {
    assert.ok(checks < maxVerifications, 'verification_limit_exhausted');
    checks++;
    const passed = await verify(structuredClone(files));
    assert.equal(typeof passed, 'boolean', 'invalid_edit_verdict');
    return passed;
  };
  const verifiedCandidates = [];
  for (const candidate of prepared) verifiedCandidates.push({ id: candidate.id, passed: await check(candidate.files) });
  const passing = prepared.filter(candidate => verifiedCandidates.find(row => row.id === candidate.id).passed)
    .sort((a, b) => a.costMicros - b.costMicros || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!passing.length) return { baseId: null, files: null, edits: [], contributors: [], decisions: [], checks,
    verifiedCandidates, budgetExhausted: false };
  const base = passing[0], contributors = [base.id], decisions = [];
  let edits = base.edits, files = base.files, budgetExhausted = false;
  donors: for (const donor of prepared) {
    if (donor.id === base.id) continue;
    for (const [editIndex, edit] of donor.edits.entries()) {
      const proposed = [...edits, edit], identity = { donorId: donor.id, editIndex };
      if (proposed.length > 8) { decisions.push({ ...identity, status: 'edit-limit' }); continue; }
      let next;
      try { next = apply(proposed); }
      catch (error) {
        const status = error instanceof assert.AssertionError && error.message === 'overlapping_anchored_edits' ? 'overlap'
          : error instanceof assert.AssertionError && error.message === 'edit_payload_too_large' ? 'payload-limit'
          : error.message === 'invalid_edit_path_or_size' ? 'file-limit' : null;
        if (!status) throw error;
        decisions.push({ ...identity, status }); continue;
      }
      if (checks === maxVerifications) { budgetExhausted = true; break donors; }
      if (await check(next)) {
        edits = proposed; files = next;
        if (!contributors.includes(donor.id)) contributors.push(donor.id);
        decisions.push({ ...identity, status: 'accepted' });
      } else decisions.push({ ...identity, status: 'rejected' });
    }
  }
  return { baseId: base.id, files, edits, contributors, decisions, checks, verifiedCandidates, budgetExhausted };
}
