import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {runVerifiedWorkflow} from '../../../../scripts/fusion-verified-workflow.mjs';

const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const {calls, selected} = load('run.json');
const {direct: patch} = load('patches.json');
const observations = load('observations.json').direct.public;
const first = calls[0];
const callsMade = [];
const sha = value => createHash('sha256').update(value).digest('hex');

const result = await runVerifiedWorkflow({
  strategy: 'cascade',
  models: {draft: first.model, repair: calls[2].model},
  invoke: ({stage, model}) => {
    assert.deepEqual([stage, model], ['draft', first.model]);
    assert.equal(callsMade.length, 0, 'this replay has only one verified draft receipt');
    callsMade.push(first.arm);
    return {artifact: patch, costMicros: first.cost_micros};
  },
  verify: ({artifact}) => {
    assert.equal(sha(artifact), first.patch_sha256);
    const checks = Object.values(observations);
    assert.equal(checks.length, 8);
    return {compilerPassed: true, runtimePassed: checks.every(row => isDeepStrictEqual(row.actual, row.expected))};
  },
});
assert.deepEqual(callsMade, [selected]);
assert.equal(result.artifact, patch);
const fullCostMicros = calls.reduce((sum, call) => sum + call.cost_micros, 0);
console.log(JSON.stringify({selected, callsMade, prefixCostMicros: result.costMicros,
  fullCostMicros, avoidedMicros: fullCostMicros - result.costMicros}, null, 2));
