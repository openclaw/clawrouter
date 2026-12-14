import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './helpers/large-http-lifecycle-fixture.mjs';
import {replacementName} from '../worker/large-http/replacement.ts';
const hash=n=>n.toString(16).padStart(64,'0'),id=n=>'prf_'+n.toString(16).padStart(32,'0');
async function blocked(f,{present=false,owner=false,reason='destroy_unknown',history=false}={}){
 await f.warm();
 let grant;
 if(owner||history){
  grant=(await f.call('admit',{id:id(900),tenant:hash(1)})).grant;
  assert.equal(grant.slot,0);
  await f.call('claim',grant);await f.call('dispatch',grant);
  if(!owner)await f.call('finish',{...grant,clean:true});
 }
 const s=f.poolStorage.value.get('continuous');s.slots[0].phase='blocked';s.slots[0].generation=604;s.pool.members[0].quarantined=true;
 for(const g of s.pool.grants)if(g.slot===0)g.generation=604;
 f.poolStorage.seed('continuous',s);
 const native=f.slots[0].storage.value.get('native');Object.assign(native,{phase:'blocked',generation:604,reason});
 f.slots[0].storage.seed('native',native);
 if(!present)f.slots[0].stop();
 return grant;
}
for(const reason of ['destroy_unknown','reconstructed'])test('blocked old generation recovers on a fresh identity with retained replay history: '+reason,async t=>{
 t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
 const f=await fixture(t);await blocked(f,{reason,history:true});
 const original=f.slots[0].storage.value.get('native'),before=f.poolStorage.value.get('continuous');
 await f.pool.alarm();
 let s=(await f.snapshot()).state;
 assert.equal(s.slots[0].phase,'idle');assert.equal(s.retired.length,1);
 assert.deepEqual(s.retired[0].ids,before.slots[0].ids);assert.equal(s.retired[0].seen[id(900)],'complete');
 assert.deepEqual(f.slots[0].storage.value.get('native'),original,'uncertain native state remains intact');
 const intent=f.slots[0].storage.value.get('replacement');assert.deepEqual(intent,{schema:1,slot:0,after:604});
 t.mock.timers.tick(1001);await f.warm();
 const snapshot=await f.snapshot();assert.ok(snapshot.slots.every(o=>o.qualified));
 assert.equal(snapshot.state.slots[0].generation,605);
 assert.equal(f.replacements.size,1);
 const physical=f.replacements.get(replacementName(intent));assert.ok(physical);
 assert.equal(physical.storage.value.get('native').generation,605);
 assert.equal(f.effects.filter(e=>e[0]==='start'&&e[3]==='large-http-slot-0').length,1);
 assert.equal(f.effects.filter(e=>e[0]==='destroy'&&e[2]==='large-http-slot-0').length,0);
 assert.equal(f.effects.filter(e=>e[0]==='start'&&e[3]===replacementName(intent)).length,1);
 assert.equal((await f.call('admit',{id:id(900),tenant:hash(1)})).status,409);
 const authorize=async(generation,token)=>{
  const r=await f.slots[0].actor.fetch(new Request('https://slot/control/authorize',{method:'POST',headers:{'x-container-token':f.env.LARGE_HTTP_TOKEN},body:JSON.stringify({generation,token})}));return r.json();
 };
 assert.equal((await authorize(604,original.token)).authorized,false);
 const current=physical.storage.value.get('native');assert.equal((await authorize(605,current.token)).authorized,true,'old payload callback route resolves the new native identity');
 const allocation=f.poolStorage.value.get('continuous');allocation.pool.next=0;f.poolStorage.seed('continuous',allocation);
 const grant=(await f.call('admit',{id:id(901),tenant:hash(1)})).grant;assert.equal(grant.slot,0);assert.equal(grant.generation,605);
 const response=await f.slots[0].actor.fetch(new Request('https://slot/v1/native/openai/v1/responses',{method:'POST',headers:{'x-container-token':f.env.LARGE_HTTP_TOKEN,'x-large-http-grant':JSON.stringify(grant)},body:'{"input":"synthetic"}'}));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
 assert.equal((await f.call('dispatch',grant)).status,200);assert.equal((await f.call('finish',{...grant,clean:true})).status,200);
 assert.equal((await f.call('finish',{...grant,clean:true})).status,409,'completion cannot be accounted twice');
 // A new controller reads the durable delegation without touching the old
 // container. The native child stays the same incarnation.
 f.slots[0].actor=new f.slots[0].actor.constructor(f.slots[0].ctx,f.slots[0].env);f.reconstruct();
 assert.equal((await authorize(605,current.token)).authorized,true);
 assert.equal((await f.snapshot()).slots[0].qualified,true);
 // Retain the exceptional identity budget after future ordinary rotations.
 const again=f.poolStorage.value.get('continuous');again.slots[0].phase='blocked';again.pool.members[0].quarantined=true;f.poolStorage.seed('continuous',again);
 const failed=physical.storage.value.get('native');failed.phase='blocked';failed.reason='destroy_unknown';physical.storage.seed('native',failed);physical.stop();
 await f.pool.alarm();assert.equal((await f.snapshot()).state.slots[0].phase,'blocked');assert.equal(f.replacements.size,1);
 // A genuinely resolved destroy can still unblock ordinary compaction. This
 // fixture supplies that acknowledged journal; NativeSlot's late-ACK test
 // separately exercises the actual resolution of its single destroy promise.
 failed.phase='destroyed';physical.storage.seed('native',failed);await f.pool.alarm();
 assert.equal((await f.snapshot()).state.slots[0].phase,'idle');
 t.mock.timers.tick(1001);await f.warm();assert.equal(f.replacements.size,1);
 assert.equal((await f.snapshot()).state.retired[0].generation,604);
});
test('invalid persisted replacement cannot return a fencing receipt',async t=>{
 const f=await fixture(t);
 f.slots[0].storage.seed('replacement',{schema:1,slot:1,after:604});
 f.slots[0].actor=new f.slots[0].actor.constructor(f.slots[0].ctx,f.slots[0].env);
 await assert.rejects(f.slots[0].actor.fetch(new Request('https://slot/control/replace',{method:'POST',headers:{'x-container-token':f.env.LARGE_HTTP_TOKEN},body:'{"generation":604}'})),/slot_replacement_identity/);
 assert.equal(f.replacements.size,0);
 f.slots[0].storage.seed('replacement',undefined);f.slots[0].actor=new f.slots[0].actor.constructor(f.slots[0].ctx,f.slots[0].env);
});
for(const condition of ['present','owner','unknown'])test('replacement preserves custody when native state or ownership is unresolved: '+condition,async t=>{
 const f=await fixture(t);await blocked(f,{present:condition==='present',owner:condition==='owner'});
 if(condition==='unknown')f.slots[0].native.inspect=async()=>{throw Error('observation unavailable');};
 const before=f.poolStorage.value.get('continuous'),journal=f.slots[0].storage.value.get('native');
 for(let n=0;n<3;n++)await f.pool.alarm();
 assert.equal(f.slots[0].storage.value.has('replacement'),false);assert.equal(f.replacements.size,0);
 const after=(await f.snapshot()).state;assert.equal(after.slots[0].phase,'blocked');
 assert.deepEqual(after.pool.grants,before.pool.grants);assert.deepEqual(after.slots[0].ids,before.slots[0].ids);
 assert.deepEqual(f.slots[0].storage.value.get('native'),journal);
});
test('a lost replacement receipt response is reconciled without another native effect',async t=>{
 const f=await fixture(t);await blocked(f);
 const request=()=>new Request('https://slot/control/replace',{method:'POST',headers:{'x-container-token':f.env.LARGE_HTTP_TOKEN},body:JSON.stringify({generation:604})});
 const response=await f.slots[0].actor.fetch(request());assert.equal(response.status,200);await response.body.cancel();
 const effects=structuredClone(f.effects),intent=f.slots[0].storage.value.get('replacement');
 f.slots[0].actor=new f.slots[0].actor.constructor(f.slots[0].ctx,f.slots[0].env);
 const observed=await(await f.slots[0].actor.fetch(request())).json();assert.deepEqual(observed,{generation:604,phase:'fenced',replacementGeneration:605});
 assert.deepEqual(f.effects,effects);assert.deepEqual(f.slots[0].storage.value.get('replacement'),intent);
});

