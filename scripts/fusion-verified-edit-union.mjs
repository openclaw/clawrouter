import assert from 'node:assert/strict';
import { applyAnchoredEdits } from './fusion-anchored-edits.mjs';
import { filePairProposals, validateFilePairRecovery } from './fusion-file-pair-recovery.mjs';
import { hash, validateEdits } from './fusion-workloads.mjs';

// Compose one worker per file before checking the complete task.
export async function composeScopedEdits({ task, originals, expectedDigests, workers, verify,
  relocateUniqueSearch = false }) {
  assert.equal(typeof verify, 'function', 'missing_edit_verifier');
  assert.equal(typeof relocateUniqueSearch, 'boolean', 'invalid_anchor_relocation_option');
  const snapshot = structuredClone({ task, originals, expectedDigests, workers });
  assert.ok(Array.isArray(snapshot.task?.editPaths) && snapshot.task.editPaths.length > 0
    && snapshot.task.editPaths.length <= 8, 'invalid_worker_roster');
  validateEdits(snapshot.task, snapshot.originals);
  assert.deepEqual(snapshot.originals.map(file => file.path).sort(), [...snapshot.task.editPaths].sort(),
    'source_file_inventory');
  assert.ok(snapshot.expectedDigests && typeof snapshot.expectedDigests === 'object'
    && !Array.isArray(snapshot.expectedDigests), 'invalid_source_digests');
  assert.deepEqual(Object.keys(snapshot.expectedDigests).sort(), snapshot.originals.map(file => file.path).sort(),
    'source_digest_inventory');
  for (const file of snapshot.originals) assert.equal(hash(file.content), snapshot.expectedDigests[file.path],
    'source_digest_mismatch');
  assert.ok(Array.isArray(snapshot.workers) && snapshot.workers.length === snapshot.task.editPaths.length,
    'invalid_worker_roster');
  const ids = new Set(), byPath = new Map();
  for (const worker of snapshot.workers) {
    assert.ok(worker && typeof worker.id === 'string' && worker.id.length > 0 && worker.id.length <= 128
      && !ids.has(worker.id), 'invalid_edit_candidate_id');
    ids.add(worker.id);
    assert.ok(snapshot.task.editPaths.includes(worker.path) && !byPath.has(worker.path), 'invalid_worker_roster');
    assert.ok(worker.edits === null || Array.isArray(worker.edits), 'invalid_worker_edits');
    if (worker.edits) assert.ok(worker.edits.every(edit => edit?.path === worker.path), 'worker_scope_escape');
    byPath.set(worker.path, worker);
  }
  const rejected = (reason, checks = 0) => ({ passed: false, files: null, edits: [], contributors: [], checks, reason });
  if (snapshot.workers.some(worker => worker.edits === null)) return rejected('incomplete-workers');
  const edits = snapshot.task.editPaths.flatMap(path => byPath.get(path).edits);
  if (edits.length > 8) return rejected('edit-limit');
  const files = edits.length
    ? applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests, edits, { relocateUniqueSearch })
    : snapshot.originals;
  const passed = await verify(structuredClone(files));
  assert.equal(typeof passed, 'boolean', 'invalid_edit_verdict');
  if (!passed) return rejected('verification-failed', 1);
  const changed = new Set(files.filter(file => file.content !== snapshot.originals.find(original =>
    original.path === file.path).content).map(file => file.path));
  return { passed: true, files, edits, contributors: snapshot.task.editPaths.filter(path => changed.has(path))
    .map(path => byPath.get(path).id), checks: 1, reason: null };
}

function editRejectionStatus(error) {
  return error instanceof assert.AssertionError && error.message === 'overlapping_anchored_edits' ? 'overlap'
    : error instanceof assert.AssertionError && error.message === 'edit_payload_too_large' ? 'payload-limit'
    : error.message === 'invalid_edit_path_or_size' ? 'file-limit' : null;
}

