import {partnerDraws} from './ordered-draws.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {runPublicCheckCascade} from '../../../../scripts/fusion-verified-workflow.mjs';
import {summarize} from './replay.mjs';

const families = ['gpt4o', 'claude'];
const statuses = new Set(['pass', 'wrong', 'error', 'timeout']);
const round = x => Number(x.toFixed(6));

function publicChecks(statuses) {
  return Object.fromEntries(statuses.map((status, index) => [String(index), status === 'pass']));
}

export async function choosePair(anchorChecks, retryChecks, cache) {
  const key = JSON.stringify([anchorChecks, retryChecks]);
  if (!cache.has(key)) {
    const decision = await runPublicCheckCascade({
      artifact: 'anchor', models: ['retry'],
      verify: ({artifact}) => publicChecks(artifact === 'anchor' ? anchorChecks : retryChecks),
      invoke: () => ({artifact: 'retry', costMicros: null}),
    });
    cache.set(key, {replace: decision.selectedAttempt === 1, calls: 1 + decision.steps.length});
  }
  return cache.get(key);
}

export async function evaluatePairs(models, anchor, second, cache) {
  let accepted = 0, solved = 0, ceiling = 0, calls = 0, pairs = 0;
  for (const [i, a] of models[anchor].entries()) {
    for (const b of partnerDraws(models, anchor, second, i)) {
      const decision = await choosePair(a.checks, b.checks, cache);
      pairs++;
      solved += Number((decision.replace ? b : a).full);
      accepted += Number(decision.replace);
      ceiling += Number(a.full || b.full);
      calls += decision.calls;
    }
  }
  return {solved: solved / pairs, accepted: accepted / pairs, ceiling: ceiling / pairs, calls: calls / pairs};
}

export async function compareExamples(rows) {
  const firstRows = rows.map(({id, examples, models}) => {
    assert.ok(Number.isInteger(examples) && examples >= 2);
    const projection = {};
    for (const family of families) {
      assert.equal(models[family].length, 10);
      projection[family] = models[family].map(d => {
        assert.equal(d.checks.length, examples);
        assert.ok(d.checks.every(v => statuses.has(v)));
        return {full: d.full, example: d.checks[0]};
      });
    }
    return {id, models: projection};
  });
  const first = await summarize(firstRows);
  const result = {tasks: rows.length, first, all: {}};
  const cache = new Map();
  for (const anchor of families) {
    const peer = families.find(n => n !== anchor);
    let falseAccepts = 0, falseRejects = 0, firstTriggers = 0, allTriggers = 0, fullPasses = 0;
    const wins = [], losses = [], totals = {same: {}, mixed: {}};
    for (const {id, models} of rows) {
      for (const a of models[anchor]) {
        const pass = a.checks.every(c => c === 'pass');
        firstTriggers += Number(a.checks[0] !== 'pass');
        allTriggers += Number(!pass);
        fullPasses += Number(a.full);
        falseAccepts += Number(pass && !a.full);
        falseRejects += Number(!pass && a.full);
      }
      const same = await evaluatePairs(models, anchor, anchor, cache);
      const mixed = await evaluatePairs(models, anchor, peer, cache);
      assert.ok(Math.abs(same.calls - mixed.calls) < 1e-12);
      if (mixed.solved - same.solved > 1e-12) wins.push(id);
      if (same.solved - mixed.solved > 1e-12) losses.push(id);
      for (const [arm, obj] of Object.entries({same, mixed})) {
        for (const [k, v] of Object.entries(obj)) {
          totals[arm][k] = (totals[arm][k] ?? 0) + v / rows.length;
        }
      }
    }
    const base = first[anchor];
    const direct = fullPasses / (10 * rows.length);
    const retain = allTriggers ? firstTriggers / allTriggers : 0;
    assert.ok(retain >= -1e-9 && retain <= 1 + 1e-9);
    for (const [arm, obs] of Object.entries(totals)) {
      obs.thinnedSolved = direct + retain * (obs.solved - direct);
      obs.thinnedCalls = base[arm].calls;
      obs.allTriggerFirstAcceptSolved = base[arm].solved;
      for (const [k,v] of Object.entries(obs)) obs[k] = round(v);
    }
    result.all[anchor] = {falseAccept: falseAccepts / (10 * rows.length),
      falseReject: falseRejects / (10 * rows.length), retain: round(retain), ...totals, wins, losses};
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('./example-observations.jsonl', import.meta.url);
  const rows = readFileSync(file, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line));
  const report = {};
  for (const panel of ['original','disjoint']) report[panel] = await compareExamples(rows.filter(row => row.panel === panel));
  console.log(JSON.stringify(report, null, 2));
}
