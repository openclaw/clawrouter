import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { vote } from './behavior-replay.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const rows = (name) => read(name).trimEnd().split('\n').map((line) => JSON.parse(line));
const json = (name) => JSON.parse(read(name));
const families = ['r1', 'claude'];
const metrics = ['full', 'rescued', 'regressed', 'scheduledCalls', 'earlyCalls'];
const round = (v) => Number(v.toFixed(7));

export function trigger(trace, cutoff) {
  if (trace.decisions === null || trace.checks.some((s) => s !== 'pass')) return true;
  const total = 2 * trace.decisions;
  const unseen = total - trace.covered;
  assert.ok(
    Number.isSafeInteger(total) && total >= 0 && Number.isSafeInteger(unseen) && unseen >= 0 &&
      unseen <= total,
  );
  return unseen > 0 && unseen * cutoff.denominator >= total * cutoff.numerator;
}

export function verifyCoverage(observed, reference) {
  assert.equal(observed.length, reference.length);
  for (const [i, { id, draws }] of observed.entries()) {
    assert.equal(id, reference[i].id);
    const grade = reference[i].models.r1;
    assert.equal(draws.length, 10);
    assert.equal(grade.length, 10);
    for (const [j, d] of draws.entries()) {
      assert.match(d.codeSha256, /^[0-9a-f]{64}$/);
      if (d.decisions === null) {
        assert.equal(d.covered, null);
        assert.equal(d.checks, null);
        continue;
      }
      assert.deepEqual(
        d.checks,
        grade[j].checks,
        'instrumentation changed the public grade for ' + id + '/' + j,
      );
    }
  }
}

function entry(row, signature, model) {
  const draws = row.models[model];
  assert.equal(draws.length, 10);
  assert.equal(signature.models[model].length, draws.length);
  return draws.map((d, i) => {
    const sig = signature.models[model][i];
    assert.ok(typeof d.full === 'boolean' && (sig === null || /^[0-9a-f]{64}$/.test(sig)));
    return { full: d.full, sig: d.checks.every((v) => v === 'pass') ? sig : null };
  });
}

function empty() {
  return Object.fromEntries(metrics.map((k) => [k, 0]));
}

// Gating precedes both peer draws. Uniform review has exactly the same expected budget within each problem.
export function evaluateTask(lead, peer, gated, sameFamily) {
  const rate = gated.filter(Boolean).length / gated.length;
  const policies = Object.fromEntries(['direct', 'coverage', 'random', 'always'].map((k) => [k, empty()]));
  let triples = 0;
  for (const [i, first] of lead.entries()) {
    let outcomes = 0, rescued = 0, regressed = 0, extraCalls = 0;
    for (const [j, second] of peer.entries()) {
      if (sameFamily && i === j) continue;
      for (const [k, third] of lead.entries()) {
        if (k === i || (sameFamily && j === k)) continue;
        const decision = vote(first.sig, second.sig, third.sig);
        const solved = (decision.index === 0 ? first : third).full;
        outcomes++;
        rescued += Number(!first.full && solved);
        regressed += Number(first.full && !solved);
        extraCalls += decision.calls - 1;
      }
    }
    triples += outcomes;
    const directSolves = first.full ? outcomes : 0;
    const reviewRates = { direct: 0, coverage: Number(gated[i]), random: rate, always: 1 };
    for (const [name, probability] of Object.entries(reviewRates)) {
      const acc = policies[name];
      acc.full += directSolves + probability * (rescued - regressed);
      acc.rescued += probability * rescued;
      acc.regressed += probability * regressed;
      acc.scheduledCalls += outcomes * (1 + 2 * probability);
      acc.earlyCalls += outcomes + probability * extraCalls;
    }
  }
  assert.equal(triples, sameFamily ? 720 : 900);
  for (const policy of Object.values(policies)) for (const field of metrics) policy[field] /= triples;
  assert.ok(Math.abs(policies.coverage.scheduledCalls - policies.random.scheduledCalls) < 1e-9);
  return policies;
}

export function run(panel, cutoff) {
  const trace = json('branch-' + panel + '.json');
  assert.equal(trace.panel, panel);
  const confirmation = panel === 'confirmation';
  const large = rows(confirmation ? 'confirmation-grades.jsonl' : 'large-transfer.jsonl');
  const base = confirmation ? large : rows('example-observations.jsonl').filter((r) => r.panel === panel);
  const sig = rows(confirmation ? 'confirmation-signatures.jsonl' : 'signatures.jsonl');
  verifyCoverage(trace.rows, large);
  const results = {}, perTask = {};
  let sent = 0, failures = 0, flaggedFailures = 0, missingTraces = 0;
  assert.equal(trace.rows.length, confirmation ? 32 : 40);
  for (const [i, { id, draws }] of trace.rows.entries()) {
    assert.equal(id, sig[i].id);
    assert.equal(id, base[i].id);
    const lead = entry(large[i], sig[i], 'r1'), gated = draws.map((d) => trigger(d, cutoff));
    sent += gated.filter(Boolean).length;
    missingTraces += draws.filter((d) => d.decisions === null).length;
    failures += lead.filter((s) => !s.full).length;
    flaggedFailures += lead.filter((s, j) => !s.full && gated[j]).length;
    perTask[id] = {};
    for (const family of families) {
      const peer = family === 'r1' ? lead : entry(base[i], sig[i], family);
      const task = evaluateTask(lead, peer, gated, family === 'r1');
      results[family] ??= {};
      for (const [policy, stats] of Object.entries(task)) {
        const sum = results[family][policy] ??= empty();
        for (const field of metrics) sum[field] += stats[field] / trace.rows.length;
      }
      perTask[id][family] = round(task.coverage.full - task.random.full);
    }
  }
  for (const policies of Object.values(results)) {
    for (const stats of Object.values(policies)) {
      for (const k of metrics) stats[k] = round(stats[k]);
    }
  }
  return {
    tasks: trace.rows.length,
    anchors: trace.rows.length * 10,
    sent,
    failures,
    flaggedFailures,
    missingTraces,
    results,
    perTask,
  };
}

export function report() {
  const training = json('branch-original.json');
  assert.equal(training.panel, 'original');
  verifyCoverage(training.rows, rows('large-calibration.jsonl'));
  const trainingIds = new Set(training.rows.map((r) => r.id));
  assert.equal(trainingIds.size, 40);
  const cutoff = training.cutoff;
  const disjoint = run('disjoint', cutoff), confirmation = run('confirmation', cutoff);
  assert.equal(
    new Set([...trainingIds, ...Object.keys(disjoint.perTask), ...Object.keys(confirmation.perTask)]).size,
    112,
  );
  return { cutoff, disjoint, confirmation };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(report(), null, 2));
}
