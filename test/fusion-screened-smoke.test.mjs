import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const study = JSON.parse(readFileSync(new URL('../docs/fusion-screened-smoke.json', import.meta.url), 'utf8'));
const policy = name => study.policies.find(row => row.policy === name);

test('screened smoke retains all baselines and the negative quality result', () => {
  assert.deepEqual(study.policies.map(row => row.policy), ['tiny', 'initial-strong', 'reviewed-strong', 'fusion']);
  assert.ok(study.policies.every(row => row.passed));
  assert.equal(study.task.publicTestsRun, study.task.originalTests + study.task.addedPublicTests);
  assert.equal(study.task.fullTestsRun, study.task.publicTestsRun + study.task.hiddenTests);
  const fusion = policy('fusion'), strong = policy('reviewed-strong'), tiny = policy('tiny');
  assert.deepEqual(study.acceptance, {
    allPass: study.policies.every(row => row.passed), preserved: fusion.passed === strong.passed,
    cost: fusion.costMicros < study.thresholds.costFraction * strong.costMicros,
    normalized: fusion.normalizedMicros < study.thresholds.normalizedCostFraction * strong.normalizedMicros,
    time: fusion.workflowMs < study.thresholds.workflowTimeFactor * strong.workflowMs,
    improvesTiny: fusion.passed && !tiny.passed, accepted: false,
  });
  assert.equal(study.acceptance.improvesTiny, false);
  assert.ok(fusion.costMicros > policy('initial-strong').costMicros);
  assert.ok(fusion.costMicros > 24 * tiny.costMicros);
  assert.equal(study.qualifiedProductionGain, false);
  assert.equal(study.strictHoldoutEligible, false);
});

test('distinct billing deduplicates the shared tiny draft and strong prefix', () => {
  const charged = study.policies.reduce((sum, row) => sum + row.costMicros, 0)
    - policy('tiny').costMicros - policy('initial-strong').costMicros;
  assert.equal(charged, study.distinctCostMicros);
  assert.equal(study.distinctCalls, 7);
  assert.equal(study.provenance.opaqueInputsVerified, 4149);
  for (const pin of Object.values(study.evidence)) assert.match(pin, /^[a-f0-9]{64}$/);
});
