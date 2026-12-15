import '../scripts/typescript-resolver.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {registerHooks} from 'node:module';
import {fixture} from './helpers/large-http-lifecycle-fixture.mjs';
import {deployedLifecycle} from './helpers/deployed-native-lifecycle.mjs';
import {createApi} from '../scripts/deploy-train-api.mjs';
import {createNativeControl,runNativeCutover,recoverNativeCutover,nativeWarm,nativeRepairSlot,nativeRepairDrained,nativeDrained} from '../scripts/deploy-native-cutover.mjs';
import {deploymentState,stableVersion} from '../scripts/deploy-train-policy.mjs';
import {uploadMessage} from '../scripts/deploy-train-secrets.mjs';
import {nativeVersion} from './helpers/deploy-native-fixture.mjs';
import {seedBlockedBaseline} from '../scripts/deploy-release-qualification.mjs';
const {blockedActors,blockedRoute}=await import('../worker/native-rehearsal/blocked.ts');
const hooks=registerHooks({resolve(s,c,next){if(s==='cloudflare:workers')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env;}}')};return next(s,c);}});
const current=await import('../worker/large-http/lifecycle.ts');hooks.deregister();
await import('../scripts/typescript-resolver.mjs');
const {adminApi}=await import('../worker/admin.ts');
const source='12f6624509217f84cf093fbaa2fe5057b047c33c',sha='c'.repeat(40),hash=x=>createHash('sha256').update(x).digest('hex'),id=n=>'prf_'+n.toString(16).padStart(32,'0');
const blue='11111111-1111-1111-1111-111111111111',green='22222222-2222-2222-2222-222222222222',recovery='33333333-3333-3333-3333-333333333333',oldRuntime='e'.repeat(64),runtime='f'.repeat(64);
const adapt=s=>({...s.state,control:s.control,inspection:s.slots});
async function complete(f,g){for(const op of ['claim','dispatch','finish'])assert.equal((await f.call(op,{...g,...(op==='finish'?{clean:true}:{})})).status,200);}

// Blue is either the last control without blocked recovery, or the current
// control, which fences a blocked incarnation itself as soon as no grant holds it.
for(const selfRecovering of [false,true])test((selfRecovering?'current self-recovering':'old deployed')+' lifecycle and actual HTTP coordinator recover blocked state without replaying uncertain native or deployment writes',{timeout:60000},async t=>{
 t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
 const old=selfRecovering?{LargeHttpPool:current.LargeHttpPool,LargeHttpSlot:current.LargeHttpSlot,sha256:'current'}:await deployedLifecycle(t,source),f=await fixture(t,{poolSha:oldRuntime,PoolClass:old.LargeHttpPool,SlotClass:old.LargeHttpSlot});await f.warm();
 const historical=(await f.call('admit',{id:id(1),tenant:hash('tenant')})).grant;await complete(f,historical);
 f.slots[0].destroyUnknown=true;f.slots[0].destroyApplied=true;
 t.mock.timers.tick(3600001);
 for(let n=0;n<3&&(await f.snapshot()).state.slots[0].phase!=='blocked';n++)await f.pool.alarm();
 const initial=adapt(await f.snapshot());assert.deepEqual(nativeRepairSlot(initial,oldRuntime),{slot:0,generation:1});
 const preserved=f.slots[0].storage.value.get('native');assert.equal(preserved.reason,'destroy_unknown');assert.equal(f.slots[0].native.running,false);
 const owner=(await f.call('admit',{id:id(2),tenant:hash('tenant2')})).grant;assert.equal(owner.slot,1);
 for(const op of ['claim','dispatch'])assert.equal((await f.call(op,owner)).status,200);
 f.env.CLAWROUTER_ADMIN_TOKEN_SHA256=hash('synthetic');
 const state={run:'123',sha,blue,green,status:'rolling',unsafe:false,exposed:false,deploymentId:'initial',native:{schema:1,runtimeSha:runtime},cutover:{schema:1,blueRuntimeSha:oldRuntime,nativeSource:source,recovery,phase:'prepared'}};
 const versions={[blue]:nativeVersion(blue,source),[green]:nativeVersion(green,sha,blue),[recovery]:nativeVersion(recovery,sha,blue)};
 versions[green].annotations['workers/message']=uploadMessage(state);versions[recovery].annotations['workers/message']=uploadMessage({...state,native:{schema:1,runtimeSha:oldRuntime},nativeSource:source});
 let active=blue,latest={id:'initial',versions:[{version_id:blue,percentage:100}]},previous,lag=0,sequence=0,settled=false,enabledLost=false;
 const mutations=[],admissions=[];
 const wait=async ms=>{
  t.mock.timers.tick(ms);
  if(!(await f.snapshot()).state.accepting&&!settled){assert.equal((await f.call('finish',{...owner,clean:true})).status,200);settled=true;}
  await f.pool.alarm();
 };
 const server=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks).toString();
   if(req.url==='/v1/admin/large-http'){
    const response=await adminApi(new Request('https://clawrouter.openclaw.ai'+req.url,{method:req.method,headers:req.headers,...(body?{body}:{})}),f.env,req.url);
    if(req.method==='POST'){const v=JSON.parse(body);admissions.push(v);if(v.accepting&&!enabledLost){enabledLost=true;await response.body.cancel();res.destroy();return;}}
    res.writeHead(response.status,{'content-type':'application/json','x-clawrouter-version-id':active});res.end(await response.text());return;
   }
   const path=req.url.split('/workers/scripts/clawrouter-edge')[1];let result;
   if(path==='/deployments'&&req.method==='POST'){
    const v=JSON.parse(body),next=stableVersion(v),journal=deploymentState(v);
    if(next!==active){
     assert.equal(v.code_update_strategy.mode,'immediate');
     assert.equal(journal.cutover.phase==='repair-warming'?nativeRepairDrained(adapt(await f.snapshot()),journal.cutover.repair):nativeDrained(adapt(await f.snapshot())),true);
     active=next;f.env.LARGE_HTTP_RUNTIME_SHA=active===green?runtime:oldRuntime;
     for(const s of [...f.slots,...f.replacements.values()])s.env={...s.env,LARGE_HTTP_RUNTIME_SHA:f.env.LARGE_HTTP_RUNTIME_SHA};
     f.upgrade(current.LargeHttpPool,current.LargeHttpSlot);
    }
    previous=structuredClone(latest);latest={id:'d'+(++sequence),...v};lag=2;mutations.push(journal.cutover.phase);
    res.destroy();return; // Every actual deployment acknowledgment is lost.
   }else if(path==='/deployments'){result={deployments:[lag-->0?previous:latest]};}
   else if(path==='/versions')result={items:[versions[green],versions[recovery],versions[blue]]};
   else if(path.startsWith('/versions/'))result=versions[path.split('/').at(-1)];
   else throw Error('Unexpected API route');
   res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({success:true,result}));
  }catch(error){t.diagnostic(String(error));res.writeHead(500);res.end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const origin='http://127.0.0.1:'+server.address().port,forward=(url,init)=>fetch(origin+new URL(url).pathname,init);
 const api=createApi({env:{CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:'synthetic'},fetchImpl:forward,wait});
 const control=createNativeControl({env:{CLAWROUTER_NATIVE_ADMIN_TOKEN:'synthetic'},fetchImpl:forward,wait});
 await runNativeCutover({api,state,control,wait,smoke:async()=>assert.ok(nativeWarm(adapt(await f.snapshot()),runtime))});
 assert.equal(state.status,'done');assert.equal(settled,true);assert.equal(enabledLost,true);
 assert.deepEqual(mutations,['repair-draining','repair-warming','draining','warming','warming']);
 assert.equal(admissions.length,4,'uncertain admission enable is not repeated');
 const final=adapt(await f.snapshot());assert.equal(final.retired[0].seen[historical.id],'complete');
 assert.deepEqual(f.slots[0].storage.value.get('native'),preserved);
 assert.equal(f.effects.filter(e=>e[0]==='destroy'&&e[2]==='large-http-slot-0').length,1);
 assert.equal(f.effects.filter(e=>e[0]==='start'&&e[3]==='large-http-slot-0').length,1);
 assert.equal((await f.call('admit',{id:historical.id,tenant:hash('tenant')})).status,409);
 const allocation=f.poolStorage.value.get('continuous');allocation.pool.next=0;f.poolStorage.seed('continuous',allocation);
 const grant=(await f.call('admit',{id:id(3),tenant:hash('tenant')})).grant;assert.equal(grant.slot,0);
 const response=await f.slots[0].actor.fetch(new Request('https://slot/v1/responses',{method:'POST',headers:{'x-container-token':f.env.LARGE_HTTP_TOKEN,'x-large-http-grant':JSON.stringify(grant)},body:'{"input":"synthetic"}'}));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
 assert.equal((await f.call('dispatch',grant)).status,200);assert.equal((await f.call('finish',{...grant,clean:true})).status,200);
 // A fresh controller with only the remote rolling journal uses compatible
 // recovery; it never repeats the failed old destruction or forward inference.
 // Prepare the nonterminal remote receipt with the canonical encoder.
 const {deploymentMessage}=await import('../scripts/deploy-train-policy.mjs');latest.annotations['workers/message']=deploymentMessage({...state,status:'rolling'});
 const remote=deploymentState(latest);remote.deploymentId=latest.id;
 assert.equal(await recoverNativeCutover({api,control,state:remote,wait}),'compatible-native-restored');
 assert.equal(stableVersion(latest),recovery);assert.ok(nativeWarm(adapt(await f.snapshot()),oldRuntime));
 t.diagnostic('BLOCKED-UPGRADE-PROOF '+JSON.stringify({source,oldBundleSha256:old.sha256,oldLostDestroyAck:true,healthyOwnerCompleted:settled,lostDeploymentAcks:mutations.length,admissionWrites:admissions.length,historyRetained:true,newRequestCompleted:true,eightSlotsAttested:true,freshRunnerRecovery:true,limits:'Actual old/current lifecycle and HTTP admin/coordinator; substituted native container, storage, deployment service and synthetic response. No hosted lifecycle, provider inference, or Codex continuity claim.'}));
});

