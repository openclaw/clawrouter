import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { grade, hash, observedRows } from '../live-draft-repair/cases.mjs';
import { rankMetricAgreement, rankMetricRows, requestMetricPlan } from '../../../../scripts/fusion-ranked-metric.mjs';
import { native, nativeBatch } from './native-batch.mjs';
import { columns, taskSet } from './tasks.mjs';

const [mode, cars, dest, previous] = process.argv.slice(2);
if (!cars || !dest || !['acquire','score'].includes(mode) || (mode === 'score' && !previous)) {
  throw new Error('Usage: experiment.mjs acquire|score cars.json private-run [prior-observations.json]');
}
const {items,instructions}=await taskSet(cars);
const queue=[];
const chat=(text,done='stop')=>({choices:[{finish_reason:done,message:{role:'assistant',content:text}}]});
for(const [name,model] of Object.entries(models)){
  for(const [id,instruction] of instructions.entries()){
    await requestMetricPlan({model:model.tag,instruction,columns,complete(body){
      queue.push({name,stage:'plan',id,request:native(model,body,144)});
      return chat('{"plan":null}');
    }});
  }
  for(const item of items.slice(16)) queue.push({name,stage:'direct',id:item.id,
    request:native(model,{messages:[{role:'user',content:item.request}]},144)});
}
const batch = await nativeBatch(mode,dest,queue,52);
if (batch) {
  const {records,sealed} = batch;
  const prior=JSON.parse(await readFile(previous,'utf8')), priorLedger=new Map(prior.receipts.map(r=>[r.key,r]));
  const plans={llama:[],qwen:[]}, direct={llama:[],qwen:[]};
  const receipts=records.map(({text,...r},i)=>({...r,outputHash:hash(text),model:queue[i].name,stage:queue[i].stage,id:queue[i].id}));
  for(const [i,{name,stage,id}] of queue.entries()){
    const r=records[i];
    if(stage==='plan'){
      plans[name][id]=await requestMetricPlan({model:models[name].tag,instruction:instructions[id],columns,
        complete(body){assert.equal(hash(native(models[name],body,144)),r.key);return chat(r.text,r.done);}});
    } else {
      direct[name][id]={...grade(r,items[id]),rows:observedRows(r),key:r.key};
    }
  }
  const outcomes=[];
  for(const item of items){
    const result={id:item.id,metric:item.metric,compiled:{},direct:{}};
    for(const [name,model] of Object.entries(models)){
      const p=plans[name][item.metric];
      const rows=p.status==='ready' ? rankMetricRows(p.plan,item.rows,3) : [];
      const text=rows.map(r=>r.id+' | '+r.score.toFixed(1)).join('\n');
      result.compiled[name]={text:rows.map(r=>[r.id,r.score.toFixed(1)]),correct:grade({text,done:'stop'},item).joint};
      if(item.id>=16) result.direct[name]=direct[name][item.id];
      else {
        const old=prior.results[item.id][name==='llama'?'draft':'soloQwen'];
        const [key]=old.reads, receipt=priorLedger.get(key);
        assert.equal(key,hash(native(model,{messages:[{role:'user',content:item.request}]},144)));
        assert.equal(receipt.digest,model.digest);
        result.direct[name]={joint:old.joint,format:old.format,facts:old.facts,rows:old.rows,key};
      }
    }
    const a=result.compiled.llama,b=result.compiled.qwen;
    const paired = rankMetricAgreement([plans.llama[item.metric],plans.qwen[item.metric]],item.rows,3,1);
    result.agreed = paired.status === 'agreed';
    if (result.agreed) assert.deepEqual(paired.rows.map(r=>[r.id,r.value]),a.text);
    if(result.agreed) assert.equal(a.correct,b.correct);
    outcomes.push(result);
  }
  const entries=v=>v.map(x=>'    '+JSON.stringify(x)).join(',\n');
  console.log('{\n  "seal": '+JSON.stringify(sealed)+',\n  "priorSeal": '+JSON.stringify(prior.receiptSeal)+',\n  "plans": '+JSON.stringify(plans)
    +',\n  "results": [\n'+entries(outcomes)+'\n  ],\n  "receipts": [\n'+entries(receipts)+'\n  ]\n}');
}
