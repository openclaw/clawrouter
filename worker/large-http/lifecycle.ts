import {DurableObject} from 'cloudflare:workers';
import type {Env} from '../types.ts';
import {readJson} from '../utils.ts';
import {ContinuousController,continuousAlarmDelay,type ContinuousState,type ContinuousStore,type AdmissionReceipt} from './continuous.ts';
import {EpochController,type AtomicStore,type Epoch} from './epoch.ts';
import {NativeSlot,type NativeJournal} from './native-slot.ts';
import {runtimeConfig,type RuntimeConfig} from './config.ts';
import {health} from './health.ts';
import {startupInspection} from './inspection.ts';
import {lifecycleCall} from './lifecycle-client.ts';
import {bootstrap} from '../../runtime/large-http/bootstrap.ts';
import {largeCreatePath,requestTarget} from './headers.ts';
import {replacementName,validateReplacement,type Replacement} from './replacement.ts';
function store<S>(ctx:DurableObjectState,key:string):AtomicStore<S>{return {update:fn=>ctx.storage.transaction(async tx=>{const result=fn(await tx.get<S>(key));await tx.put(key,result.state);return result.value;})};}
function continuousStore(ctx:DurableObjectState):ContinuousStore{return {
 ...store<ContinuousState>(ctx,'continuous'),
 admission:(operationId,fn)=>ctx.storage.transaction(async tx=>{
  const key='admission:'+operationId,result=fn(await tx.get<ContinuousState>('continuous'),await tx.get<AdmissionReceipt>(key));
  await tx.put('continuous',result.state);if(result.receipt)await tx.put(key,result.receipt);return result.value;
 })
};}
const digest=/^[a-f0-9]{64}$/,bootId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
// Diagnostic projection only; missing/foreign reasons never alter qualification.
const slotReasons=new Set(['none','reconstructed','start_or_keepalive','destroy_unknown','readiness','native_exit',
 ...['health_deadline','effect_deadline','boot_changed','boot_invalid','runtime_identity','native_identity','native_image','keepalive_rejected','startup_expired'].map(v=>'readiness_'+v),
 ...['engine','timeout','resource','start','unknown'].map(v=>'native_exit_'+v)]);