test('maximum active and retained replay histories remain below the durable journal bound',async()=>{
 const {validateContinuous}=await import('../worker/large-http/continuous.ts'),boot='00000000-0000-4000-8000-000000000000';
 const s={schema:2,generation:0,phase:'serving',accepting:true,observations:[],pool:{schema:1,fence:Number.MAX_SAFE_INTEGER,next:0,members:[],grants:[],seen:{},issued:512},slots:[],retired:[]};
 for(let slot=0;slot<8;slot++){
  const ids=Array.from({length:64},(_,i)=>id(slot*64+i)),archived=ids.map((_,i)=>id(512+slot*64+i));
  s.slots.push({generation:1000,phase:'ready',fingerprint:hash(1),until:Number.MAX_SAFE_INTEGER,drainUntil:Number.MAX_SAFE_INTEGER,nextAt:Number.MAX_SAFE_INTEGER,windowAt:Number.MAX_SAFE_INTEGER,starts:60,ids});
  s.pool.members.push({boot,quarantined:false});for(const x of ids)s.pool.seen[x]='quarantined';
  s.retired.push({slot,generation:999,fingerprint:hash(1),member:{boot,quarantined:true},ids:archived,seen:Object.fromEntries(archived.map(x=>[x,'quarantined']))});
 }
 s.observations=Array.from({length:128},(_,i)=>({kind:'quarantined',at:Number.MAX_SAFE_INTEGER,id:id(i),tenant:hash(1),slot:7,generation:Number.MAX_SAFE_INTEGER,holdMs:Number.MAX_SAFE_INTEGER,status:503}));
 validateContinuous(s);assert.ok(JSON.stringify(s).length<140000,'headroom below 150000-byte guard');
 s.retired.push(structuredClone(s.retired[0]));assert.throws(()=>validateContinuous(s),/continuous_retired_invalid/);
});
