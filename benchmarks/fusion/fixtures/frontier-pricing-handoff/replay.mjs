/** Reconstruct the archived drafts and optionally execute their public and independent grades. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compareCandidates } from '../../../../scripts/fusion-candidate-ensemble.mjs';
import { hash, loadTasks, verify } from '../../../../scripts/fusion-workloads.mjs';

const here = path => new URL(path, import.meta.url);
const repo = fileURLToPath(here('../../../../'));
const study = JSON.parse(await readFile(here('study.json'), 'utf8'));
const task = (await loadTasks(here('../../bounded-repair-workloads.json'))).find(t => t.id === study.task);
assert.equal(task.base, study.base);
assert.equal(task.oracle, study.oracle);
assert.deepEqual(task.editPaths, [study.path]);

const original = execFileSync('git', ['show', task.base + ':' + study.path], { cwd: repo, encoding: 'utf8' });
assert.equal(hash(original), study.sourceSha256);
const candidates = study.drafts.map(draft => {
  let content = original;
  for (const { search, replace } of draft.edits) {
    assert.ok(search && content.split(search).length === 2, 'draft edit must match exactly once');
    content = content.replace(search, () => replace);
  }
  const files = [{ path: study.path, content }];
  assert.equal(hash(JSON.stringify(files)), draft.fileSetDigest);
  return files;
});
const baseDigest = hash(JSON.stringify([{ path: study.path, content: original }]));
const grades = study.initialPairs.find(row => row.task === task.id);
assert.deepEqual(grades.source, study.drafts.map(d => d.fileSetDigest));
const results = new Map([[baseDigest, false], ...grades.source.map((s, i) => [s, grades.grades[i].passed])]);
const seen = new Set();
for (const decision of study.decisions) {
  const key = JSON.stringify([decision.arm, decision.reversed]);
  assert.ok(!seen.has(key));
  seen.add(key);
  assert.ok(['grid', 'grid-no-hint', 'original'].includes(decision.arm) && typeof decision.reversed === 'boolean');
  const order = decision.reversed ? [...grades.source].reverse() : grades.source;
  assert.ok([null, 1, 2].includes(decision.selected));
  assert.equal(decision.source, decision.selected === null ? baseDigest : order[decision.selected - 1]);
  assert.equal(decision.solInstalled, decision.source === study.drafts[1].fileSetDigest);
  assert.equal(decision.combinedSuitePassed, results.get(decision.source));
  console.log(decision.arm, order[0] === grades.source[0] ? 'Luna first' : 'Sol first', decision.actions.join(' → '), decision.combinedSuitePassed ? 'pass' : 'fail');
}
assert.equal(seen.size, 6);
const grid = await readFile(here('pricing-check.mjs.txt'), 'utf8');
const witness = study.checkAttempts.find(row => row.author === 'contract-grid');
assert.equal(hash(grid), witness.digest);
const firstCase = grid.indexOf('const body=');
assert.ok(firstCase > 0);
const combined = task.reproducer.replace('requestPricingGap,actualModelCost',
  'requestPricingGap,actualModelCost,estimateModelCost') + '\n' + grid.slice(firstCase);
assert.equal(hash(combined), study.combinedCheckSha256);

if (process.argv[2]) {
  const qualification = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const receipt = qualification.receipts.find(r => r.taskId === task.id);
  assert.ok(receipt?.qualified && receipt.taskDigest === hash(JSON.stringify(task)));
  const opts = { includeAssertionFailure: true, filterLoaderAssertions: true };
  const verdicts = rows => rows.map(r => r.passed ? 'passed' : r.assertionFailed ? 'assertion_failed' : 'inconclusive');
  const ref = execFileSync('git', ['show', task.oracle + ':' + study.path], { cwd: repo, encoding: 'utf8' });
  const controls = [[], [{ path: study.path, content: ref }]];
  assert.deepEqual(verdicts(await compareCandidates(task, receipt.image, controls, grid, 90000, opts)), witness.controls);
  for (const [script, expected] of [[task.reproducer, grades.verdicts], [grid, witness.candidates], [combined, witness.candidates]]) {
    assert.deepEqual(verdicts(await compareCandidates(task, receipt.image, candidates, script, 90000, opts)), expected);
  }
  for (const [i, files] of candidates.entries()) {
    const grade = await verify(task, receipt.image, files, repo);
    assert.ok(grade.valid && grade.tests === receipt.oracle.tests && grade.skipped === 0);
    assert.equal(grade.passed, grades.grades[i].passed);
    assert.equal(grade.failures, grades.grades[i].failures);
  }
  console.log('Verified public controls, candidate checks and both 80-test grades.');
}