interface SlotInspection {slot:number;artifactProtocol:1|null;blockedRecovery?:1;protocol:1|null;generation:number|null;phase:string;reason:string;boot:string|null;fingerprint:string|null;runtimeSha:string|null;config:{fingerprint:string;runtimeSha:string}|null}
export class LargeHttpPool extends DurableObject<Env>{
 private controller:Promise<EpochController|ContinuousController>;
 private config:Promise<RuntimeConfig>;
 constructor(ctx:DurableObjectState,e:Env){
  super(ctx,e);this.config=runtimeConfig(e);this.controller=this.config.then(config=>new (e.LARGE_HTTP_DEADLINE?EpochController:ContinuousController)(e.LARGE_HTTP_DEADLINE?store<any>(ctx,'epoch'):continuousStore(ctx),Object.fromEntries(['prepare','status','retire','replace'].map(op=>[op,async(slot:number,generation:number)=>{
   const r=await e.LARGE_HTTP_SLOTS!.getByName('large-http-slot-'+slot).fetch('https://slot/control/'+op,{method:'POST',headers:{'x-container-token':e.LARGE_HTTP_TOKEN!},body:JSON.stringify({generation}),signal:AbortSignal.timeout(3000)});
   if(!r.ok)throw Error('slot_unavailable');return r.json();
  }])) as any,()=>config));
 }
 private async inspectSlot(slot:number):Promise<SlotInspection>{
  const unknown:SlotInspection={slot,artifactProtocol:null,protocol:null,generation:null,phase:'unknown',reason:'unreported',boot:null,fingerprint:null,runtimeSha:null,config:null};
  try{
   const r=await this.env.LARGE_HTTP_SLOTS!.getByName('large-http-slot-'+slot).fetch('https://slot/control/state',{method:'POST',headers:{'x-container-token':this.env.LARGE_HTTP_TOKEN!},body:'{}',signal:AbortSignal.timeout(3000)});
   if(!r.ok)return unknown;const s=await r.json() as any;
   if(s?.schema!==1||!Number.isSafeInteger(s.generation)||s.generation<0||!['idle','starting','ready','failed','destroying','destroyed','stopped','blocked'].includes(s.phase)||typeof s.boot!=='string'||s.boot!==''&&!bootId.test(s.boot)||!digest.test(s.fingerprint))return unknown;
   const config=s.control?.schema===1&&s.control.slot===slot&&digest.test(s.control.runtimeSha)&&digest.test(s.control.fingerprint)?{runtimeSha:s.control.runtimeSha as string,fingerprint:s.control.fingerprint as string}:null;
   // Whitelist fields: never forward the token, IDs, or arbitrary protocol data.
   return {slot,artifactProtocol:config&&s.control.artifactProtocol===1?1:null,...(config&&s.control.blockedRecovery===1?{blockedRecovery:1 as const}:{}),protocol:config?1:null,generation:s.generation,phase:s.phase,reason:slotReasons.has(s.reason)?s.reason:'unreported',boot:s.boot,fingerprint:s.fingerprint,runtimeSha:config&&digest.test(s.runtimeSha)?s.runtimeSha:null,config};
  }catch{return unknown;}
 }
 private async snapshot(){
  const c=await this.config,slots=await Promise.all(Array.from({length:8},(_,i)=>this.inspectSlot(i)));
  // Re-read after remote observations. Qualification compares the fresh slot
  // journal/config with canonical owners, never the allocator's ready bit alone.
  const result=await(await this.controller).command('snapshot',{}),s:Epoch|ContinuousState=result.state;
  return {...result,control:{schema:1,artifactProtocol:1,blockedRecovery:1,revision:s.schema===2?s.control?.revision??0:null,fenced:s.schema===2&&s.control!==undefined,runtimeSha:c.runtimeSha,fingerprint:c.fingerprint},slots:slots.map(o=>{
   const m=s.schema===2?s.slots[o.slot]:null,owner=s.pool.members[o.slot];
   const matchesPool=s.schema===2?m!.phase==='ready'&&m!.generation===o.generation&&m!.fingerprint===c.fingerprint:s.phase==='serving'&&s.generation===o.generation&&s.fingerprint===c.fingerprint;
   return {...o,qualified:o.protocol===1&&o.phase==='ready'&&matchesPool&&!!owner&&!owner.quarantined&&owner.boot===o.boot&&o.fingerprint===c.fingerprint&&o.runtimeSha===c.runtimeSha&&o.config?.fingerprint===c.fingerprint&&o.config?.runtimeSha===c.runtimeSha};
  })};
 }
 private async arm(){const result=await(await this.controller).command('snapshot',{}),s:Epoch|ContinuousState=result.state;
  const now=Date.now(),at=now+(this.env.LARGE_HTTP_DEADLINE?(s.phase==='serving'?5000:s.phase==='closed'?60000:1000):continuousAlarmDelay(s as ContinuousState,await this.config,now));
  const wake=(!this.env.LARGE_HTTP_DEADLINE&&s.phase!=='closed')||s.phase!=='closed'||this.env.LARGE_HTTP_ENABLED!=='0'&&now<Number(this.env.LARGE_HTTP_DEADLINE);
  if(wake)await this.ctx.storage.transaction(async tx=>{const existing=await tx.getAlarm();if(existing===null||at<existing)await tx.setAlarm(at);});
 }
 async alarm(){try{await(await this.controller).tick();}finally{await this.arm();}}
 async fetch(r:Request):Promise<Response>{
  if(r.headers.get('x-container-token')!==this.env.LARGE_HTTP_TOKEN)return new Response(null,{status:403});
  if(r.method!=='POST')return new Response(null,{status:405});
  const op=new URL(r.url).pathname.slice(1),v=await readJson<any>(r,undefined,4096);
  if(op==='activate'){await this.ctx.storage.setAlarm(Date.now()+1);return Response.json({status:200});}
  if(!['snapshot','admit','claim','dispatch','finish','admission'].includes(op))return Response.json({status:404},{status:404});
  const result=await(await this.controller).command(op,v);await this.arm();return Response.json(op==='snapshot'?await this.snapshot():result,{status:result.status});
 }
}
export class LargeHttpSlot extends DurableObject<Env>{
 protected startContainer(options:ContainerStartupOptions):void|Promise<void>{this.ctx.container!.start(options);}
 private slot?:Promise<NativeSlot>;
 private config:Promise<RuntimeConfig>;
 private index:number;
 private slotIndex=-1;
 private replacement:Promise<Replacement|undefined>;
 constructor(ctx:DurableObjectState,e:Env){
  super(ctx,e);this.index=Array.from({length:8},(_,i)=>i).find(i=>ctx.id.toString()===e.LARGE_HTTP_SLOTS!.idFromName('large-http-slot-'+i).toString())??-1;
  this.config=runtimeConfig(e);
  this.replacement=ctx.storage.transaction(tx=>tx.get<Replacement>('replacement'));
 }
 private async nativeSlot(r:Request):Promise<NativeSlot>{
  let identity:Replacement|undefined;
  if(this.index<0){
   try{identity=JSON.parse(r.headers.get('x-large-http-replacement')??'null');validateReplacement(identity!);}catch{throw Error('slot_identity_invalid');}
   if(this.ctx.id.toString()!==this.env.LARGE_HTTP_SLOTS!.idFromName(replacementName(identity!)).toString())throw Error('slot_identity_invalid');
   const expected=identity!;
   if(!this.slot)await this.ctx.storage.transaction(async tx=>{
    const prior=await tx.get<Replacement>('nativeIdentity');
    if(prior){validateReplacement(prior);if(prior.slot!==expected.slot||prior.after!==expected.after)throw Error('slot_identity_changed');}
    else await tx.put('nativeIdentity',expected);
   });
  }
  return this.slot??=this.config.then(config=>{
   const ctx=this.ctx,index=this.slotIndex=identity?.slot??this.index;
   const c=ctx.container;if(!c||index<0)throw Error('native_unavailable');
   let inspectionGeneration=0,inspection=startupInspection(()=>c.inspect());
   return new NativeSlot(store<NativeJournal>(ctx,'native'),{
    absent:async()=>!c.running&&await c.inspect()===null,
    start:(generation,token)=>this.startContainer({image:config.image,instance:'standard-1',enableInternet:true,labels:{slot:String(index),generation:String(generation),build:config.runtimeSha},entrypoint:['node','--input-type=module','-e',bootstrap],env:{LARGE_HTTP_SLOT:String(index),LARGE_HTTP_GENERATION:String(generation),LARGE_HTTP_RUNTIME_TOKEN:token,LARGE_HTTP_ORIGIN:config.origin,LARGE_HTTP_LOCAL:config.local?'1':'0',LARGE_HTTP_RUNTIME_SHA:config.runtimeSha,LARGE_HTTP_RUNTIME_BYTES:String(config.runtimeBytes)}}),
    monitor:()=>{const watch=c.monitor();ctx.waitUntil(watch.catch(()=>{}));return watch;},keepalive:()=>c.setInactivityTimeout(600000),destroy:()=>c.destroy(),
    ready:async(generation,token)=>{
     if(!c.running)return null;
     if(inspectionGeneration!==generation){inspectionGeneration=generation;inspection=startupInspection(()=>c.inspect());}
     const observed=inspection();if(observed.kind==='pending')return null;
     const info=observed.value;
     if(!info)return null;
     if(info.labels?.slot!==String(index)||info.labels?.generation!==String(generation)||info.labels?.build!==config.runtimeSha)throw Error('native_identity');
     if(info.image==='')return null;if(info.image!==config.image)throw Error('native_image');
     const h=await health(signal=>c.getTcpPort(8080).fetch('http://guest/startup-health',{headers:{'x-container-token':token},signal}),{pendingStartupHeaders:true});
     if(h.kind==='unavailable')return null;
     const v=h.value as any;
     if(h.status!==200||!v||v.ready!==true||v.slot!==index||v.generation!==generation||v.build!==config.runtimeSha||typeof v.boot!=='string')throw Error('runtime_identity');
     return v.boot;
    }
   },()=>config,Date.now,identity?.after??0);
  });
 }
 private async delegate(r:Request,replacement:Replacement):Promise<Response>{
  validateReplacement(replacement);if(replacement.slot!==this.index)throw Error('slot_replacement_identity');
  const headers=new Headers(r.headers);headers.set('x-large-http-replacement',JSON.stringify(replacement));
  return this.env.LARGE_HTTP_SLOTS!.getByName(replacementName(replacement)).fetch(r.url,new Request(r,{headers}));
 }
 async fetch(r:Request):Promise<Response>{
  if(r.headers.get('x-container-token')!==this.env.LARGE_HTTP_TOKEN)return new Response(null,{status:403});
  const p=new URL(r.url).pathname,replacement=await this.replacement;
  if(replacement){
   validateReplacement(replacement);if(replacement.slot!==this.index)throw Error('slot_replacement_identity');
   if(p==='/control/replace'&&r.method==='POST'){
    const v=await readJson<any>(r.clone() as Request,undefined,4096);
    if(v.generation===replacement.after)return Response.json({generation:v.generation,phase:'fenced',replacementGeneration:v.generation+1});
   }
   return this.delegate(r,replacement);
  }
  const slot=await this.nativeSlot(r);
  if(p.startsWith('/control/')&&r.method==='POST'){
   const v=await readJson<any>(r,undefined,4096),op=p.slice('/control/'.length);
   if(op==='replace'){
    const before=await slot.state();
    if(this.index<0||this.env.LARGE_HTTP_DEADLINE||!Number.isSafeInteger(v.generation)||v.generation<1||v.generation>=Number.MAX_SAFE_INTEGER||before.generation!==v.generation)return Response.json({generation:before.generation,phase:before.phase});
    if(before.phase!=='blocked')return Response.json(await slot.status(v.generation));
    // The allocator cannot admit a blocked slot. Re-read its canonical grants
    // before permanently fencing this native identity; never trust a zero count
    // from an operator or a previous coordinator snapshot.
    const pool=await lifecycleCall(this.env,'snapshot',{}),m=pool.state?.slots?.[this.index];
    if(pool.state?.schema!==2||m?.phase!=='blocked'||m.generation!==v.generation||pool.state.pool.grants.some((g:any)=>g.slot===this.index)||!await slot.blockedAbsent(v.generation))return Response.json({generation:before.generation,phase:'blocked'});
    const intent:Replacement={schema:1,slot:this.index,after:v.generation};
    const installed=await this.ctx.storage.transaction(async tx=>{
     const current=await tx.get<NativeJournal>('native'),prior=await tx.get<Replacement>('replacement');
     if(prior){validateReplacement(prior);if(prior.slot!==this.index||prior.after!==before.generation)throw Error('slot_replacement_identity');return prior;}
     if(current?.generation!==before.generation||current.phase!=='blocked'||current.token!==before.token)return undefined;
     await tx.put('replacement',intent);return intent;
    });
    if(!installed)return Response.json({generation:before.generation,phase:'blocked'});
    this.replacement=Promise.resolve(installed);
    return Response.json({generation:installed.after,phase:'fenced',replacementGeneration:installed.after+1});
   }
   if(op==='authorize'){
    const s=await slot.state();return Response.json({authorized:s.generation===v.generation&&s.token===v.token&&['starting','ready','failed'].includes(s.phase),generation:s.generation,phase:s.phase,boot:s.boot,runtimeSha:s.runtimeSha??null});
   }
   if(op==='health'){const s=await slot.state();if(s.phase!=='ready')return new Response(null,{status:503});return this.ctx.container!.getTcpPort(8080).fetch('http://guest/health',{headers:{'x-container-token':s.token},signal:AbortSignal.timeout(2000)});}
   if(op==='state'){const {token:_,...state}=await slot.state(),c=await this.config;return Response.json({...state,control:{schema:1,artifactProtocol:1,blockedRecovery:1,slot:this.slotIndex,fingerprint:c.fingerprint,runtimeSha:c.runtimeSha}});}
   if(!['prepare','status','retire'].includes(op))return new Response(null,{status:404});
   const work=slot[op as 'prepare'|'status'|'retire'](v.generation);this.ctx.waitUntil(work);
   if(op==='status')return Response.json(await work);
   // A control acknowledgement observes the persisted intent, not cold native
   // completion. Subsequent alarms observe readiness/destruction independently.
   const s=await slot.state();return Response.json({generation:s.generation,phase:s.phase,boot:s.boot,reason:s.reason,...(s.phase==='stopped'?{absent:true}:{})});
  }
  if(!largeCreatePath(p)||r.method!=='POST')return new Response(null,{status:404});
  let grant;try{grant=JSON.parse(r.headers.get('x-large-http-grant')??'null');}catch{}
  if(!grant||grant.slot!==this.slotIndex||!await slot.accept(grant.generation,grant.boot,grant.id))return new Response(null,{status:409,headers:{'x-should-retry':'false'}});
  let claimed;try{claimed=await lifecycleCall(this.env,'claim',grant);}catch{return Response.json({error:{code:'claim_unknown'}},{status:424,headers:{'x-should-retry':'false'}});}
  if(claimed.status!==200)return new Response(null,{status:409,headers:{'x-should-retry':'false'}});
  if(r.signal.aborted){try{await lifecycleCall(this.env,'finish',{...grant,clean:true});}catch{}return new Response(null,{status:499});}
  const s=await slot.state(),headers=new Headers(r.headers);headers.set('x-container-token',s.token);
  try{return await this.ctx.container!.getTcpPort(8080).fetch(new Request('http://guest'+requestTarget(r.url),new Request(r,{headers})));}
  catch{return Response.json({error:{code:'upstream_delivery_unknown'}},{status:424,headers:{'x-should-retry':'false'}});}
 }
}
