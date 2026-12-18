import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest} from '../patch.mjs';

const evidence = JSON.parse(readFileSync(new URL('./compatibility.json', import.meta.url)));

export const compatibilityInputs = ['2.9.4-rc.0+ci', '01.02.003-beta.01+ci', '=v2.9.4-rc.0', '2.7.3beta.2', 'v0.4.82', 'not-a-version'];

export function optionsPanel(versions) {
  const cases = [];
  const strict = [], loose = [];
  const omitted = [];
  for (const entry of ['root', 'direct']) {
    for (const level of ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease']) {
      for (const version of versions) {
        const start = cases.length;
        for (const options of [undefined, false, true, {loose: false}, {loose: true}]) {
          (options === true || options?.loose === true ? loose : strict).push(cases.length);
          omitted.push(start);
          const row = {entry, level, version};
          if (options !== undefined) row.options = options;
          cases.push(row);
        }
      }
    }
  }
  return {cases, loose, strict, omitted};
}

export function verifyCompatibility({primary, recovery, handoff, grade, targetFor}) {
  const {cases, loose, strict, omitted} = optionsPanel(compatibilityInputs);
  const tests = recovery.calls['review-precise-author'].qualified;
  const inputs = [...cases, ...tests];
  const target = targetFor(inputs);
  assert.equal(target.length, inputs.length);
  assert.deepEqual(target.slice(cases.length), tests.map(t => t.expected));
  const sensitive = loose.filter(i => target[i] !== target[omitted[i]]);
  assert.deepEqual({strict: strict.length, loose: loose.length, sensitive: sensitive.length}, evidence.totals);

  const artifacts = [...Object.values(primary).filter(row => row.id.startsWith('truncate-')),
    ...Object.values(recovery.calls), ...Object.values(handoff.calls)].filter(row => row.patch);
  assert.deepEqual(artifacts.map(row => row.id).sort(), Object.keys(evidence.scores).sort());
  for (const row of artifacts) {
    const {observed, suites} = grade(row, inputs);
    assert.equal(observed.length, target.length);
    const matches = observed.map((v, i) => v === target[i]);
    const count = indices => indices.filter(i => matches[i]).length;
    assert.deepEqual({
      strict: count(strict), loose: count(loose), sensitive: count(sensitive),
      sha256: digest(matches.slice(0, cases.length).map(Number).join('')),
      witness: matches.slice(cases.length).map(Number).join(''), suites,
    }, evidence.scores[row.id], row.id);
  }
}
