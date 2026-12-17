import assert from 'node:assert/strict';
import { applyAnchoredEdits } from './fusion-anchored-edits.mjs';
import { hash, validateEdits } from './fusion-workloads.mjs';

const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const identity = edit => JSON.stringify([edit.path, edit.startLine, edit.search, edit.replace]);

export function mergeSupportedEdits({ task, originals, expectedDigests, candidates }) {
  const snapshot = structuredClone({ task, originals, expectedDigests, candidates });
  assert.ok(Array.isArray(snapshot.task?.editPaths) && snapshot.task.editPaths.length >= 1
    && snapshot.task.editPaths.length <= 8, 'invalid_edit_paths');
  validateEdits(snapshot.task, snapshot.originals);
  assert.deepEqual(snapshot.originals.map(file => file.path).sort(), [...snapshot.task.editPaths].sort(),
    'source_file_inventory');
  assert.ok(snapshot.expectedDigests && typeof snapshot.expectedDigests === 'object'
    && !Array.isArray(snapshot.expectedDigests), 'invalid_source_digests');
  assert.deepEqual(Object.keys(snapshot.expectedDigests).sort(), snapshot.originals.map(file => file.path).sort(),
    'source_digest_inventory');
  for (const file of snapshot.originals) assert.equal(hash(file.content), snapshot.expectedDigests[file.path],
    'source_digest_mismatch');
  assert.ok(Array.isArray(snapshot.candidates) && snapshot.candidates.length >= 1
    && snapshot.candidates.length <= 8, 'invalid_edit_candidates');
  const ids = new Set();
  for (const candidate of snapshot.candidates) {
    assert.ok(candidate && typeof candidate.id === 'string' && candidate.id.length > 0
      && candidate.id.length <= 128 && !ids.has(candidate.id), 'invalid_edit_candidate_id');
    ids.add(candidate.id);
    assert.ok(typeof candidate.sourceId === 'string' && candidate.sourceId.length > 0
      && candidate.sourceId.length <= 128, 'invalid_edit_source_id');
    assert.ok(Array.isArray(candidate.edits) && candidate.edits.length <= 8, 'invalid_anchored_edits');
    if (candidate.edits.length) applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests,
      candidate.edits);
  }
  const atoms = new Map();
  for (const candidate of snapshot.candidates) for (const edit of candidate.edits) {
    if (edit.search === edit.replace) continue;
    const key = identity(edit), atom = atoms.get(key) ?? { edit, sourceIds: new Set(), candidateIds: new Set() };
    atom.sourceIds.add(candidate.sourceId);
    atom.candidateIds.add(candidate.id);
    atoms.set(key, atom);
  }
  const supported = [...atoms.values()].filter(atom => atom.sourceIds.size >= 2)
    .sort((a, b) => compare(a.edit.path, b.edit.path) || a.edit.startLine - b.edit.startLine
      || compare(identity(a.edit), identity(b.edit)));
  const evidence = supported.map(atom => ({ edit: atom.edit, sourceIds: [...atom.sourceIds].sort(compare),
    candidateIds: [...atom.candidateIds].sort(compare) }));
  const abstain = reason => ({ files: null, edits: [], evidence, reason });
  if (!supported.length) return abstain('no-supported-edits');
  if (supported.length > 8) return abstain('edit-limit');
  const edits = supported.map(atom => atom.edit);
  if (Buffer.byteLength(JSON.stringify(edits)) > 48000) return abstain('payload-limit');
  try {
    const files = applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests, edits);
    return { files, edits, evidence, reason: null };
  } catch (error) {
    if (error instanceof assert.AssertionError && error.message === 'overlapping_anchored_edits') {
      return abstain('supported-edits-conflict');
    }
    if (error.message === 'invalid_edit_path_or_size') return abstain('file-limit');
    throw error;
  }
}
