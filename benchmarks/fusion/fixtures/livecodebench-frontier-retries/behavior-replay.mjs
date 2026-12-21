import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {runAgreementCascade} from '../../../../scripts/fusion-agreement-cascade.mjs';

const policies = [
  ['r1','r1','r1'], ['r1','claude','r1'],
  ['gpt4o','gpt4o','gpt4o'], ['gpt4o','claude','r1'], ['gpt4o','r1','r1'],
];

export function vote(first,second,third) {
  if (second === null || first === second) return {index:0,calls:2};
  return {index:second === third ? 2 : 0,calls:3};
}

function pairState(a,b) {
  if (a === null) return 'missing-first';
  if (b === null) return 'missing-peer';
  return a === b ? 'agreed' : 'different';
}

async function incumbentDecisions() {
  const decisions = {};
  for (const [a,b] of [[null,'b'],['a',null],['a','a'],['a','b']]) {
    const result = await runAgreementCascade({draftModel:'first',peerModel:'second',fallbackModel:'third',
      expectedTests:1,expectedComparisons:1,
      invokeAndVerify: ({phase}) => ({artifact:phase,costMicros:0,
        tests:{valid:true,assertions:1,passed:phase === 'draft' ? a !== null : phase === 'peer' ? b !== null : true}}),
      compare: () => ({valid:true,compared:1,agreed:a === b,mismatches:a === b ? 0 : 1})});
    decisions[pairState(a,b)] = {fallback:result.artifact === 'fallback',calls:result.steps.length};
  }
  return decisions;
}

const incumbent = await incumbentDecisions();

function measure(models, families) {
  const [x,y,z] = families;
  const result = {solved:0, direct:0, third:0, shippedSolved:0, shippedCalls:0, ceiling:0, earlyCalls:0, switched:0, rescued:0, regressed:0};
  let triples = 0;
  for (const [i,a] of models[x].entries()) {
    for (const [j,b] of models[y].entries()) {
      if (x === y && i === j) continue;
      for (const [k,c] of models[z].entries()) {
        if ((z === x && k === i) || (z === y && k === j)) continue;
        triples++;
        const {index,calls} = vote(a.signature,b.signature,c.signature);
        const selected = index === 2 ? c : a;
        const previous = incumbent[pairState(a.signature,b.signature)];
        result.shippedSolved += Number((previous.fallback ? c : a).full);
        result.shippedCalls += previous.calls;
        result.solved += Number(selected.full);
        result.direct += Number(a.full);
        result.third += Number(c.full);
        result.ceiling += Number(a.full || b.full || c.full);
        result.earlyCalls += calls;
        result.switched += Number(index === 2);
        result.rescued += Number(!a.full && selected.full);
        result.regressed += Number(a.full && !selected.full);
      }
    }
  }
  const unique = new Set(families).size;
  assert.equal(triples, {1:720,2:900,3:1000}[unique]);
  return Object.fromEntries(Object.entries(result).map(([k,v]) => [k,v/triples]));
}

export function summarizeBehavior(rows) {
  const byPolicy = {};
  assert.ok(rows.length && new Set(rows.map(r => r.id)).size === rows.length);
  for (const families of policies) {
    const totals = {}, perTask = {};
    for (const {id,models} of rows) {
      const result = measure(models,families);
      perTask[id] = result.solved;
      for (const [k,v] of Object.entries(result)) totals[k] = (totals[k] ?? 0) + v;
    }
    const name = families.join('/');
    const same = byPolicy[Array(3).fill(families[0]).join('/')];
    const wins = [], losses = [];
    if (same) {
      for (const [id,v] of Object.entries(perTask)) {
        const delta = v - same.perTask[id];
        if (delta > 1e-12) wins.push(id);
        if (delta < -1e-12) losses.push(id);
      }
    }
    byPolicy[name] = {
      means: Object.fromEntries(Object.entries(totals).map(([k,v]) => [k,Number((v/rows.length).toFixed(6))])),
      wins, losses, perTask,
    };
  }
  return {tasks:rows.length, policies:Object.fromEntries(Object.entries(byPolicy).map(([name,{means,wins,losses}]) => [name,{...means,wins,losses}]))};
}

function read(name) {
  return readFileSync(new URL(name, import.meta.url), 'utf8').trimEnd().split('\n').map(s => JSON.parse(s));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const confirmation = process.argv[2] === '--confirmation';
  assert.equal(process.argv.length, confirmation ? 3 : 2);
  const base = confirmation ? read('./confirmation-grades.jsonl') : read('./example-observations.jsonl').filter(row => row.panel === 'disjoint');
  const larger = confirmation ? base : read('./large-transfer.jsonl');
  const signatures = read(confirmation ? './confirmation-signatures.jsonl' : './signatures.jsonl');
  if (confirmation) {
    const previous = new Set(read('./example-observations.jsonl').map(row => row.id));
    assert.ok(base.every(row => row.panel === 'confirmation' && !previous.has(row.id)));
  }
  const meta = {};
  assert.deepEqual([base.length, larger.length, signatures.length], Array(3).fill(confirmation ? 32 : 40));
  const rows = base.map((row,i) => {
    assert.equal(larger[i].id,row.id);
    assert.equal(signatures[i].id,row.id);
    const models = {};
    for (const m of ['gpt4o','claude','r1']) {
      const grades = (m === 'r1' ? larger[i] : row).models[m];
      const sig = signatures[i].models[m];
      assert.equal(sig.length,10);
      assert.equal(grades.length,10);
      meta[m] ??= {draws:0, complete:0, eligible:0};
      models[m] = grades.map(({checks,full},j) => {
        assert.equal(typeof full,'boolean');
        assert.equal(checks.length,row.examples);
        assert.ok(sig[j] === null || /^[0-9a-f]{64}$/.test(sig[j]));
        const valid = checks.every(v => v === 'pass') && sig[j] !== null;
        meta[m].draws++;
        meta[m].complete += Number(sig[j] !== null);
        meta[m].eligible += Number(valid);
        return {signature:valid ? sig[j] : null, full};
      });
    }
    return {id:row.id,models};
  });
  console.log(JSON.stringify({coverage:meta, ...summarizeBehavior(rows)},null,2));
}
