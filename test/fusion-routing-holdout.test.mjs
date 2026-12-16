import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {summarizeRoutingMixtures} from '../scripts/fusion-routing-mixture-summary.mjs';
import {routingFixture,routingInstructions,routingSupportFixtures} from '../scripts/fusion-routing-tasks.mjs';
import {taskWorkflow} from '../scripts/fusion-task-routing.mjs';
const read = path => readFileSync(new URL(path, import.meta.url));
const data = JSON.parse(read('../docs/fusion-routing-holdout-results.json'));
const hash = raw => createHash('sha256').update(raw).digest('hex');
test('secondary replay matches the recorded counterfactual without qualifying missing wall time', () => {
  assert.deepEqual(summarizeRoutingMixtures(data.records, data.design), data.counterfactual);
  assert.equal(data.primaryTiming.status, 'incomplete');
  assert.equal(data.primaryTiming.gainQualified, false);
  assert.equal(data.uniformSummary.diagnosticOnly, true);
  assert.equal(Object.hasOwn(data.uniformSummary, 'viablePanelGate'), false);
  assert.deepEqual(data.records.filter(row => row.preHiddenWallMs === null).map(row => [row.caseId,row.repeat,row.arm]), [['backoff',1,'cascade']]);
});
test('costs distinguish reused paid calls from new continuation calls', () => {
  assert.equal(data.artifacts.length, data.totalModelCalls);
  assert.equal(data.artifacts.filter(row => row.reused).length, data.reusedModelCalls);
  assert.equal(data.artifacts.filter(row => !row.reused).length, data.newModelCalls);
  assert.equal(data.artifacts.reduce((n,row) => n+row.costMicros,0), data.totalExperimentCostMicros);
  assert.equal(data.artifacts.filter(row => !row.reused).reduce((n,row) => n+row.costMicros,0), data.newCostMicros);
  assert.equal(data.totalExperimentCostMicros, data.priorModelCostMicros+data.newCostMicros);
  assert.equal(data.records.reduce((n,row) => n+row.costMicros,0), data.totalExperimentCostMicros);
});
test('public instructions and generated fixtures preserve the pre-inference qualification', () => {
  for (const q of data.qualification) {
    assert.equal(hash(routingInstructions[q.task]), q.instructionSha256);
    assert.deepEqual(taskWorkflow(routingInstructions[q.task]), q.route);
    for (const f of [routingFixture(q.task),routingFixture(q.task,true),...routingSupportFixtures(q.task)]) {
      assert.equal(hash(f.content),q.fixtures.find(row => row.path === f.path).sha256);
    }
    assert.equal(q.exposure,'recorded-input-excluded');
  }
});
test('every published model and reference patch retains its recorded bytes', () => {
  for (const artifact of data.artifacts) if (artifact.patch) assert.equal(hash(read('../docs/'+artifact.patch)),artifact.patchSha256);
  for (const q of data.qualification) assert.equal(hash(read('../docs/'+q.referencePatch)),q.referencePatchSha256);
  const rejected=data.artifacts.find(row=>row.id==='r7-draft');
  assert.ok(rejected.reused && rejected.visibleChecks.some(check=>!check.passed));
});
