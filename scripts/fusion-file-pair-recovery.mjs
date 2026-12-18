import assert from 'node:assert/strict';
import { hash } from './fusion-workloads.mjs';

export function validateFilePairRecovery(enabled, tryUnionWithoutBase, task, originals) {
  assert.equal(typeof enabled, 'boolean', 'invalid_file_pair_option');
  if (enabled) {
    assert.ok(!tryUnionWithoutBase, 'conflicting_edit_recovery_options');
    assert.ok(Array.isArray(task?.editPaths) && task.editPaths.length === 2
      && new Set(task.editPaths).size === 2, 'file_pair_requires_two_paths');
    assert.ok(Array.isArray(originals) && originals.length === 2
      && task.editPaths.every(path => originals.some(file => file?.path === path)), 'source_file_inventory');
  }
}

// Each proposal selects the complete group of a donor's edits for a path.
// The original is a zero-cost choice. Each contributing generation is counted once.
export function filePairProposals(paths, originals, candidates) {
  const choices = paths.map(path => {
    const original = originals.find(file => file.path === path);
    const options = [{ donor: null, digest: hash(original.content), edits: [] }];
    for (const donor of candidates) {
      const file = donor.files.find(file => file.path === path);
      if (file.content !== original.content) {
        options.push({ donor, digest: hash(file.content), edits: donor.edits.filter(edit => edit.path === path) });
      }
    }
    return options;
  });
  const proposals = [];
  for (const left of choices[0]) {
    for (const right of choices[1]) {
      const donors = [...new Set([left.donor, right.donor].filter(Boolean))];
      if (!donors.length) continue;
      proposals.push({
        key: left.digest + right.digest,
        edits: [...left.edits, ...right.edits],
        contributors: donors.map(donor => donor.id),
        cost: donors.reduce((sum, donor) => sum + BigInt(donor.costMicros), 0n),
      });
    }
  }
  // Ties retain the original path and candidate order.
  return proposals.sort((a, b) => a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0);
}
