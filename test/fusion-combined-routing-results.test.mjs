import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {summarizeLiveRouting} from '../scripts/fusion-live-routing-summary.mjs';
import {taskWorkflow} from '../scripts/fusion-task-routing.mjs';
import {routingInstructions} from '../scripts/fusion-routing-tasks.mjs';
const read = path => readFileSync(new URL(path, import.meta.url));
const hash = value => createHash('sha256').update(value).digest('hex');
const data = JSON.parse(read('../docs/fusion-combined-routing-results.json'));

test('live result uses complete independent rows, combined verification and terminal timings', () => {
  assert.deepEqual(summarizeLiveRouting(data.records, data.design), data.summary);
  assert.equal(data.records.length, 45);
  assert.equal(data.exposure, 'exposed-replication');
  assert.equal(data.productionQualified, false);
  const ids = data.records.flatMap(row => row.callIds);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, data.modelCalls);
  assert.equal(data.nativeRuns, data.artifacts.reduce((sum, artifact) => sum + artifact.visibleChecks.length, 0)
    + data.records.filter(row => row.hidden !== null).length + data.warmups.length);
  for (const row of data.records) {
    assert.equal(row.timingStatus, 'completed');
    assert.ok(row.elapsedMs > 0 && Number.isFinite(row.elapsedMs));
    assert.match(row.timingSha256, /^[a-f0-9]{64}$/);
    assert.equal(row.passed, row.publicPassed && row.hidden?.passed === true);
  }
});
test('arm order rotates and each declared route stays fixed', () => {
  const arms = ['direct-strong', 'cascade', 'routed'];
  for (let round = 1; round <= 15; round++) {
    const rows = data.records.filter(row => row.round === round), offset = (round - 1) % 3;
    assert.deepEqual(rows.map(row => row.arm), [...arms.slice(offset), ...arms.slice(0, offset)]);
    for (const row of rows) {
      const decision = row.arm === 'routed' ? taskWorkflow(routingInstructions[row.task]) : null;
      assert.deepEqual(row.recipe.decision, decision);
      const cheap = row.arm === 'cascade' || decision?.strategy === 'cheap-cascade';
      assert.equal(row.recipe.options.maxAttempts, cheap ? 2 : 1);
      assert.equal(row.recipe.options.fallbackMode, 'fresh');
      assert.equal(row.recipe.options.repairMissingDraft, false);
      assert.ok(row.callIds.length >= 1 && row.callIds.length <= row.recipe.options.maxAttempts);
      const calls = row.callIds.map(id => data.artifacts.find(artifact => artifact.id === id));
      assert.equal(calls[0].model, row.recipe.draftModel);
      if (calls.length === 2) assert.equal(calls[1].model, 'openai/gpt-6.1-sol');
    }
  }
});
test('all failed attempts remain charged on both cost bases', () => {
  assert.equal(data.artifacts.length, data.modelCalls);
  assert.equal(data.maximumModelCalls, 65);
  assert.equal(data.maximumNativeRuns, 113);
  assert.ok(data.modelCalls <= data.maximumModelCalls && data.nativeRuns <= data.maximumNativeRuns);
  assert.equal(data.artifacts.reduce((sum, artifact) => sum + artifact.costMicros, 0), data.newCostMicros);
  assert.equal(data.priorSpentOrReservedMicros + data.newCostMicros, data.spentOrReservedMicros);
  assert.equal(data.spentOrReservedMicros + data.remainingMicros, 400000000);
  assert.ok(data.newCostMicros <= data.maximumReservationMicros && data.maximumReservationMicros <= 14000000);
  for (const row of data.records) for (const field of ['costMicros', 'normalizedMicros']) {
    assert.equal(row[field], data.artifacts.filter(artifact => row.callIds.includes(artifact.id)).reduce((sum, artifact) => sum + artifact[field], 0));
  }
});
test('candidate patches and unchanged qualification retain their published hashes', () => {
  assert.equal(hash(read('../docs/' + data.qualification.file)), data.qualification.sha256);
  assert.equal(hash(read('../docs/' + data.verificationQualification.file)), data.verificationQualification.sha256);
  assert.equal(hash(read('../scripts/fusion-visible-suite.mjs')), data.visibleSuiteSha256);
  assert.deepEqual(data.qualification.taskIds, data.design.taskIds);
  assert.equal(hash(read('../scripts/fusion-operation-timing.mjs')), data.timingHelperSha256);
  for (const artifact of data.artifacts) if (artifact.patch) {
    assert.equal(hash(read('../docs/' + artifact.patch)), artifact.patchSha256);
    assert.ok(artifact.files.length > 0);
    for (const file of artifact.files) {
      assert.match(file.beforeSha256, /^[a-f0-9]{64}$/);
      assert.match(file.afterSha256, /^[a-f0-9]{64}$/);
    }
  }
});

test('only combined visible checks influence selection; hidden checks stay separate', () => {
  assert.equal(data.warmups.length, 3);
  for (const warm of data.warmups) assert.equal(warm.passed, true);
  for (const artifact of data.artifacts) for (const check of artifact.visibleChecks) assert.equal(check.stage, 'combined-visible');
  for (const row of data.records) {
    assert.ok(row.repeat >= 1 && row.repeat <= 5);
    if (row.hidden) assert.equal(row.hidden.id, 'hidden');
  }
});
