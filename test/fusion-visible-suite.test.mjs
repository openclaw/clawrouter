import assert from 'node:assert/strict';
import test from 'node:test';
import {combineVisibleStages} from '../scripts/fusion-visible-suite.mjs';
const stages = () => [
  {id: 'original', files: [{path: 'main.go', content: 'package p'}, {path: 'old_test.go', content: 'old'}], names: ['TestOld'], expectedPaths: ['main.go', 'old_test.go'], expectedSkippedTests: ['TestOld/sub']},
  {id: 'public', files: [{path: 'main.go', content: 'package p'}, {path: 'public_test.go', content: 'public'}], names: ['TestPublic'], expectedPaths: ['main.go', 'public_test.go']},
];
test('combines exact visible sources and preserves both test sets and skips', () => {
  const input = stages(), before = structuredClone(input), combined = combineVisibleStages(input);
  assert.deepEqual(input, before);
  assert.deepEqual(combined.names, ['TestOld', 'TestPublic']);
  assert.deepEqual(combined.expectedPaths, ['main.go', 'old_test.go', 'public_test.go']);
  assert.deepEqual(combined.expectedSkippedTests, ['TestOld/sub']);
  assert.equal(combined.files.length, 3);
  combined.files[0].content = 'changed'; assert.deepEqual(input, before);
});
test('rejects conflicting sources, duplicate tests and hidden-stage input', () => {
  const conflict = stages(); conflict[1].files[0].content = 'conflict'; assert.throws(() => combineVisibleStages(conflict));
  const duplicate = stages(); duplicate[1].names = ['TestOld']; assert.throws(() => combineVisibleStages(duplicate));
  const hidden = stages(); hidden[1].hidden = true; assert.throws(() => combineVisibleStages(hidden));
  assert.throws(() => combineVisibleStages([...stages(), {id: 'hidden'}]));
  const missing = stages(); missing[0].expectedPaths.push('missing.go'); assert.throws(() => combineVisibleStages(missing));
});

test('qualification covers every saved model candidate and explicit controls', async () => {
  const {readFile} = await import('node:fs/promises');
  const {createHash} = await import('node:crypto');
  const read = name => readFile(new URL('../docs/' + name, import.meta.url));
  const data = JSON.parse(await read('fusion-visible-suite-results.json'));
  const source = JSON.parse(await read(data.candidateSource.file));
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.equal(hash(await read(data.candidateSource.file)), data.candidateSource.sha256);
  assert.equal(hash(await read(data.sourceQualification.file)), data.sourceQualification.sha256);
  assert.equal(hash(await readFile(new URL('../scripts/fusion-visible-suite.mjs', import.meta.url))), data.helperSha256);
  assert.equal(data.qualification.rows.length, 34);
  assert.equal(data.qualification.newNativeRuns, 34);
  assert.equal(data.qualification.newModelCalls, 0);
  assert.equal(data.qualification.newCostMicros, 0);
  for (const row of data.qualification.rows) assert.equal(row.passed, row.expected);
  assert.deepEqual(data.qualification.rows.slice(6).map(row => row.id), source.artifacts.map(row => row.id));
  for (const task of ['structtag', 'varint', 'backoff']) {
    assert.equal(data.qualification.rows.find(row => row.id === task + '-reference').passed, true);
    assert.equal(data.qualification.rows.find(row => row.id === task + '-mutant').passed, false);
  }
  assert.equal(data.qualification.rows.find(row => row.id === 'r8-cascade-draft').passed, false);
});

test('paired native timing retains all outcomes and the fixed per-task gate', async () => {
  const {readFile} = await import('node:fs/promises');
  const data = JSON.parse(await readFile(new URL('../docs/fusion-visible-suite-results.json', import.meta.url)));
  assert.equal(data.timing.rows.length, 18);
  assert.equal(data.timing.newNativeRuns, 36);
  assert.equal(data.timing.newModelCalls, 0);
  assert.equal(data.timing.newCostMicros, 0);
  assert.equal(data.timing.summary.endToEndRoutingQualified, false);
  for (const task of ['structtag', 'varint', 'backoff']) {
    const measured = data.timing.summary.perTask[task];
    for (const arm of ['combined', 'separate']) {
      const rows = data.timing.rows.filter(row => row.task === task && row.arm === arm);
      assert.deepEqual(rows.map(row => row.repeat), [1, 2, 3]);
      assert.ok(rows.every(row => row.passed && Number.isFinite(row.elapsedMs) && row.elapsedMs > 0));
      assert.equal([...rows].sort((a, b) => a.elapsedMs - b.elapsedMs)[1].elapsedMs, measured.arms[arm].medianMs);
      assert.ok(Math.abs(rows.reduce((sum, row) => sum + row.elapsedMs, 0) - measured.arms[arm].totalMs) < 1e-8);
    }
    assert.equal(measured.medianRatio, measured.arms.combined.medianMs / measured.arms.separate.medianMs);
    assert.equal(measured.totalRatio, measured.arms.combined.totalMs / measured.arms.separate.totalMs);
    assert.ok(measured.medianRatio <= 0.85 && measured.totalRatio <= 0.85);
  }
  assert.equal(data.timing.summary.localVerificationGain, true);
});
