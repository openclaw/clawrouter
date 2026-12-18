import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {resolveLineEdits} from '../../../../../scripts/fusion-line-edits.mjs';
import {digest} from '../policies.mjs';

function transitions(before, after) {
  assert.match(before, /^[01]{500}$/);
  assert.match(after, /^[01]{500}$/);
  let rescued = 0;
  let regressed = 0;
  for (let i = 0; i < before.length; i++) {
    if (before[i] === '0' && after[i] === '1') rescued++;
    if (before[i] === '1' && after[i] === '0') regressed++;
  }
  return {rescued, regressed};
}

export function replayReviews({report, source, scratch, fixture, run, suites}) {
  const sources = new Map(Object.entries(source));
  const vectors = new Map();
  const costs = new Map(report.calls.map(call => [call.id, call.costMicros]));
  const expectedCalls = new Map();
  const expectedPolicies = new Set();
  for (const [writer, model] of Object.entries(report.models)) {
    expectedCalls.set(writer + '-draft', model);
    for (const [reviewer, critic] of Object.entries(report.models)) {
      expectedCalls.set(writer + '-review-' + reviewer, critic);
      expectedCalls.set(writer + '-revision-' + reviewer, model);
      expectedPolicies.add(writer + '/' + reviewer);
    }
  }
  assert.equal(costs.size, report.calls.length);
  assert.deepEqual(new Map(report.calls.map(call => [call.id, call.model])), expectedCalls);
  assert.equal(report.calls.reduce((sum, call) => sum + (call.costMicros ?? 0), 0), report.settledMicros);
  assert.equal(report.calls.reduce((sum, call) => sum + (call.costMicros === null ? call.reservationMicros : 0), 0),
    report.unsettledReservationMicros);
  const index = join(scratch, 'index.js');
  const reference = join(scratch, 'reference.cjs');
  writeFileSync(reference, source.revision);
  function probe(script, ...args) {
    const child = run([join(fixture, script), ...args], scratch);
    assert.equal(child.status, 0, script);
    return JSON.parse(child.stdout);
  }

  for (const [id, row] of Object.entries(report.candidates)) {
    assert.ok(costs.has(id) && sources.has(row.base));
    const path = 'index.js';
    const content = sources.get(row.base);
    const {files} = resolveLineEdits({task: {editPaths: [path]}, originals: [{path, content}],
      expectedDigests: {[path]: digest(content)}, edits: row.edits});
    assert.equal(digest(files[0].content), row.sha256, id);
    sources.set(id, files[0].content);
  }
  for (const [id, code] of sources) {
    const scores = report.candidates[id]?.scores ?? report.controls[id];
    writeFileSync(index, code);
    const visible = probe('behavior.cjs', scratch, 'public').public;
    const collision = probe('collision/probe.cjs', scratch, 'public');
    const checks = ['Buffer retains identity through the hook', 'plain records still clone'].map(
      label => !visible.failures.some(message => message.startsWith(label)));
    assert.deepEqual([...checks, collision.passed], scores.public, id);
    const matrix = probe('behavior.cjs', scratch, 'matrix');
    assert.equal(matrix.custom.passed, scores.custom);
    assert.equal(matrix.ordinary.passed, scores.ordinary);
    assert.equal(probe('collision/probe.cjs', scratch, 'matrix').passed, scores.sameKey);
    const mixed = probe('collision/mixed-types.cjs', reference, index);
    assert.equal(mixed.total, 600);
    assert.equal(mixed.valuesPassed, scores.mixedValues);
    assert.equal(mixed.bothPassed, scores.mixedBoth);
    const paired = probe('frontier/three-operands.cjs', reference, index);
    for (const [key, expected] of [['values', scores.tripleValues], ['both', scores.tripleBoth]]) {
      assert.match(paired[key], /^[01]{500}$/);
      assert.equal(paired[key].split('1').length - 1, expected, id);
    }
    vectors.set(id, paired);
    if (suites) for (const name of ['original', 'updated']) {
      const files = suites(name, code);
      assert.equal(files.reduce((sum, file) => sum + file[0], 0), scores[name], id);
      assert.equal(files.filter(file => file[3]).length, scores[name + 'Files'], id);
    }
  }
  for (const key of ['values', 'both']) {
    const astra = vectors.get('astra-draft')[key];
    const sol = vectors.get('sol-draft')[key];
    const {rescued: onlySol, regressed: onlyAstra} = transitions(astra, sol);
    const bothPassed = astra.split('1').length - 1 - onlyAstra;
    const neither = astra.length - bothPassed - onlyAstra - onlySol;
    assert.deepEqual(report.soloOverlap[key], {bothPassed, onlyAstra, onlySol, neither});
  }
  for (const policy of report.policies) {
    const {writer, reviewer, draft, review, revision} = policy;
    assert.ok(expectedPolicies.delete(writer + '/' + reviewer));
    assert.equal(draft, writer + '-draft');
    assert.equal(review, writer + '-review-' + reviewer);
    assert.equal(revision, writer + '-revision-' + reviewer);
    assert.equal(report.candidates[revision].base, draft);
    assert.equal(policy.costMicros, [draft, review, revision].reduce((sum, id) => {
      const cost = costs.get(id);
      assert.ok(Number.isSafeInteger(cost));
      return sum + cost;
    }, 0));
    const passes = id => report.candidates[id].scores.public.every(Boolean);
    const selected = passes(revision) ? revision : draft;
    assert.equal(policy.selected, selected);
    assert.equal(policy.retainOnTie, passes(revision) && !passes(draft) ? revision : draft);
    for (const key of ['values', 'both']) {
      assert.deepEqual(transitions(vectors.get(draft)[key], vectors.get(selected)[key]), policy[key]);
    }
  }
  assert.equal(expectedPolicies.size, 0);
  console.log(`Replayed ${report.policies.length} review paths and both controls on 500 three-operand cases.`);
}
