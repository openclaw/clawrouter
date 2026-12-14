import test from 'node:test';
import assert from 'node:assert/strict';
import {runNativeCutover,recoverNativeCutover,nativeRepairSlot,nativeRepairDrained,nativeDrained} from '../scripts/deploy-native-cutover.mjs';
import {deploymentMessage,deploymentState} from '../scripts/deploy-train-policy.mjs';
import {uploadMessage} from '../scripts/deploy-train-secrets.mjs';
import {nativeVersion} from './helpers/deploy-native-fixture.mjs';
const blue='11111111-1111-1111-1111-111111111111',green='22222222-2222-2222-2222-222222222222',recovery='33333333-3333-3333-3333-333333333333';
const old='e'.repeat(64),candidate='f'.repeat(64),fingerprint='a'.repeat(64),oldId='prf_'+'9'.repeat(32);
function fixture({blueRecovers=false}={}){
 let clock=0,latest={id:'initial',versions:[{version_id:blue,percentage:100}]},pool={schema:2,accepting:true,phase:'serving',
  slots:Array.from({length:8},(_,i)=>({generation:i===0?604:2,phase:i===0?'blocked':'ready',fingerprint,ids:i===0?[oldId]:[]})),
  pool:{grants:[],members:Array.from({length:8},(_,i)=>({boot:blue,quarantined:i===0})),issued:1,seen:{[oldId]:'complete'}}};
 const state={run:'123',sha:'c'.repeat(40),blue,green,status:'rolling',unsafe:false,exposed:false,deploymentId:'initial',native:{schema:1,runtimeSha:candidate},cutover:{schema:1,blueRuntimeSha:old,nativeSource:'b'.repeat(40),recovery,phase:'prepared'}};
 const versions={[blue]:nativeVersion(blue,'b'.repeat(40)),[green]:nativeVersion(green,state.sha,blue),[recovery]:nativeVersion(recovery,state.sha,blue)};
 versions[green].annotations['workers/message']=uploadMessage(state);versions[recovery].annotations['workers/message']=uploadMessage({...state,native:{schema:1,runtimeSha:old},nativeSource:state.cutover.nativeSource});
 const events=[];
 const attest=version=>{
  const runtimeSha=version===green?candidate:old;
  return {...structuredClone(pool),control:{schema:1,artifactProtocol:1,...(version!==blue||blueRecovers?{blockedRecovery:1}:{}),revision:0,runtimeSha,fingerprint},
   inspection:pool.slots.map((m,i)=>({slot:i,generation:m.generation,phase:m.phase,boot:pool.pool.members[i]?.boot??'',protocol:1,artifactProtocol:1,...(version!==blue||blueRecovers?{blockedRecovery:1}:{}),runtimeSha,fingerprint,config:{runtimeSha,fingerprint},qualified:m.phase==='ready'}))};
 };
 const api={latest:async()=>structuredClone(latest),version:async id=>versions[id],versions:async()=>Object.values(versions),deploy:async(distribution,message,expected,options={})=>{
  assert.equal(expected,latest.id);const journal=deploymentState({versions:distribution,annotations:{'workers/message':message}});
  const target=distribution[0].version_id;
  if(target!==latest.versions[0].version_id){
   assert.equal(pool.accepting,false);
   assert.equal(journal.cutover.phase==='repair-warming'?nativeRepairDrained(attest(blue),journal.cutover.repair):nativeDrained(attest(latest.versions[0].version_id)),true);
  }
  events.push(['deploy',target,journal.cutover.phase,options.immediate===true]);
  latest={id:'d'+events.length,versions:distribution,annotations:{'workers/message':message}};return structuredClone(latest);
 }};
 const control={snapshot:async version=>attest(version),admission:async(accepting,version)=>{
  events.push(['admission',accepting,version]);pool.accepting=accepting;pool.phase=accepting?'serving':'closed';
  for(let i=0;i<8;i++){
   const m=pool.slots[i];
   if(m.phase==='blocked'){
    if(version===blue&&!blueRecovers)continue;
    assert.equal(version,blueRecovers?blue:recovery);
    (pool.retired??=[]).push({slot:i,generation:m.generation,ids:[...m.ids],seen:{[oldId]:'complete'}});
    for(const id of m.ids)delete pool.pool.seen[id];pool.pool.issued-=m.ids.length;m.ids=[];
   }
   if(accepting)m.generation++;
   m.phase=accepting?'ready':'idle';pool.pool.members[i]=accepting?{boot:green,quarantined:false}:null;
  }
 }};
 return {state,api,control,events,smoke:async id=>events.push(['smoke',id]),now:()=>clock,wait:async ms=>{clock+=ms;},get pool(){return pool;},get latest(){return latest;}};
}
test('one blocked old slot adopts compatible control before normal eight-slot payload cutover',async()=>{
 const f=fixture();assert.deepEqual(nativeRepairSlot(await f.control.snapshot(blue),old),{slot:0,generation:604});
 await runNativeCutover(f);
 assert.equal(f.state.status,'done');assert.deepEqual(f.state.cutover.repair,{slot:0,generation:604});
 assert.deepEqual(f.events.filter(e=>e[0]==='deploy').map(e=>e.slice(1)),[
  [blue,'repair-draining',false],[recovery,'repair-warming',true],[recovery,'draining',false],[green,'warming',true],[green,'warming',false],
 ]);
 assert.deepEqual(f.pool.retired[0].ids,[oldId]);assert.equal(f.latest.versions[0].version_id,green);
});
test('a blue control that already recovers blocked slots may retire the incarnation during the repair drain',async()=>{
 const f=fixture({blueRecovers:true});assert.deepEqual(nativeRepairSlot(await f.control.snapshot(blue),old),{slot:0,generation:604});
 await runNativeCutover({...f,timeoutMs:4000});
 assert.equal(f.state.status,'done');assert.deepEqual(f.state.cutover.repair,{slot:0,generation:604});
 assert.deepEqual(f.events.filter(e=>e[0]==='deploy').map(e=>e.slice(1)),[
  [blue,'repair-draining',false],[recovery,'repair-warming',true],[recovery,'draining',false],[green,'warming',true],[green,'warming',false],
 ]);
 assert.equal(f.pool.retired.length,1);assert.deepEqual(f.pool.retired[0],{slot:0,generation:604,ids:[oldId],seen:{[oldId]:'complete'}});
});
test('a retired repair slot counts as drained only for its exact single tombstone and an empty pool',async()=>{
 const f=fixture({blueRecovers:true}),repair={slot:0,generation:604};await f.control.admission(false,blue);
 const drained=await f.control.snapshot(blue);assert.equal(nativeRepairDrained(drained,repair),true);
 const changed=edit=>{const s=structuredClone(drained);edit(s);return nativeRepairDrained(s,repair);};
 assert.equal(changed(s=>{s.retired[0].generation=603;}),false,'another generation');
 assert.equal(changed(s=>{s.retired=[];}),false,'no tombstone');
 assert.equal(changed(s=>{s.retired.push({...s.retired[0]});}),false,'duplicate tombstone');
 assert.equal(changed(s=>{s.retired[0].slot=1;}),false,'another slot');
 assert.equal(changed(s=>{s.slots[0].generation=605;}),true,'the replacement may already have started and drained');
 assert.equal(changed(s=>{s.slots[0].generation=603;}),false,'slot behind its tombstone');
 assert.equal(changed(s=>{s.pool.issued=1;s.pool.seen[oldId]='complete';}),false,'history still in the live pool');
 assert.equal(changed(s=>{s.pool.grants.push({slot:3});}),false,'outstanding grant');
 assert.equal(changed(s=>{s.accepting=true;s.phase='serving';}),false,'still accepting');
 assert.equal(changed(s=>{s.slots[2].phase='ready';}),false,'another slot not drained');
});
for(const phase of ['repair-draining','repair-warming'])test('fresh-runner recovery resumes the durable blocked-slot transition: '+phase,async()=>{
 const f=fixture();
 const deploy=f.api.deploy;
 f.api.deploy=async(...args)=>{const result=await deploy(...args);if(deploymentState(result).cutover.phase===phase)throw Error('runner lost after accepted deployment');return result;};
 await assert.rejects(runNativeCutover(f),/runner lost/);
 const remote=deploymentState(f.latest);remote.deploymentId=f.latest.id;
 f.api.deploy=deploy;
 const count=f.events.filter(e=>e[0]==='deploy'&&e[2]===phase).length;
 assert.equal(await recoverNativeCutover({...f,state:remote}),'compatible-native-restored');
 assert.equal(deploymentState(f.latest).status,'rolled-back');assert.equal(f.latest.versions[0].version_id,recovery);
 assert.equal(f.events.filter(e=>e[0]==='deploy'&&e[2]===phase).length,count,'accepted deployment is not repeated');
 assert.equal(f.events.some(e=>e[0]==='deploy'&&e[1]===green),false);
});
for(const change of ['grant','unattested','second-block','used-budget'])test('initial repair admission refuses '+change,async()=>{
 const f=fixture();const s=await f.control.snapshot(blue);
 if(change==='grant')s.pool.grants.push({slot:0});
 if(change==='unattested')s.inspection[0].runtimeSha=candidate;
 if(change==='second-block')s.slots[1].phase='blocked';
 if(change==='used-budget')s.retired=[{slot:0}];
 assert.equal(nativeRepairSlot(s,old),null);
 f.control.snapshot=async()=>s;
 await assert.rejects(runNativeCutover(f),/healthy accepting blue/);assert.deepEqual(f.events,[]);
});
test('foreign owner stops a blocked-slot recovery before admission changes',async()=>{
 const f=fixture();f.state.cutover.repair={slot:0,generation:604};f.state.cutover.phase='repair-draining';
 const latest={id:'foreign',versions:[{version_id:blue,percentage:100}],annotations:{'workers/message':deploymentMessage({...f.state,run:'456'})}};
 f.api.latest=async()=>latest;
 await assert.rejects(recoverNativeCutover(f),/not owned/);assert.deepEqual(f.events,[]);
});
test('persistent unavailable replacement times out without candidate exposure or invented readiness',async()=>{
 const f=fixture(),original=f.control.admission;
 f.control.admission=async(accepting,version)=>{if(version!==blue&&accepting){f.events.push(['unavailable-replacement']);return;}return original(accepting,version);};
 await assert.rejects(runNativeCutover({...f,timeoutMs:4000}),/deadline/);
 assert.equal(f.events.some(e=>e[0]==='deploy'&&e[1]===green),false);
 assert.equal(f.latest.versions[0].version_id,recovery);assert.equal(f.pool.slots[0].phase,'blocked');
 assert.equal(deploymentState(f.latest).cutover.phase,'repair-warming');
});