for(const lostDestroyAck of [false,true])test('baseline fixture reconciles setup without inventing a native acknowledgment: lost native ACK='+lostDestroyAck,async t=>{
 t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
 const old=await deployedLifecycle(t,source),actors=blockedActors(old.LargeHttpPool,old.LargeHttpSlot);
 const worker='clawrouter-native-qualification-abcdef012345',origin='https://'+worker+'.fixture.workers.dev',target={worker,origin,account:'a'.repeat(32)};
 const f=await fixture(t,{poolSha:oldRuntime,PoolClass:actors.Pool,SlotClass:actors.Slot,environment:{LARGE_HTTP_ORIGIN:origin,CLAWROUTER_PUBLIC_ORIGIN:origin,LARGE_HTTP_CAPACITY:'8',LARGE_HTTP_TESTING:'1',CLAWROUTER_ADMIN_TOKEN_SHA256:hash('synthetic'),CF_VERSION_METADATA:{id:blue},NATIVE_REHEARSAL_STATE:{},NATIVE_REHEARSAL:JSON.stringify({schema:1,worker,origin,createdAt:Date.now()-1000,expiresAt:Date.now()+600000,maxStarts:40,maxRequests:64})}});await f.warm();
 const control={snapshot:async()=>adapt(await f.snapshot())};let writes=0,reads=0;
 if(lostDestroyAck){f.slots[0].destroyUnknown=true;f.slots[0].destroyApplied=true;}
 const operation=seedBlockedBaseline({target,version:blue,runtimeSha:oldRuntime,control,admin:'synthetic',assertOwnership:async()=>{},observe:async fn=>{for(let i=0;i<10;i++){const r=await fn();if(r)return r;}throw Error('fixture deadline');},fetchImpl:async(url,init)=>{
  const response=await blockedRoute(new Request(url,init),f.env);
  if(url.endsWith('/block-slot')){writes++;await response.body.cancel();throw Error('lost setup response');}
  reads++;return response;
 }});
 if(lostDestroyAck){
  await assert.rejects(operation,/fixture_block_unacknowledged/);assert.equal(writes,1);
  assert.deepEqual(await f.slots[0].storage.get('rehearsal-blocked-slot'),{generation:1});
  assert.equal(f.effects.filter(e=>e[0]==='destroy'&&e[1]===0).length,1);
  assert.equal(f.slots[0].storage.value.has('replacement'),false);return;
 }
 const receipt=await operation;
 assert.equal(writes,1);assert.ok(reads>=1);assert.equal(receipt.injectedOldState,true);assert.equal(receipt.nativeDestroyAcknowledged,true);
 assert.equal(f.effects.filter(e=>e[0]==='destroy'&&e[1]===0).length,1);
 assert.equal((await f.snapshot()).state.slots[0].phase,'blocked');
 assert.equal((await f.slots[0].storage.get('native')).reason,'destroy_unknown');
 f.upgrade(current.LargeHttpPool,current.LargeHttpSlot);
 for(let n=0;n<40&&!nativeWarm(adapt(await f.snapshot()),oldRuntime);n++){t.mock.timers.tick(1001);await f.pool.alarm();}
 assert.ok(nativeWarm(adapt(await f.snapshot()),oldRuntime,{requireArtifactControl:true}));
 t.diagnostic('ISOLATED-FIXTURE-PROOF '+JSON.stringify({source,fixtureWrites:writes,nativeRetirements:1,injectedOldState:true,realLostNativeAck:false,eightSlotsRecovered:true,limits:'Local native ports; real Cloudflare execution remains a deployment gate.'}));
});