export function validateEditUnionRecovery({ tryUnionWithoutBase, tryFilePairsWithoutBase, tryCandidatePairsWithoutBase,
  candidatePairOrder = 'input' }, task, originals) {
  assert.equal(typeof tryUnionWithoutBase, 'boolean', 'invalid_union_without_base_option');
  assert.equal(typeof tryCandidatePairsWithoutBase, 'boolean', 'invalid_candidate_pair_option');
  assert.ok(candidatePairOrder === 'input' || (candidatePairOrder === 'public-coverage' && tryCandidatePairsWithoutBase),
    'invalid_candidate_pair_order');
  validateFilePairRecovery(tryFilePairsWithoutBase, tryUnionWithoutBase, task, originals);
  assert.ok(!tryCandidatePairsWithoutBase || (!tryUnionWithoutBase && !tryFilePairsWithoutBase),
    'conflicting_edit_recovery_options');
}

function combineCandidates(group, apply) {
  const edits = [], contributors = [], seen = new Set();
  for (const candidate of group) {
    for (const edit of candidate.edits) {
      const identity = JSON.stringify([edit.path, edit.startLine, edit.search, edit.replace]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      edits.push(edit);
      if (!contributors.includes(candidate.id)) contributors.push(candidate.id);
    }
  }
  if (contributors.length < 2) return { status: 'insufficient-contributors', contributors };
  if (edits.length > 8) return { status: 'edit-limit', contributors };
  try { return { status: 'ready', contributors, edits, files: apply(edits) }; }
  catch (error) {
    const status = editRejectionStatus(error);
    if (!status) throw error;
    return { status, contributors };
  }
}

function isCheckRecord(value) {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  // A verifier in another realm has its own built-in Object constructor.
  const ctor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return Object.getPrototypeOf(prototype) === null && typeof ctor === 'function'
    && Function.prototype.toString.call(ctor) === Function.prototype.toString.call(Object);
}

function candidatePairs(candidates, passedChecks) {
  const proposals = [];
  for (let left = 0; left < candidates.length; left++) {
    for (let right = left + 1; right < candidates.length; right++) {
      const pair = [candidates[left], candidates[right]];
      let coverage = 0;
      if (passedChecks.size) {
        const first = passedChecks.get(pair[0].id), second = passedChecks.get(pair[1].id);
        coverage = first.size;
        for (const name of second) if (!first.has(name)) coverage++;
      }
      proposals.push({ pair, coverage });
    }
  }
  // The stable sort preserves the original enumeration order for ties.
  if (passedChecks.size) proposals.sort((a, b) => b.coverage - a.coverage);
  return proposals.map(proposal => proposal.pair);
}

export async function mergeVerifiedEdits({ task, originals, expectedDigests, candidates, verify, maxVerifications = 32,
  tryUnionWithoutBase = false, tryFilePairsWithoutBase = false, tryCandidatePairsWithoutBase = false, candidatePairOrder = 'input' }) {
  assert.equal(typeof verify, 'function', 'missing_edit_verifier');
  validateEditUnionRecovery({ tryUnionWithoutBase, tryFilePairsWithoutBase, tryCandidatePairsWithoutBase, candidatePairOrder }, task, originals);
  assert.ok(Array.isArray(candidates) && candidates.length > 0 && candidates.length <= 8, 'invalid_edit_candidates');
  assert.ok(Number.isSafeInteger(maxVerifications) && maxVerifications >= candidates.length && maxVerifications <= 128,
    'invalid_verification_limit');
  const snapshot = structuredClone({ task, originals, expectedDigests, candidates });
  const apply = edits => applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests, edits);
  const ids = new Set();
  const prepared = snapshot.candidates.map(candidate => {
    assert.ok(candidate && typeof candidate.id === 'string' && candidate.id.length > 0 && candidate.id.length <= 128
      && !ids.has(candidate.id), 'invalid_edit_candidate_id');
    ids.add(candidate.id);
    assert.ok(Number.isSafeInteger(candidate.costMicros) && candidate.costMicros >= 0, 'invalid_edit_candidate_cost');
    const files = apply(candidate.edits);
    // Validate every submitted anchor before discarding byte-identical replacements.
    return { ...candidate, files, submittedEdits: candidate.edits,
      edits: candidate.edits.filter(edit => edit.search !== edit.replace) };
  });
  let checks = 0, checkNames;
  const passedChecks = new Map();
  const check = async (files, candidateId) => {
    assert.ok(checks < maxVerifications, 'verification_limit_exhausted');
    checks++;
    const verdict = await verify(structuredClone(files));
    if (candidatePairOrder === 'input') {
      assert.equal(typeof verdict, 'boolean', 'invalid_edit_verdict');
      return verdict;
    }
    assert.ok(isCheckRecord(verdict), 'invalid_public_check_verdict');
    const names = Object.keys(verdict).sort();
    assert.ok(names.length && names.length === Reflect.ownKeys(verdict).length, 'invalid_public_check_verdict');
    if (checkNames) assert.deepEqual(names, checkNames, 'public_check_inventory_mismatch');
    else checkNames = names;
    const passing = new Set();
    for (const name of names) {
      const passed = verdict[name];
      assert.ok(name.length && typeof passed === 'boolean', 'invalid_public_check_verdict');
      if (passed) passing.add(name);
    }
    if (candidateId !== undefined) passedChecks.set(candidateId, passing);
    return passing.size === names.length;
  };
  const verifiedCandidates = [];
  for (const candidate of prepared) verifiedCandidates.push({ id: candidate.id, passed: await check(candidate.files, candidate.id) });
  const passing = prepared.filter(candidate => verifiedCandidates.find(row => row.id === candidate.id).passed)
    .sort((a, b) => a.costMicros - b.costMicros || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!passing.length) {
    const empty = () => ({ baseId: null, files: null, edits: [], contributors: [], decisions: [], checks,
      verifiedCandidates, budgetExhausted: false });
    if (tryFilePairsWithoutBase) {
      const paths = snapshot.task.editPaths;
      const seen = new Set(prepared.map(candidate =>
        paths.map(path => hash(candidate.files.find(file => file.path === path).content)).join('')));
      for (const pair of filePairProposals(paths, snapshot.originals, prepared)) {
        if (seen.has(pair.key) || pair.edits.length > 8) continue;
        let files;
        try { files = apply(pair.edits); }
        catch (error) {
          if (!editRejectionStatus(error)) throw error;
          continue;
        }
        if (checks === maxVerifications) {
          return { ...empty(), budgetExhausted: true, filePairAttempt: { status: 'budget-exhausted' } };
        }
        seen.add(pair.key);
        if (await check(files)) return { ...empty(), files, edits: pair.edits,
          contributors: pair.contributors, filePairAttempt: { status: 'accepted' } };
      }
      return { ...empty(), filePairAttempt: { status: 'no-passing-pair' } };
    }
    if (tryCandidatePairsWithoutBase) {
      const fileKey = files => files.map(file => hash(file.content)).join('');
      const seen = new Set(prepared.map(candidate => fileKey(candidate.files)));
      for (const pair of candidatePairs(prepared, passedChecks)) {
        const proposal = combineCandidates(pair, apply);
        if (proposal.status !== 'ready') continue;
        const key = fileKey(proposal.files);
        if (seen.has(key)) continue;
        if (checks === maxVerifications) {
          return { ...empty(), budgetExhausted: true, candidatePairAttempt: { status: 'budget-exhausted' } };
        }
        seen.add(key);
        if (await check(proposal.files)) return { ...empty(), files: proposal.files, edits: proposal.edits,
          contributors: proposal.contributors, candidatePairAttempt: { status: 'accepted' } };
      }
      return { ...empty(), candidatePairAttempt: { status: 'no-passing-pair' } };
    }
    if (!tryUnionWithoutBase) return empty();
    const { status, contributors, edits, files } = combineCandidates(prepared, apply);
    const rejected = reason => ({ ...empty(), unionAttempt: { status: reason, contributors } });
    if (status !== 'ready') return rejected(status);
    if (checks === maxVerifications) return { ...rejected('budget-exhausted'), budgetExhausted: true };
    if (!await check(files)) return rejected('verification-failed');
    return { ...empty(), files, edits, contributors, unionAttempt: { status: 'accepted', contributors } };
  }
  const base = passing[0], contributors = base.edits.length ? [base.id] : [], decisions = [];
  let edits = base.edits, files = base.files, budgetExhausted = false;
  donors: for (const donor of prepared) {
    if (donor.id === base.id) continue;
    for (const [editIndex, edit] of donor.submittedEdits.entries()) {
      const identity = { donorId: donor.id, editIndex };
      if (edit.search === edit.replace) { decisions.push({ ...identity, status: 'unchanged' }); continue; }
      const proposed = [...edits, edit];
      if (proposed.length > 8) { decisions.push({ ...identity, status: 'edit-limit' }); continue; }
      let next;
      try { next = apply(proposed); }
      catch (error) {
        const status = editRejectionStatus(error);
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
