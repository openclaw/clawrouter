import assert from 'node:assert/strict';

// Call only after validating execution success and identical fixture provenance.
// This checks recorded behavior, not whether the records describe a real run.
export function compareBaselineSnapshots({ expectedIds, baseline, candidate }) {
  assert.ok(Array.isArray(expectedIds) && expectedIds.length > 0 && expectedIds.length <= 10000,
    'invalid_baseline_case_inventory');
  const ids = new Set();
  for (const id of expectedIds) {
    assert.ok(typeof id === 'string' && id.trim().length > 0 && id.length <= 256 && !ids.has(id),
      'invalid_baseline_case_id');
    ids.add(id);
  }
  const records = rows => {
    assert.ok(Array.isArray(rows) && rows.length === ids.size, 'incomplete_baseline_snapshots');
    const values = new Map();
    for (const row of rows) {
      assert.ok(row && ids.has(row.id) && !values.has(row.id), 'unexpected_or_duplicate_baseline_case');
      assert.ok(typeof row.sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.sha256), 'invalid_baseline_snapshot_hash');
      values.set(row.id, row.sha256);
    }
    return values;
  };
  const original = records(baseline), proposed = records(candidate);
  const differences = expectedIds.filter(id => original.get(id) !== proposed.get(id))
    .map(id => ({ id, baselineSha256: original.get(id), candidateSha256: proposed.get(id) }));
  return { passed: differences.length === 0, cases: ids.size, differences };
}