for(const release of ['admission close','fixture timeout'])test('isolated self-repair across a pool restart waits for '+release,async t=>{
 t.mock.timers.enable({apis:['Date'],now:1_800_000_000_000});
 const actors=blockedActors(current.LargeHttpPool,current.LargeHttpSlot);
 const worker='clawrouter-native-qualification-abcdef012345',origin='https://'+worker+'.fixture.workers.dev',target={worker,origin,account:'a'.repeat(32)};
 const f=await fixture(t,{poolSha:oldRuntime,PoolClass:actors.Pool,SlotClass:actors.Slot,environment:{LARGE_HTTP_ORIGIN:origin,CLAWROUTER_PUBLIC_ORIGIN:origin,LARGE_HTTP_CAPACITY:'8',LARGE_HTTP_TESTING:'1',CLAWROUTER_ADMIN_TOKEN_SHA256:hash('synthetic'),CF_VERSION_METADATA:{id:blue},NATIVE_REHEARSAL_STATE:{},NATIVE_REHEARSAL:JSON.stringify({schema:1,worker,origin,createdAt:Date.now()-1000,expiresAt:Date.now()+600000,maxStarts:40,maxRequests:64})}});
 await f.warm();
 const first=(await f.call('admit',{id:id(1),tenant:hash('first')})).grant;
 const owner=(await f.call('admit',{id:id(2),tenant:hash('owner')})).grant;
 assert.equal(first.slot,0);assert.equal(owner.slot,1);
 await complete(f,first);
 for(const op of ['claim','dispatch'])assert.equal((await f.call(op,owner)).status,200);
 const control={snapshot:async()=>adapt(await f.snapshot())};
 let writes=0;
 const receipt=await seedBlockedBaseline({target,version:blue,runtimeSha:oldRuntime,control,admin:'synthetic',assertOwnership:async()=>{},observe:async fn=>{for(let i=0;i<10;i++){const r=await fn();if(r)return r;}throw Error('fixture deadline');},fetchImpl:async(url,init)=>{
  const response=await blockedRoute(new Request(url,init),f.env);
  if(url.endsWith('/block-slot'))writes++;
  else if((await response.clone().json()).blocked){f.reconstruct();await f.pool.alarm();}
  return response;
 }});
 assert.equal(writes,1);assert.equal(receipt.historyCount,1);
 await f.pool.alarm();
 assert.deepEqual(nativeRepairSlot(await control.snapshot(),oldRuntime),{slot:0,generation:1});
 assert.equal(f.replacements.size,0);
 if(release==='fixture timeout'){
  t.mock.timers.tick(120001);
  await f.pool.alarm();
  const resumed=await control.snapshot();
  assert.equal(resumed.accepting,true);
  assert.deepEqual(resumed.retired[0].ids,[first.id]);
  assert.equal(resumed.pool.grants[0].id,owner.id);
  assert.equal((await f.call('finish',{...owner,clean:true})).status,200);
  return;
 }
 assert.equal((await f.call('admission',{accepting:false,expectedRevision:0,operationId:'fixture-drain'})).status,200);
 assert.equal((await f.call('finish',{...owner,clean:true})).status,200);
 for(let i=0;i<20&&!nativeRepairDrained(await control.snapshot(),receipt);i++){t.mock.timers.tick(1001);await f.pool.alarm();}
 const drained=await control.snapshot();
 assert.ok(nativeRepairDrained(drained,receipt));
 assert.equal(drained.retired[0].generation,1);assert.deepEqual(drained.retired[0].ids,[first.id]);
 assert.equal(f.effects.filter(e=>e[0]==='destroy'&&e[1]===0).length,1);
});
