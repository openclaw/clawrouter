import assert from 'node:assert/strict';
import path from 'node:path';
import { appendFile, mkdir, open, readFile, unlink, writeFile } from 'node:fs/promises';
import { models } from '../live-ordinal-instructions/cases.mjs';
import { hash, explicitDecline } from '../live-draft-repair/cases.mjs';

export function native(model,body,limit) {
  const payload={ model:model.tag, messages:body.messages, stream:false, think:false,
    options:{temperature:0,seed:20261221,num_ctx:4096,num_predict:limit},keep_alive:'2m' };
  if(body.response_format) payload.format=body.response_format.json_schema.schema;
  return payload;
}

export async function nativeBatch(mode, dest, queue, expectedCount) {
  const keys=queue.map(x=>hash(x.request));
  assert.equal(keys.length,expectedCount);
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
      return {records,sealed};
    }
  } finally { if(lock){await lock.close();await unlink(file('acquire.lock'));} }
}
