import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {runtimeConfig} from '../../worker/large-http/config.ts';
// Only the host boundary is substituted. The controller, native journal,
// lifecycle handlers, identity checks and transaction callbacks are real.
const hooks=registerHooks({resolve(specifier,context,next){
 if(specifier==='cloudflare:workers')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}')};
 return next(specifier,context);
}});
const {LargeHttpPool,LargeHttpSlot}=await import('../../worker/large-http/lifecycle.ts');
hooks.deregister();
const hash=n=>n.toString(16).padStart(64,'0'),id=n=>'prf_'+n.toString(16).padStart(32,'0');
const boot=(slot,generation)=>'00000000-0000-4000-8000-'+String(slot+generation*8).padStart(12,'0');
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
function storage(){
 let data=new Map(),alarm=null,tail=Promise.resolve();
 return {
  failReceipt:false,
  get:async key=>structuredClone(data.get(key)),
  get value(){return structuredClone(data);},
  seed(key,value){data.set(key,structuredClone(value));},
  async setAlarm(at){alarm=at;},
  transaction(fn){
   const work=tail.then(async()=>{
    const next=structuredClone(data);let nextAlarm=alarm;
    const result=await fn({get:async key=>structuredClone(next.get(key)),put:async(key,value)=>{
     if(this.failReceipt&&key.startsWith('admission:'))throw Error('storage failure');
     next.set(key,structuredClone(value));
    },getAlarm:async()=>nextAlarm,setAlarm:async at=>{nextAlarm=at;}});
    data=next;alarm=nextAlarm;return result;
   });
   tail=work.catch(()=>{});return work;
  }
 };
}
export async function fixture(t,{poolSha=hash(10),slotSha=poolSha,PoolClass=LargeHttpPool,SlotClass=LargeHttpSlot,environment={}}={}){
 const pending=[],slots=[],effects=[],reads=[],monitors=[],replacements=new Map();
 const env={LARGE_HTTP_ORIGIN:'https://cutover.example.invalid',LARGE_HTTP_RUNTIME_SHA:poolSha,LARGE_HTTP_RUNTIME_BYTES:'1000',LARGE_HTTP_TOKEN:hash(99),...environment};
 const namespace={
  idFromName:name=>({toString:()=>name}),
  getByName(name){const match=/^large-http-slot-(\d)(?:-replacement-(\d+))?$/.exec(name);assert.ok(match);const i=Number(match[1]);
   const entry=match[2]?(replacements.get(name)??makeSlot(i,name)):slots[i];return {fetch:async(input,init)=>{
   const request=new Request(input,init);reads.push([i,new URL(request.url).pathname]);
   const response=await entry.actor.fetch(request);
   if(new URL(request.url).pathname==='/control/state'&&entry.transform)return entry.transform(response);
   return response;
  }};}
 };
 env.LARGE_HTTP_SLOTS=namespace;
 const poolStorage=storage(),poolCtx={storage:poolStorage},f={env,slots,effects,reads,poolStorage};
 f.pool=new PoolClass(poolCtx,env);
 env.LARGE_HTTP_POOL={getByName:()=>({fetch:(input,init)=>f.pool.fetch(new Request(input,init))})};
 function makeSlot(i,name){
  const journal=storage();let info=null,watch=null;const entry={};
  const slotEnv={...env,LARGE_HTTP_RUNTIME_SHA:slotSha};
  const native={
   get running(){return info!==null;},
   inspect:async()=>info,
   start(options){effects.push(['start',i,options.labels.generation,name]);info=options;watch=deferred();monitors.push(watch);},
   monitor:()=>watch.promise,
   setInactivityTimeout:async()=>{},
   destroy:async()=>{effects.push(['destroy',i,name]);if(entry.destroyUnknown){if(entry.destroyApplied){info=null;watch?.resolve();}throw Error('ack lost');}info=null;watch?.resolve();},
   getTcpPort:()=>({fetch:async(input,init)=>{
    const request=new Request(input,init);
    assert.equal(request.headers.get('x-container-token'),info.env.LARGE_HTTP_RUNTIME_TOKEN);
    if(new URL(request.url).pathname==='/startup-health')return Response.json({ready:true,slot:i,generation:Number(info.labels.generation),build:info.labels.build,boot:boot(i,Number(info.labels.generation))});
    effects.push(['inference',i]);return Response.json({ok:true});
   }})
  };
  const ctx={storage:journal,id:namespace.idFromName(name),container:native,waitUntil:p=>pending.push(p)};
  Object.assign(entry,{storage:journal,ctx,env:slotEnv,native,stop:()=>{info=null;watch?.resolve();},actor:new SlotClass(ctx,slotEnv)});
  if(name.includes('-replacement-'))replacements.set(name,entry);return entry;
 }
 for(let i=0;i<8;i++)slots.push(makeSlot(i,'large-http-slot-'+i));
 f.replacements=replacements;
 f.upgrade=(Pool,Slot)=>{PoolClass=Pool;SlotClass=Slot;f.reconstruct();for(const entry of [...slots,...replacements.values()])entry.actor=new SlotClass(entry.ctx,entry.env);};
 f.config=await runtimeConfig(env);f.slotConfig=await runtimeConfig(slots[0].env);
 f.request=(op,value={},token=env.LARGE_HTTP_TOKEN)=>new Request('https://pool/'+op,{method:'POST',headers:{'x-container-token':token},body:JSON.stringify(value)});
 f.call=async(op,value={})=>{const response=await f.pool.fetch(f.request(op,value));const body=await response.json();assert.equal(body.status,response.status);return body;};
 f.snapshot=()=>f.call('snapshot');
 f.reconstruct=()=>{f.pool=new PoolClass(poolCtx,env);};
 f.warm=async()=>{
  // Each alarm may start only one slot. Await actual control work through
  // subsequent observations; no timers, arbitrary sleeps, or fabricated ready.
  for(let n=0;n<16;n++){
   await f.pool.alarm();const s=await f.snapshot();
   if(s.state.slots.every(m=>m.phase==='ready'))return s;
  }
  assert.fail('native slots did not become ready');
 };
 t.after(async()=>{
  for(const watch of monitors)watch.resolve();await Promise.all(pending);
  // Drain journal writes scheduled by the native monitor callbacks as well.
  await Promise.all(slots.map(s=>s.actor.fetch(new Request('https://slot/control/state',{method:'POST',headers:{'x-container-token':env.LARGE_HTTP_TOKEN},body:'{}'}))));
 });
 return f;
}
