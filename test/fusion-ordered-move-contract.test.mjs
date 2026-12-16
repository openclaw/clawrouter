import assert from 'node:assert/strict';
import test from 'node:test';
import {orderedMoveCases, orderedMoveFixture, orderedMoveMetrics} from '../scripts/fusion-ordered-move-contract.mjs';

test('all small-map source/destination pairs include both move directions and no-ops', () => {
  const cases = orderedMoveCases();
  assert.equal(cases.length, 112); assert.equal(new Set(cases.map(row => row.Name)).size, cases.length);
  assert.deepEqual(cases.find(row => row.Name === 'size3/0-before-2').Want, ['key1', 'key0', 'key2']);
  assert.deepEqual(cases.find(row => row.Name === 'size3/2-before-0').Want, ['key2', 'key0', 'key1']);
  assert.deepEqual(cases.find(row => row.Name === 'size3/0-before-1').Want, ['key0', 'key1', 'key2']);
  assert.deepEqual(cases.find(row => row.Name === 'size3/1-before-1').Want, ['key0', 'key1', 'key2']);
  for (const row of cases.filter(row => !row.Result)) assert.deepEqual(row.Want, row.Keys);
  cases[0].Want.push('mutation'); assert.equal(orderedMoveCases()[0].Want.length, 0);
});

test('fixture checks order, lookup, values and comments with a bounded diagnostic summary', () => {
  const fixture = orderedMoveFixture();
  assert.equal(fixture.count, 112); assert.match(fixture.content, /m.Get\(key\)/);
  assert.match(fixture.content, /entry.InlineComment/); assert.match(fixture.content, /len\(failures\) <= 8/);
  assert.ok(Buffer.byteLength(fixture.content) < 64000);
});

test('metrics reject inconsistent summaries and unknown failure cases', () => {
  const fixture = orderedMoveFixture(), summary = {cases: fixture.count, mismatches: 0, failures: [], actualSha256: fixture.expectedSha256};
  const receipt = row => ({valid: true, events: [{Action: 'output', Output: 'FUSION_ORDERED_MOVE '+JSON.stringify(row)+'\n'}]});
  assert.deepEqual(orderedMoveMetrics(receipt(summary)), summary);
  for (const changed of [{cases: 0}, {mismatches: 1}, {failures: ['unknown'], mismatches: 1}, {actualSha256: '0'.repeat(64)}]) {
    assert.throws(() => orderedMoveMetrics(receipt({...summary, ...changed})));
  }
});
