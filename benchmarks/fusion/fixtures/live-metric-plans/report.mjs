import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { factsFor, grade } from '../live-draft-repair/cases.mjs';
import { rankMetricRows } from '../../../../scripts/fusion-ranked-metric.mjs';
import { taskSet } from './tasks.mjs';

const [studyFile,cars] = process.argv.slice(2);
if (!studyFile || !cars) throw new Error('Usage: report.mjs observations.json cars.json');
const study = JSON.parse(await readFile(studyFile,'utf8'));
const {items}=await taskSet(cars);
assert.deepEqual(study.results.map(x=>x.id),items.map(x=>x.id));
const names=['llama','qwen'];
const groups={};
for(const [label,start] of [['explicit',0],['transfer',16]]){
  const counts={ direct:{llama:0,qwen:0}, compiled:{llama:0,qwen:0}, agreements:0, correctAgreements:0 };
  for(const item of items.slice(start,start+16)){
    const row=study.results[item.id];
    assert.equal(row.metric,item.metric);
    for(const name of names){
      const direct=row.direct[name];
      assert.equal(direct.facts,factsFor(direct.rows,item).facts);
      assert.equal(direct.joint,direct.facts && direct.format);
      counts.direct[name]+=Number(direct.joint);
      const p=study.plans[name][item.metric];
      const picks=p.status==='ready' ? rankMetricRows(p.plan,item.rows,3).map(r=>[r.id,r.score.toFixed(1)]) : [];
      assert.deepEqual(row.compiled[name].text,picks);
      const correct=grade({text:picks.map(r=>r.join(' | ')).join('\n'),done:'stop'},item).joint;
      assert.equal(correct,row.compiled[name].correct);
      counts.compiled[name]+=Number(correct);
    }
    const {llama,qwen}=row.compiled;
    assert.equal(row.agreed,llama.text.length===3 && JSON.stringify(llama.text)===JSON.stringify(qwen.text));
    counts.agreements+=Number(row.agreed);
    counts.correctAgreements+=Number(row.agreed && llama.correct);
  }
  groups[label]=counts;
}
assert.equal(study.receipts.length,52);
assert.equal(new Set(study.receipts.map(r=>r.key)).size,52);
const costs={};
for(const name of names){
  for(const [part,start,end,stage] of [['explicitPlans',0,4,'plan'],['transferPlans',4,8,'plan'],['unsupported',8,10,'plan'],['transferDirect',16,32,'direct']]){
    const records=study.receipts.filter(r=>r.model===name && r.stage===stage && r.id>=start && r.id<end);
    assert.deepEqual(records.map(r=>r.id),Array.from({length:end-start},(_,i)=>start+i));
    costs[name+'_'+part]={calls:records.length,tokens:records.reduce((n,r)=>n+r.input+r.output,0)};
  }
}
console.log(JSON.stringify({groups,costs,unsupported:Object.fromEntries(names.map(name=>[name,study.plans[name].slice(8).map(p=>p.status)]))},null,2));
