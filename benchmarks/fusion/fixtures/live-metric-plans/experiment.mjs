import assert from 'node:assert/strict';
import path from 'node:path';
import { appendFile, mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { grade, hash, observedRows, explicitDecline } from '../live-draft-repair/cases.mjs';
import { rankMetricAgreement, rankMetricRows, requestMetricPlan } from '../../../../scripts/fusion-ranked-metric.mjs';
import { columns, taskSet } from './tasks.mjs';

const [mode, cars, dest, previous] = process.argv.slice(2);
if (!cars || !dest || !['acquire','score'].includes(mode) || (mode === 'score' && !previous)) {
  throw new Error('Usage: experiment.mjs acquire|score cars.json private-run [prior-observations.json]');
}
const {items,instructions}=await taskSet(cars);
const queue=[];
const chat=(text,done='stop')=>({choices:[{finish_reason:done,message:{role:'assistant',content:text}}]});
function native(model,body,limit) {
  const payload={ model:model.tag, messages:body.messages, stream:false, think:false,
    options:{temperature:0,seed:20261221,num_ctx:4096,num_predict:limit},keep_alive:'2m' };
  if(body.response_format) payload.format=body.response_format.json_schema.schema;
  return payload;
}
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
const keys=queue.map(x=>hash(x.request));
assert.equal(keys.length,52);
assert.equal(new Set(keys).size,keys.length);
const file=name=>path.join(dest,name);
async function optional(name) {
  try { return await readFile(file(name),'utf8'); } catch(e){ if(e.code==='ENOENT') return null; throw e; }
}
if(mode==='acquire') await mkdir(dest,{recursive:true,mode:0o700});
const lock=mode==='acquire' ? await open(file('acquire.lock'),'wx',0o600) : null;
try {
  if(lock) await lock.writeFile(String(process.pid));
  else assert.equal(await optional('acquire.lock'),null,'acquisition still active');
  assert.equal(await optional('in-flight.json'),null,'reconcile unfinished request');
  const manifest=hash(keys);
  const saved=await optional('manifest.txt');
  if(saved!==null) assert.equal(saved,manifest,'changed request inventory');
  else {assert.equal(mode,'acquire');await writeFile(file('manifest.txt'),manifest,{flag:'wx',mode:0o600});}
  const lines=(await optional('ledger.jsonl'))?.trimEnd()??'';
  const records=lines ? lines.split('\n').map(l=>JSON.parse(l)) : [];
  for(const [i,r] of records.entries()) {
    assert.equal(r.key,keys[i],'changed receipt prefix');
    assert.equal(r.digest,models[queue[i].name].digest);
    assert.ok(!explicitDecline(r.text),'recorded decline');
  }
  const sealed=await optional('seal.txt');
  if(sealed!==null) {assert.equal(records.length,keys.length);assert.equal(sealed,hash(records));}
  if(mode==='acquire' && records.length<keys.length){
    const endpoint='http://127.0.0.1:11434';
    const inventory=await (await fetch(endpoint+'/api/tags')).json();
    for(const m of Object.values(models)) assert.equal(inventory.models.find(r=>r.name===m.tag)?.digest,m.digest);
    for(let i=records.length;i<queue.length;i++){
      const {name,stage,id,request}=queue[i],key=keys[i];
      await writeFile(file('in-flight.json'),JSON.stringify({key,name,stage,id}),{flag:'wx',mode:0o600});
      const response=await fetch(endpoint+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(request),signal:AbortSignal.timeout(240000)});
      assert.ok(response.ok,'native request failed with HTTP '+response.status);
      const d=await response.json();
      assert.ok(d.model===request.model && d.done && ['stop','length'].includes(d.done_reason) && d.message?.role==='assistant');
      assert.ok(typeof d.message.content==='string' && !d.message.refusal && !d.message.tool_calls && !d.message.function_call && !explicitDecline(d.message.content),'declined or invalid model response');
      const r={key,digest:models[name].digest,done:d.done_reason,text:d.message.content,input:d.prompt_eval_count,output:d.eval_count};
      assert.ok(Number.isSafeInteger(r.input) && r.input>=0 && Number.isSafeInteger(r.output) && r.output>=0 && r.output<=144 && r.input+144<=4096);
      await appendFile(file('ledger.jsonl'),JSON.stringify(r)+'\n',{flush:true,mode:0o600});
      records.push(r);
      await unlink(file('in-flight.json'));
      if(records.length%10===0) console.log(records.length,'of',queue.length);
    }
  }
  assert.equal(records.length,queue.length);
  if(mode==='acquire') {
    if(sealed===null) await writeFile(file('seal.txt'),hash(records),{flag:'wx',mode:0o600});
    console.log('sealed',records.length,hash(records));
  } else {
    assert.equal(sealed,hash(records),'unsealed acquisition');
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
} finally { if(lock){await lock.close();await unlink(file('acquire.lock'));} }
