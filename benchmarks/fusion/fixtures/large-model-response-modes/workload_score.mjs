import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addRoute, compareAnswers } from './peer_metrics.mjs';
import { pinnedJson } from './live_store.mjs';
import { classify, collect, keysPin } from './workload_vote.mjs';

function workers(item) {
  const declared = { commonsense_qa: 'qwen', hellaswag: 'llama' }[item.task];
  assert.ok(declared);
  return { qwen: 'qwen', llama: 'llama', declared, neutral: classify(item.stem) ?? 'qwen',
    native: classify(item.nativeStem) ?? 'qwen' };
}

function comparisons(pairs) {
  for (const p of Object.values(pairs)) {
    const n = p.rescued + p.lost, limit = Math.min(p.rescued, p.lost);
    let mass = 2 ** -n, sum = mass;
    for (let i = 1; i <= limit; i++) {
      mass *= (n - i + 1) / i;
      sum += mass;
    }
    p.exactP = Number(Math.min(1, 2 * sum).toPrecision(5));
  }
  return pairs;
}

function grade(items, rows, keys, layout) {
  const routes = {}, pairs = {}, elapsed = {}, coverage = {};
  let oracleCorrect = 0;
  for (const item of items) {
    const row = rows.get(item.id)[layout], gold = keys[item.id];
    const selected = workers(item);
    oracleCorrect += Number(row.qwen.answer === gold || row.llama.answer === gold);
    for (const [name, model] of Object.entries(selected)) {
      const ballot = row[model];
      addRoute(routes, name, [ballot], gold);
      (elapsed[name] ??= []).push(ballot.elapsedMs);
      if (name === 'native' || name === 'neutral') {
        const known = classify(name === 'native' ? item.nativeStem : item.stem);
        const counts = coverage[name] ??= { qwen: 0, llama: 0, fallbackQwen: 0, fallbackTokens: 0 };
        counts[known ?? 'fallbackQwen']++;
        if (known === null) counts.fallbackTokens += ballot.usage.prompt + ballot.usage.completion;
      }
    }
    for (const name of ['declared', 'native', 'neutral']) {
      for (const base of ['qwen', 'llama']) {
        compareAnswers(pairs, name + '_vs_' + base, row[selected[name]].answer, row[base].answer, gold);
      }
    }
  }
  for (const [name, sample] of Object.entries(elapsed)) {
    sample.sort((a, b) => a - b);
    routes[name].p50CallMs = sample[Math.ceil(sample.length * 0.5) - 1];
    routes[name].p95CallMs = sample[Math.ceil(sample.length * 0.95) - 1];
  }
  return { routes, coverage, pairs: comparisons(pairs), oracleCorrect };
}

function fillMissing(items, rows, keys) {
  const routes = {}, pairs = {};
  for (const item of items) {
    const selected = workers(item), row = rows.get(item.id).original;
    for (const name of ['qwen', 'llama', 'declared']) {
      const model = selected[name], lead = row[model];
      const called = lead.answer === null ? [lead, row[model === 'qwen' ? 'llama' : 'qwen']] : [lead];
      const answer = addRoute(routes, name, called, keys[item.id]);
      compareAnswers(pairs, name, answer, lead.answer, keys[item.id]);
    }
  }
  return { routes, pairs: comparisons(pairs) };
}

function stability(items, rows, keys) {
  const routes = {}, pairs = {};
  for (const item of items) {
    const { original, rotated } = rows.get(item.id), gold = keys[item.id];
    const selected = workers(item), first = selected.declared, other = first === 'qwen' ? 'llama' : 'qwen';
    for (const [name, model] of Object.entries(selected)) {
      compareAnswers(pairs, name + '_rotated_vs_original', rotated[model].answer, original[model].answer, gold);
    }
    const a = original[first], b = rotated[first], witness = original[other];
    const calls = [a, b];
    let answer = a.answer;
    if (a.answer !== b.answer) {
      calls.push(witness);
      if (b.answer !== null && witness.answer === b.answer) answer = b.answer;
    }
    addRoute(routes, 'witnessConfirmed', calls, gold, answer);
    compareAnswers(pairs, 'witness_vs_original', answer, a.answer, gold);
  }
  return { routes, pairs: comparisons(pairs) };
}

export function score(items, rows, keys) {
  assert.deepEqual(Object.keys(keys).sort(), items.map(r => r.id).sort());
  const report = {};
  for (const item of items) assert.ok(item.choices.includes(keys[item.id]));
  for (const name of ['all', 'commonsense_qa', 'hellaswag']) {
    const full = items.filter(item => name === 'all' || item.task === name);
    const paired = full.filter(item => item.shift !== 0);
    report[name] = { original: grade(full, rows, keys, 'original'), pairedOriginal: grade(paired, rows, keys, 'original'),
      pairedRotated: grade(paired, rows, keys, 'rotated'), stability: stability(paired, rows, keys),
      missingOutputSupplement: fillMissing(full, rows, keys) };
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('usage: node workload_score.mjs RUN_DIRECTORY');
  const folder = process.argv[2];
  const { items, rows, binding } = await collect(folder, false);
  const keys = await pinnedJson(join(folder, 'keys.json'), keysPin);
  const costs = { calls: 0, tokens: 0, invalid: 0, abstentions: 0 };
  for (const row of rows.values()) for (const view of Object.values(row)) for (const r of Object.values(view)) {
    costs.calls++;
    costs.tokens += r.usage.prompt + r.usage.completion;
    costs.invalid += Number(r.status !== 'complete');
    costs.abstentions += Number(r.answer === null);
  }
  assert.equal(costs.calls, 768);
  console.log(JSON.stringify({ binding, keys: keysPin, acquisition: costs, cohorts: score(items, rows, keys) }, null, 2));
}
