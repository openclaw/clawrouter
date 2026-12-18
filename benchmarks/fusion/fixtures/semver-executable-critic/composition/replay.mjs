import assert from 'node:assert/strict';
import {diff} from 'node:util';
import {readFileSync} from 'node:fs';
import {digest} from '../patch.mjs';
import {compatibilityInputs, optionsPanel} from '../follow-up/compatibility.mjs';

const checks = [
  {entry: 'root', version: '3.8.14-beta.4+pkg', level: 'premajor', expected: '3.8.14-beta.4'},
  {entry: 'direct', version: '=v4.12.8', level: 'patch', options: {loose: true}, expected: '4.12.8'},
  {entry: 'direct', version: '=v4.12.8', level: 'patch', expected: null},
];

const file = 'functions/truncate.js';

// Each candidate takes exactly one contiguous change from the donor.
export function* singleHunks(baseSource, donorSource) {
  const lines = source => source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const base = lines(baseSource);
  let pos = 0, start = null, replacement = [];
  for (const [kind, line] of [...diff(base, lines(donorSource)), [0, '']]) {
    if (kind === 0) {
      if (start !== null) {
        yield {startLine: start + 1, removed: pos - start, added: replacement.length,
          source: [...base.slice(0, start), ...replacement, ...base.slice(pos)].join('')};
        start = null;
        replacement = [];
      }
      pos++;
    } else {
      if (start === null) start = pos;
      if (kind === 1) pos++;
      else {
        assert.equal(kind, -1);
        replacement.push(line);
      }
    }
  }
}

function select(seed, donor, gate) {
  assert.equal(seed.hashes['index.js'], donor.hashes['index.js']);
  const attempts = [];
  function passes(row, description) {
    const g = gate(row, checks, true);
    attempts.push({...description, sha256: row.hashes[file], example: g.publicPass, regression: g.regression,
      first: g.observed, repeat: g.repeat});
    return g.publicPass && g.regression && g.observed.every(Boolean) && g.repeat.every(Boolean);
  }
  if (passes(seed, {kind: 'incumbent'})) return {row: seed, attempts, qualified: true};
  if (passes(donor, {kind: 'donor'})) return {row: donor, attempts, qualified: true};
  let n = 0;
  for (const {source, ...span} of singleHunks(seed.patch.createdSource, donor.patch.createdSource)) {
    if (++n > 8) break;
    const row = {patch: {...seed.patch, createdSource: source}, hashes: {...seed.hashes, [file]: digest(source)}};
    if (passes(row, {kind: 'hunk', ...span})) return {row, attempts, qualified: true};
  }
  return {row: seed, attempts, qualified: false};
}

export function verifyComposition({primary, recovery, panels, gate, grade, targetFor}) {
  const sol = primary['truncate-draft-sol'];
  const astra = primary['truncate-draft-astra'];
  const precise = recovery.calls['direct-precise'];
  const arms = {
    'self-donor': select(precise, sol, gate),
    'astra-donor': select(precise, astra, gate),
    'sol-donor': select(astra, precise, gate),
  };

  const informed = JSON.parse(readFileSync(new URL('./solos.json', import.meta.url)));
  const controls = {};
  let controlCost = 0;
  assert.deepEqual(Object.keys(informed.calls).sort(), ['informed-astra', 'informed-sol']);
  for (const [id, row] of Object.entries(informed.calls)) {
    assert.equal(id, 'informed-' + row.who);
    assert.equal(row.id, id);
    assert.equal(row.disposition, 'complete');
    for (const n of [row.inputTokens, row.outputTokens, row.costMicros]) assert.ok(Number.isSafeInteger(n) && n > 0);
    controlCost += row.costMicros;
    controls[id] = gate(row, checks, true);
  }
  assert.equal(controlCost, informed.costMicros);

  // Finish every public selection before accessing the updated tests or reference.
  const held = {...panels,
    options: optionsPanel(compatibilityInputs).cases,
    fresh: optionsPanel(['000.17.09', '=v10.21.32-rc.07+night', '5.2.7alpha.3+test.9',
      '27.4.1+exp.sha', '0.0.1-2.A', '1']).cases};
  const inputs = Object.values(held).flat();
  const target = targetFor(inputs);
  assert.equal(target.length, inputs.length);
  const selected = Object.fromEntries(Object.entries(arms).map(([key, a]) => [key, a.row]));
  const artifacts = {sol, astra, precise, ...selected, ...informed.calls};
  const results = {};
  const evaluated = new Map();
  for (const [key, row] of Object.entries(artifacts)) {
    const hash = row.hashes[file];
    const cacheKey = JSON.stringify(Object.entries(row.hashes).sort());
    if (!evaluated.has(cacheKey)) {
      const run = grade(row, inputs);
      assert.equal(run.observed.length, target.length);
      const bits = run.observed.map((v, i) => Number(v === target[i])).join('');
      evaluated.set(cacheKey, {bits, suites: run.suites});
    }
    const {bits, suites} = evaluated.get(cacheKey);
    let offset = 0;
    const scores = {};
    for (const [name, cases] of Object.entries(held)) {
      const slice = bits.slice(offset, offset + cases.length);
      scores[name] = {matched: slice.split('1').length - 1, total: slice.length, sha256: digest(slice)};
      offset += cases.length;
    }
    results[key] = {hash, scores, suites};
  }
  const policies = Object.fromEntries(Object.entries(arms).map(([name, {attempts, qualified}]) => [name, {
    attempts, qualified, fullCostMicros: sol.costMicros + precise.costMicros + (name === 'self-donor' ? 0 : astra.costMicros),
  }]));
  const record = {policies, controls, results};
  assert.deepEqual(record, JSON.parse(readFileSync(new URL('./results.json', import.meta.url))));
  console.log('truncate: donor selection and the two informed solo controls matched all recorded verdicts.');
}
