import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runAgreementCascade} from '../../../../scripts/fusion-agreement-cascade.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').trimEnd().split('\n').map(s => JSON.parse(s));
const decisions = new Map();
async function comparePolicies(signatures) {
  const symbols = new Map();
  const values = signatures.map(s => {
    if (s === null) return null;
    if (!symbols.has(s)) symbols.set(s,symbols.size);
    return symbols.get(s);
  });
  const key = JSON.stringify(values);
  if (decisions.has(key)) return decisions.get(key);
  const result = {};
  for (const policy of ['fallback','corroborated']) {
    const sig = Object.fromEntries(['draft','peer','fallback'].map((p,i) => [p,values[i]]));
    const r = await runAgreementCascade({draftModel:'r1',peerModel:'claude',fallbackModel:'r1',selectionPolicy:policy,
      expectedTests:1,expectedComparisons:1,
      invokeAndVerify:({phase}) => ({artifact:phase,tests:{valid:true,assertions:1,passed:sig[phase] !== null},costMicros:1}),
      compare:({first,second}) => ({valid:true,compared:1,mismatches:Number(sig[first] !== sig[second]),agreed:sig[first] === sig[second]})});
    assert.equal(r.costMicros,r.steps.length);
    result[policy] = {selected:r.artifact, calls:r.steps.length, peer:r.steps.some(s=>s.phase==='peer'), fallback:r.steps.some(s=>s.phase==='fallback')};
  }
  decisions.set(key,result);
  return result;
}

async function qualify(base,larger,signatures) {
  const total = {tasks:base.length,triples:0,defaultCorrect:0,corroboratedCorrect:0,defaultCalls:0,corroboratedCalls:0,
    defaultPeer:0,corroboratedPeer:0,defaultFallback:0,corroboratedFallback:0,
    fewerCalls:0,moreCalls:0,betterFullVerdict:0,worseFullVerdict:0};
  assert.equal(larger.length,base.length);
  assert.equal(signatures.length,base.length);
  for (const [t,row] of base.entries()) {
    assert.equal(row.id,larger[t].id);
    assert.equal(row.id,signatures[t].id);
    const draws = family => (family==='r1'?larger[t]:row).models[family].map((d,j) => ({
      full:d.full, signature:d.checks.every(c=>c==='pass') ? signatures[t].models[family][j] : null,
    }));
    const rs = draws('r1'), cs = draws('claude');
    for (const [i,draft] of rs.entries()) for (const peer of cs) for (const [k,fallback] of rs.entries()) {
      if (i===k) continue;
      const winners = {draft,peer,fallback};
      const p = await comparePolicies([draft.signature,peer.signature,fallback.signature]);
      const a = winners[p.fallback.selected].full, b = winners[p.corroborated.selected].full;
      total.triples++;
      total.defaultCorrect += Number(a);
      total.corroboratedCorrect += Number(b);
      total.defaultCalls += p.fallback.calls;
      total.corroboratedCalls += p.corroborated.calls;
      total.defaultPeer += Number(p.fallback.peer);
      total.corroboratedPeer += Number(p.corroborated.peer);
      total.defaultFallback += Number(p.fallback.fallback);
      total.corroboratedFallback += Number(p.corroborated.fallback);
      total.fewerCalls += Number(p.corroborated.calls < p.fallback.calls);
      total.moreCalls += Number(p.corroborated.calls > p.fallback.calls);
      total.betterFullVerdict += Number(b && !a);
      total.worseFullVerdict += Number(a && !b);
    }
  }
  assert.equal(total.triples,900*base.length);
  return total;
}

const first = read('./example-observations.jsonl').filter(r=>r.panel==='disjoint');
const fresh = read('./confirmation-grades.jsonl');
const original = await qualify(first,read('./large-transfer.jsonl'),read('./signatures.jsonl'));
const transfer = await qualify(fresh,fresh,read('./confirmation-signatures.jsonl'));
console.log(JSON.stringify({original,transfer},null,2));
