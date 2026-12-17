import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const freeze = (value) => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
const testGroups = ['fixed_tests', 'p2p_tests', 'f2p_tests', 's2p_tests', 'n2p_tests'];

function partition(row, binding, taskHints) {
  assert.ok(isRecord(row), 'invalid_multi_swe_row');
  assert.ok(typeof row.org === 'string' && /^[A-Za-z0-9_.-]+$/.test(row.org)
    && typeof row.repo === 'string' && /^[A-Za-z0-9_.-]+$/.test(row.repo)
    && Number.isSafeInteger(row.number) && row.number > 0, 'invalid_multi_swe_identity');
  const instanceId = `${row.org}__${row.repo}-${row.number}`;
  assert.ok(row.instance_id === instanceId, 'invalid_multi_swe_identity');
  assert.ok(isRecord(row.base) && typeof row.base.sha === 'string'
    && /^[a-f0-9]{40}$/.test(row.base.sha), 'invalid_multi_swe_base');
  assert.ok(Array.isArray(row.resolved_issues) && row.resolved_issues.length > 0, 'missing_multi_swe_issues');
  const issues = row.resolved_issues.map(issue => {
    assert.ok(isRecord(issue) && Number.isSafeInteger(issue.number) && issue.number > 0
      && typeof issue.title === 'string' && typeof issue.body === 'string'
      && (issue.title.trim() || issue.body.trim()), 'invalid_multi_swe_issue');
    return {number: issue.number, title: issue.title, body: issue.body};
  });
  assert.ok(new Set(issues.map(issue => issue.number)).size === issues.length, 'duplicate_multi_swe_issue');
  assert.ok(typeof row.fix_patch === 'string' && typeof row.test_patch === 'string', 'invalid_multi_swe_patches');
  const tests = Object.fromEntries(testGroups.map(group => {
    assert.ok(isRecord(row[group]) && Object.keys(row[group]).every(name => name.length > 0), 'invalid_multi_swe_tests');
    return [group, Object.keys(row[group]).sort()];
  }));

  if (taskHints === 'include') {
    assert.ok(row.hints === undefined || typeof row.hints === 'string', 'invalid_multi_swe_task_hints');
  }
  // Never spread a dataset row into model input. Only the explicit option
  // admits authored task hints; patches, test names and results stay sealed.
  return freeze({
    binding: {...binding, instanceId, ...(taskHints === 'include' ? {taskHints} : {})},
    modelInput: {instanceId, repository: `${row.org}/${row.repo}`, baseCommit: row.base.sha, issues,
      ...(taskHints === 'include' && row.hints?.trim() ? {hints: row.hints} : {})},
    evaluation: {referencePatch: row.fix_patch, testPatch: row.test_patch, tests},
  });
}

/** Load one already-downloaded artifact. The trusted expected hash is mandatory. */
export function decodeMultiSweDataset(bytes, {revision, sha256, taskHints = 'exclude'}) {
  assert.ok(['exclude', 'include'].includes(taskHints), 'invalid_multi_swe_task_hints_policy');
  assert.ok(Buffer.isBuffer(bytes), 'invalid_multi_swe_bytes');
  assert.ok(typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision), 'invalid_multi_swe_revision');
  assert.ok(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256), 'invalid_multi_swe_hash');
  assert.equal(digest(bytes), sha256, 'multi_swe_artifact_mismatch');
  const lines = new TextDecoder('utf-8', {fatal: true}).decode(bytes).split('\n');
  if (lines.at(-1) === '') lines.pop();
  assert.ok(lines.length > 0 && lines.every(line => line.trim()), 'invalid_multi_swe_jsonl');
  const entries = lines.map(line => {
    let row;
    try { row = JSON.parse(line); } catch { throw new Error('invalid_multi_swe_json'); }
    return partition(row, {revision, artifactSha256: sha256, rowSha256: digest(line)}, taskHints);
  });
  assert.equal(new Set(entries.map(entry => entry.binding.instanceId)).size, entries.length, 'duplicate_multi_swe_instance');
  return freeze(entries);
}

/** Freeze selection before environment qualification or model inference. No replacement pool. */
export function selectMultiSweCohort(entries, {seed, quotas}) {
  assert.ok(Array.isArray(entries) && entries.length > 0, 'invalid_multi_swe_entries');
  assert.ok(typeof seed === 'string' && seed.length > 0 && seed.length <= 256, 'invalid_multi_swe_seed');
  assert.ok(isRecord(quotas) && Object.keys(quotas).length > 0, 'invalid_multi_swe_quotas');
  const ids = new Set();
  const revisions = new Set();
  const hintPolicies = new Set();
  for (const entry of entries) {
    assert.ok(isRecord(entry) && isRecord(entry.modelInput) && isRecord(entry.binding)
      && entry.modelInput.instanceId === entry.binding.instanceId
      && typeof entry.modelInput.repository === 'string'
      && /^[a-f0-9]{40}$/.test(entry.binding.revision)
      && /^[a-f0-9]{64}$/.test(entry.binding.artifactSha256)
      && /^[a-f0-9]{64}$/.test(entry.binding.rowSha256)
      && [undefined, 'include'].includes(entry.binding.taskHints), 'invalid_multi_swe_entry');
    assert.ok(!ids.has(entry.binding.instanceId), 'duplicate_multi_swe_instance');
    ids.add(entry.binding.instanceId);
    revisions.add(entry.binding.revision);
    hintPolicies.add(entry.binding.taskHints ?? 'exclude');
  }
  assert.equal(revisions.size, 1, 'mixed_multi_swe_revisions');
  assert.equal(hintPolicies.size, 1, 'mixed_multi_swe_task_hints');
  const selected = [];
  for (const repository of Object.keys(quotas).sort()) {
    const count = quotas[repository];
    assert.ok(Number.isSafeInteger(count) && count > 0, 'invalid_multi_swe_quota');
    const candidates = entries.filter(entry => entry.modelInput.repository === repository).map(entry => ({
      entry, rank: digest(JSON.stringify([seed, repository, entry.binding.instanceId])),
    })).sort((a, b) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1
      : a.entry.binding.instanceId < b.entry.binding.instanceId ? -1 : 1);
    assert.ok(candidates.length >= count, 'insufficient_multi_swe_candidates');
    selected.push(...candidates.slice(0, count).map(({entry}) => ({
      repository, instanceId: entry.binding.instanceId, revision: entry.binding.revision,
      artifactSha256: entry.binding.artifactSha256, rowSha256: entry.binding.rowSha256,
      ...(entry.binding.taskHints === 'include' ? {taskHints: 'include'} : {}),
    })));
  }
  const manifest = {schema: 'fusion-multi-swe-cohort.v1', seed, quotas: Object.fromEntries(Object.keys(quotas).sort().map(key => [key, quotas[key]])), selected};
  return freeze({...manifest, sha256: digest(JSON.stringify(manifest))});
}
