import {partnerDraws} from './ordered-draws.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {choosePair} from './example-replay.mjs';

const families = ['gpt4o','claude','v3','r1'];
const strata = ['allPass','nonePass','partialPass'];
const stats = () => ({mass: 0, solved: 0, direct: 0, calls: 0, accepted: 0, ceiling: 0});
const unit = 900;
const round = fraction => Number(fraction.toFixed(6));

function joined(panel, filename) {
  const rows = name => readFileSync(new URL(name, import.meta.url), 'utf8').trimEnd().split('\n').map(s => JSON.parse(s));
  const shared = rows('./example-observations.jsonl').filter(r => r.panel === panel);
  const added = rows(filename);
  assert.equal(shared.length, 40);
  assert.equal(added.length, shared.length);
  assert.equal(new Set(shared.map(r => r.id)).size, shared.length);
  return shared.map((r,i) => {
    const b = added[i];
    assert.deepEqual([b.id,b.examples,b.panel], [r.id,r.examples,panel]);
    assert.deepEqual(Object.keys(b.models), ['v3','r1']);
    const models = {...r.models, ...b.models};
    for (const family of families) {
      assert.equal(models[family].length, 10);
      for (const d of models[family]) {
        assert.equal(typeof d.full, 'boolean');
        assert.equal(d.checks.length, r.examples);
        assert.ok(d.checks.every(v => ['pass','wrong','error','timeout'].includes(v)));
      }
    }
    return {...r, models};
  });
}

async function distribution(models, anchor, retry, cache) {
  const bins = Object.fromEntries(strata.map(s => [s,stats()]));
  const weight = anchor === retry ? 10 : 9;
  for (const [i,a] of models[anchor].entries()) {
    const passes = a.checks.filter(c => c === 'pass').length;
    const s = bins[passes === a.checks.length ? 'allPass' : passes === 0 ? 'nonePass' : 'partialPass'];
    for (const b of partnerDraws(models, anchor, retry, i)) {
      const decision = await choosePair(a.checks, b.checks, cache);
      s.mass += weight;
      s.direct += weight * a.full;
      s.solved += weight * (decision.replace ? b.full : a.full);
      s.accepted += weight * decision.replace;
      s.calls += weight * decision.calls;
      s.ceiling += weight * (a.full || b.full);
    }
  }
  assert.equal(strata.reduce((sum,k) => sum + bins[k].mass, 0), unit);
  return bins;
}

async function evaluate(rows, anchor, includeSelf) {
  const cache = new Map(), meter = [];
  for (const {id, models} of rows) {
    const fallback = {}, self = {};
    for (const family of families) {
      fallback[family] = await distribution(models,anchor,family,cache);
      if (includeSelf) self[family] = family === anchor ? fallback[anchor] : await distribution(models,family,family,cache);
    }
    meter.push({id, fallback, self});
  }
  return meter;
}

export async function calibrate(rows, anchor = 'gpt4o') {
  const order = [anchor, ...families.filter(f => f !== anchor)];
  const meter = await evaluate(rows,anchor,false);
  function rank(groups) {
    const scores = {};
    for (const family of families) {
      scores[family] = meter.reduce((sum,t) => sum + groups.reduce((n,g) => n + t.fallback[family][g].solved, 0),0);
    }
    const best = order.reduce((a,b) => scores[b] > scores[a] ? b : a);
    return {best, scores};
  }
  const global = rank(strata);
  const choices = {allPass: global.best}, support = {}, strataScores = {};
  for (const g of ['nonePass','partialPass']) {
    const local = rank([g]);
    support[g] = meter.filter(t => t.fallback[anchor][g].mass > 0).length;
    choices[g] = support[g] < 5 ? global.best : local.best;
    strataScores[g] = local.scores;
  }
  return {anchor, trainingTasks: rows.length, unitPerTask: unit, global, choices, support, strataScores};
}

function totals(records, select) {
  const total = stats(), perTask = {};
  for (const row of records) {
    let solved = 0;
    for (const g of strata) {
      const values = select(row,g);
      for (const k of Object.keys(total)) total[k] += values[k];
      solved += values.solved;
    }
    perTask[row.id] = solved;
  }
  assert.equal(total.mass, records.length * unit);
  const means = Object.fromEntries(Object.entries(total).filter(([k]) => k !== 'mass').map(([k,v]) => [k,round(v / total.mass)]));
  return {means, perTask};
}

export async function score(rows, fit) {
  const anchor = fit.anchor;
  const meter = await evaluate(rows,anchor,true);
  const same = {}, partners = {};
  for (const family of families) {
    same[family] = totals(meter, (t,g) => t.self[family][g]).means;
    partners[family] = totals(meter, (t,g) => t.fallback[family][g]).means;
  }
  const repeat = totals(meter, (t,g) => t.fallback[anchor][g]);
  const chosen = {};
  for (const [name, get] of Object.entries({global: () => fit.global.best, byCheck: g => fit.choices[g]})) {
    const {means, perTask} = totals(meter,(t,g) => t.fallback[get(g)][g]);
    const wins = [], losses = [];
    for (const [id,n] of Object.entries(perTask)) {
      if (n > repeat.perTask[id]) wins.push(id);
      if (n < repeat.perTask[id]) losses.push(id);
    }
    assert.equal(means.calls, repeat.means.calls);
    chosen[name] = {...means, wins, losses};
  }
  return {tasks: rows.length, anchor, same, fixedFallbacks: partners, chosen};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const action = process.argv[2];
  assert.ok(['fit','score'].includes(action) && process.argv.length === 3);
  const train = joined('original','./large-calibration.jsonl');
  const fit = {};
  for (const anchor of ['gpt4o','r1']) fit[anchor] = await calibrate(train,anchor);
  if (action === 'fit') console.log(JSON.stringify(fit,null,2));
  else {
    assert.deepEqual(fit,JSON.parse(readFileSync(new URL('./partner-fit.json',import.meta.url),'utf8')));
    const held = joined('disjoint','./large-transfer.jsonl');
    assert.equal(new Set([...train,...held].map(r => r.id)).size, 80);
    const out = {};
    for (const [anchor, policy] of Object.entries(fit)) out[anchor] = await score(held,policy);
    console.log(JSON.stringify(out,null,2));
  }
}
