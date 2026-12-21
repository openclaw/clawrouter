import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { catalogRows, grade, hash } from '../live-draft-repair/cases.mjs';
import { rankMetricAgreement, rankMetricRows } from '../../../../scripts/fusion-ranked-metric.mjs';
import { columns, taskSet } from './tasks.mjs';
import { requestUnitComparison } from './unit-request.mjs';
import { native, nativeBatch } from './native-batch.mjs';

const [mode,source,location]=process.argv.slice(2);
if (!source || !location || !['acquire','score','report'].includes(mode)) throw new Error('Usage: unit-operands.mjs acquire|score|report cars.json private-run-or-public-result');
const legacy=JSON.parse(await readFile(new URL('./observations.json',import.meta.url),'utf8'));
const {items,instructions}=await taskSet(source);
const all=await catalogRows(source);
const fresh=[
  ['Find the cars that use the fewest US gallons on a 240-mile delivery run, smallest consumption first.', r=>240/r.mpg,1],
  ['Rank by curb weight in US short tons, lightest first.', r=>r.lb/2000,1],
  ['Rank by cylinders per liter of engine displacement, highest first. One liter is 61.0237 cubic inches.', r=>61.0237*r.cyl/r.cu_in,-1],
  ['Rank by engine power in horsepower, most powerful first.', r=>r.hp,-1],
];
instructions.push(...fresh.map(([s])=>s));
for(let id=32;id<48;id++){
  const group=all.slice(id*7,id*7+7);
  const [,measure,sign]=fresh[id%4];
  const expected=group.map(r=>({id:r.id,number:measure(r)})).sort((a,b)=>sign*(a.number-b.number)||a.id.localeCompare(b.id)).slice(0,3);
  items.push({id,metric:10+id%4,expected, rows:group.map(r=>({id:r.id,values:Object.fromEntries(Object.keys(columns).map(k=>[k,r[k]]))}))});
}
assert.equal(new Set(items.flatMap(x=>x.rows.map(r=>r.id))).size,336);
const chat=(content,done='stop')=>({choices:[{finish_reason:done,message:{role:'assistant',content}}]});
const queue=[];
async function interpret(name,id,unitOperand,complete){
  return requestUnitComparison({model:models[name].tag,instruction:instructions[id],columns,unitOperand,complete});
}
for(const [name,model] of Object.entries(models)){
  for(const [id] of instructions.entries()){
    for(const encoding of ['null','one']){
      await interpret(name,id,encoding,body=>{
        const request=native(model,body,144);
        if(id<10 && encoding==='null'){
          const receipt=legacy.receipts.find(r=>r.model===name && r.stage==='plan' && r.id===id);
          assert.equal(receipt.key,hash(request),'legacy request drift');
        } else queue.push({name,id,stage:encoding,request});
        return chat('{"plan":null}');
      });
    }
  }
}
let study;
if(mode==='report') study=JSON.parse(await readFile(location,'utf8'));
else {
  const batch=await nativeBatch(mode,location,queue,36);
  if(batch){
    const plans={};
    for(const name of Object.keys(models)){
      plans[name]={null:[...legacy.plans[name]],one:[]};
    }
    const receipts=[];
    for(const [i,{name,id,stage}] of queue.entries()){
      const r=batch.records[i];
      plans[name][stage][id]=await interpret(name,id,stage,body=>{
        assert.equal(hash(native(models[name],body,144)),r.key);
        return chat(r.text,r.done);
      });
      const {text,...metadata}=r;
      receipts.push({...metadata,model:name,id,stage,outputHash:hash(text)});
    }
    study={seal:batch.sealed,originalSeal:legacy.seal,plans,receipts};
    console.log('{\n  "seal": '+JSON.stringify(study.seal)+',\n  "originalSeal": '+JSON.stringify(study.originalSeal)
      +',\n  "plans": '+JSON.stringify(plans)+',\n  "receipts": [\n'+receipts.map(r=>'    '+JSON.stringify(r)).join(',\n')+'\n  ]\n}');
  }
}
if(study){
  assert.equal(study.originalSeal,legacy.seal);
  assert.equal(study.receipts.length,queue.length);
  for(const [i,e] of queue.entries())assert.equal(study.receipts[i].key,hash(e.request));
  const summaries={};
  for(const encoding of ['null','one']){
    const out=[];
    for(const item of items){
      const planResults=Object.keys(models).map(name=>study.plans[name][encoding][item.metric]);
      const singles=planResults.map(p=>{
        if(p.status!=='ready')return false;
        const text=rankMetricRows(p.plan,item.rows,3).map(r=>r.id+' | '+r.score.toFixed(1)).join('\n');
        return grade({text,done:'stop'},item).joint;
      });
      const pair=rankMetricAgreement(planResults,item.rows,3,1);
      out.push({id:item.id,metric:item.metric,llama:singles[0],qwen:singles[1],agreed:pair.status==='agreed',correctAgreement:pair.status==='agreed' && singles[0]});
    }
    const summarize=rows=>Object.fromEntries(['llama','qwen','agreed','correctAgreement'].map(key=>[key,rows.filter(r=>r[key]).length]));
    summaries[encoding]={original:summarize(out.slice(0,16)),transfer:summarize(out.slice(16,32)),fresh:summarize(out.slice(32)),
      byInstruction:[0,1,2,3,4,5,6,7,10,11,12,13].map(id=>[id,summarize(out.filter(r=>r.metric===id))]),
      unsupported:Object.fromEntries(Object.keys(models).map(n=>[n,study.plans[n][encoding].slice(8,10).map(p=>p.status)]))};
  }
  if(mode==='report')console.log(JSON.stringify(summaries,null,2));
}
