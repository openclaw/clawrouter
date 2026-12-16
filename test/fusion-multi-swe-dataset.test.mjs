import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {decodeMultiSweDataset, selectMultiSweCohort} from '../scripts/fusion-multi-swe-dataset.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const revision = 'a'.repeat(40);
const fixture = (number = 1, org = 'example', repo = 'widget') => ({
  org, repo, number, instance_id: `${org}__${repo}-${number}`,
  base: {sha: 'b'.repeat(40), ref: 'DO_NOT_SHOW_BASE_REF'},
  title: 'DO_NOT_SHOW_PR_TITLE', body: 'DO_NOT_SHOW_PR_BODY',
  resolved_issues: [{number, title: 'preserve empty values', body: 'empty values disappear', hints: 'DO_NOT_SHOW_ISSUE_EXTRA'}],
  fix_patch: 'DO_NOT_SHOW_FIX', test_patch: 'DO_NOT_SHOW_TEST_PATCH', hints: 'DO_NOT_SHOW_HINTS',
  fixed_tests: {DO_NOT_SHOW_TEST: {}}, p2p_tests: {DO_NOT_SHOW_P2P: {}}, f2p_tests: {}, s2p_tests: {}, n2p_tests: {},
  run_result: {output: 'DO_NOT_SHOW_RESULT'}, future_solution_field: 'DO_NOT_SHOW_FUTURE',
});
function load(rows, suffix = '\n') {
  const bytes = Buffer.from(rows.map(row => JSON.stringify(row)).join('\n') + suffix);
  return decodeMultiSweDataset(bytes, {revision, sha256: hash(bytes)});
}

test('only issue text, identity and base commit reach the model surface', () => {
  const row = fixture();
  const [entry] = load([row]);
  assert.deepEqual(entry.modelInput, {
    instanceId: 'example__widget-1', repository: 'example/widget', baseCommit: 'b'.repeat(40),
    issues: [{number: 1, title: 'preserve empty values', body: 'empty values disappear'}],
  });
  assert.doesNotMatch(JSON.stringify(entry.modelInput), /DO_NOT_SHOW/);
  assert.equal(entry.evaluation.referencePatch, row.fix_patch);
  assert.equal(entry.evaluation.testPatch, row.test_patch);
  assert.deepEqual(entry.evaluation.tests.fixed_tests, ['DO_NOT_SHOW_TEST']);
  assert.equal(entry.binding.rowSha256, hash(JSON.stringify(row)));
  assert.equal(entry.binding.revision, revision);
  assert.throws(() => { entry.modelInput.issues[0].body = 'changed'; }, TypeError);
  assert.throws(() => { entry.evaluation.tests.fixed_tests.push('changed'); }, TypeError);
  assert.throws(() => { entry.binding.rowSha256 = 'changed'; }, TypeError);
  row.resolved_issues[0].body = 'changed';
  assert.equal(entry.modelInput.issues[0].body, 'empty values disappear');
});

test('checksum verifies exact artifact bytes before JSON parsing', () => {
  const bytes = Buffer.from('this is not JSON');
  assert.throws(() => decodeMultiSweDataset(bytes, {revision, sha256: '0'.repeat(64)}), /artifact_mismatch/);
  assert.throws(() => decodeMultiSweDataset(bytes, {revision, sha256: hash(bytes)}), /^Error: invalid_multi_swe_json$/);
  const badUtf8 = Buffer.from([0xff]);
  assert.throws(() => decodeMultiSweDataset(badUtf8, {revision, sha256: hash(badUtf8)}), TypeError);
  assert.throws(() => decodeMultiSweDataset(bytes, {revision: 'main', sha256: hash(bytes)}), /invalid_multi_swe_revision/);
  assert.throws(() => decodeMultiSweDataset(bytes, {revision, sha256: undefined}), /invalid_multi_swe_hash/);
});

test('rejects empty artifacts, blank rows and duplicate identities', () => {
  assert.throws(() => load([]), /invalid_multi_swe_jsonl/);
  assert.throws(() => load([fixture()], '\n\n'), /invalid_multi_swe_jsonl/);
  assert.throws(() => load([fixture(), fixture()]), /duplicate_multi_swe_instance/);
  assert.equal(load([fixture()], '').length, 1);
});

test('malformed task metadata fails closed without reflecting sealed content', () => {
  const cases = [
    row => { row.instance_id = 'different'; },
    row => { row.org = '../example'; },
    row => { row.base.sha = 'main'; },
    row => { row.base.sha = 1e39; },
    row => { row.resolved_issues = []; },
    row => { row.resolved_issues[0].body = null; },
    row => { row.resolved_issues.push({...row.resolved_issues[0]}); },
    row => { delete row.fix_patch; },
    row => { row.fixed_tests = []; },
  ];
  for (const mutate of cases) {
    const row = fixture();
    mutate(row);
    assert.throws(() => load([row]), error => {
      assert.doesNotMatch(error.message, /DO_NOT_SHOW/);
      return true;
    });
  }
});

test('cohort selection is stable under input order, field order and sealed outcome changes', () => {
  const rows = [1, 2, 3, 4].map(n => fixture(n));
  rows.push(...[1, 2, 3].map(n => fixture(n, 'another', 'project')));
  const entries = load(rows);
  const options = {seed: 'independent-v644', quotas: {'example/widget': 2, 'another/project': 1}};
  const cohort = selectMultiSweCohort(entries, options);
  const reordered = selectMultiSweCohort([...entries].reverse(), {
    seed: options.seed, quotas: {'another/project': 1, 'example/widget': 2},
  });
  assert.deepEqual(cohort, reordered);
  const changedRows = rows.map(row => ({...row, fix_patch: 'CHANGED', fixed_tests: {different: {}}}));
  const changed = selectMultiSweCohort(load(changedRows), options);
  assert.deepEqual(changed.selected.map(row => row.instanceId), cohort.selected.map(row => row.instanceId));
  assert.notEqual(changed.sha256, cohort.sha256);
  assert.equal(cohort.selected.length, 3);
  assert.equal(new Set(cohort.selected.map(row => row.instanceId)).size, 3);
  assert.doesNotMatch(JSON.stringify(cohort), /DO_NOT_SHOW|empty values disappear/);
  assert.throws(() => { cohort.selected.pop(); }, TypeError);
  const {sha256, ...manifest} = cohort;
  assert.equal(sha256, hash(JSON.stringify(manifest)));
});

test('selection refuses unavailable quotas rather than silently backfilling', () => {
  const entries = load([fixture()]);
  for (const quotas of [{}, {'example/widget': 0}, {'example/widget': 1.5}, {'example/widget': 2}, {'missing/repo': 1}]) {
    assert.throws(() => selectMultiSweCohort(entries, {seed: 'fixed', quotas}));
  }
  assert.throws(() => selectMultiSweCohort([...entries, ...entries], {seed: 'fixed', quotas: {'example/widget': 1}}), /duplicate_multi_swe_instance/);
  assert.throws(() => selectMultiSweCohort(entries, {seed: '', quotas: {'example/widget': 1}}), /invalid_multi_swe_seed/);
  const other = load([fixture(2)]).map(entry => ({...entry, binding: {...entry.binding, revision: 'c'.repeat(40)}}));
  assert.throws(() => selectMultiSweCohort([...entries, ...other], {seed: 'fixed', quotas: {'example/widget': 1}}), /mixed_multi_swe_revisions/);
});
