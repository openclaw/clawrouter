import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest} from '../patch.mjs';
import {qualify, selectRevision} from '../witness.mjs';
import {verifyCompatibility} from './compatibility.mjs';
import {qualifyControl} from './release-control.mjs';

const studies = JSON.parse(readFileSync(new URL('./study.json', import.meta.url)));

function versionPanel(cores, suffixes) {
  const cases = [];
  for (const entry of ['root', 'direct', 'rootObject', 'directObject']) {
    for (const level of ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease']) {
      for (const core of cores) for (const suffix of suffixes) cases.push({entry, level, version: core + suffix});
    }
  }
  return cases;
}

function checkCost(trial, ids) {
  assert.deepEqual(new Set(Object.keys(trial.calls)), new Set(ids));
  const total = ids.reduce((sum, id) => {
    const call = trial.calls[id];
    assert.equal(call.id, id);
    for (const n of [call.inputTokens, call.outputTokens, call.costMicros]) assert.ok(Number.isSafeInteger(n) && n > 0);
    return sum + call.costMicros;
  }, 0);
  assert.equal(total, trial.costMicros);
}

function checkScores(trial, seed, panels, grade, targetFor) {
  const cases = Object.values(panels).flat();
  const expected = targetFor(cases);
  assert.equal(expected.length, cases.length);
  const artifacts = {seed, ...Object.fromEntries(Object.entries(trial.calls).filter(([, row]) => row.patch))};
  assert.deepEqual(Object.keys(artifacts).sort(), Object.keys(trial.scores).sort());
  let seedBits;
  for (const [id, row] of Object.entries(artifacts)) {
    const {observed, suites} = grade(row, cases);
    assert.equal(observed.length, expected.length);
    const bits = observed.map((value, i) => value === expected[i]);
    if (id === 'seed') seedBits = bits;
    let offset = 0;
    const score = {suites};
    for (const [name, panel] of Object.entries(panels)) {
      const slice = bits.slice(offset, offset + panel.length);
      score[name] = {
        total: slice.length, matched: slice.filter(Boolean).length,
        rescued: slice.filter((v, i) => v && !seedBits[offset + i]).length,
        regressed: slice.filter((v, i) => !v && seedBits[offset + i]).length,
        sha256: digest(slice.map(Number).join('')),
      };
      offset += slice.length;
    }
    assert.deepEqual(score, trial.scores[id], id);
  }
}

function checkHandoff({trial, seed, gate, panels, grade, targetFor}) {
  const handoff = studies.handoff;
  const donor = trial.calls['review-precise-author'];
  const cases = {};
  for (const kind of ['pass', 'fail']) {
    const i = donor.draft.observed.findIndex((v, i) => v === (kind === 'pass') &&
      v === donor.draft.repeat[i] && donor.draft.actual[i] === donor.draft.repeatActual[i]);
    assert.notEqual(i, -1);
    cases[kind] = {...donor.qualified[i], observed: donor.draft.actual[i], repeatedObservation: donor.draft.repeatActual[i]};
  }
  assert.deepEqual(cases, handoff.selectedCases);
  const ids = ['block-a-pass', 'block-a-fail', 'block-b-fail', 'block-b-pass'];
  checkCost(handoff, ids);
  for (const id of ids) {
    const row = handoff.calls[id];
    assert.equal(row.who, 'sol');
    assert.deepEqual(gate(row, [cases[id.split('-').at(-1)]], true), row.public);
  }
  checkScores(handoff, seed, panels, grade, targetFor);
}

export async function verifyFollowUp({task, draft, compose, primary, hidden, controlHashes, gate, grade, targetFor}) {
  const trial = studies[task];
  const release = task === 'release';
  const seed = trial.seed;
  if (release) assert.deepEqual(seed.hashes, controlHashes);
  else {
    assert.deepEqual(seed, {patch: draft.patch, hashes: draft.hashes});
    assert.deepEqual(primary[task + '-review-astra'].qualified, []);
  }
  const directId = release ? 'direct' : 'direct-precise';
  const direct = trial.calls[directId];
  const ids = [directId];
  assert.equal(direct.who, 'sol');
  assert.deepEqual(gate(direct, [], true), direct.public);
  const cells = release ? ['sol', 'astra'] : ['precise-author', 'precise-review', 'original-author'];
  assert.deepEqual(trial.policies.map(p => p.critic ?? p.cell).sort(), [...cells].sort());
  for (const policy of trial.policies) {
    const cell = policy.critic ?? policy.cell;
    const reviewId = 'review-' + cell;
    ids.push(reviewId);
    const review = trial.calls[reviewId];
    assert.equal(review.who, release ? cell : 'astra');
    const tests = release ? qualifyControl(review.proposals) : qualify(task, review.proposals);
    assert.deepEqual(tests, review.qualified);
    const before = gate(seed, tests, true);
    assert.deepEqual(before, review.draft);
    const hit = before.observed.some((v, i) => !v && before.repeat[i] === false && before.actual[i] === before.repeatActual[i]);
    assert.equal(hit, policy.dispatchedRevision);
    let selected = 'seed';
    let cost = review.costMicros;
    if (hit) {
      const id = (release ? 'revision-' : 'revise-') + cell;
      ids.push(id);
      const revision = trial.calls[id];
      assert.equal(revision.who, 'sol');
      const after = gate(revision, tests, true);
      assert.deepEqual(after, revision.public);
      if (selectRevision(before, after)) selected = id;
      cost += revision.costMicros;
    }
    assert.equal(selected, policy.selected);
    assert.equal(cost, policy.costMicros ?? policy.incrementalCostMicros);
  }
  checkCost(trial, ids);
  const panels = {original: hidden};
  if (!release) panels.transfer = versionPanel(['7.6.5', '0.12.8', '15.0.9'], ['', '+pkg2', '-alpha.3', '-beta.11+pkg2']);
  checkScores(trial, seed, panels, grade, targetFor);
  if (!release) {
    panels.additional = versionPanel(['3.9.17', '0.4.82', '101.23.0'], ['+sha.579', '-zeta.0+ci.12', '-2.alpha', '-ARCH.12+trial']);
    checkHandoff({trial, seed, gate, panels, grade, targetFor});
    verifyCompatibility({primary, recovery: trial, handoff: studies.handoff, grade, targetFor});
    if (compose) {
      const {verifyComposition} = await import('../composition/replay.mjs');
      verifyComposition({primary, recovery: trial, panels, gate, grade, targetFor});
    }
  }
  console.log(task + ': follow-up selections, costs and case verdicts matched.');
}
