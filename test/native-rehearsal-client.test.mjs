import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,readFile,stat,rm,access,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {nativeControlDigest} from '../scripts/deploy-native-qualification.mjs';
import {publicSetupDiagnostic} from '../scripts/native-rehearsal-client.mjs';
const exec=promisify(execFile),version='11111111-1111-4111-8111-111111111111',runtime='c'.repeat(64),fingerprint='d'.repeat(64);
const greenVersion='22222222-2222-4222-8222-222222222222',recoveryVersion='33333333-3333-4333-8333-333333333333',foreignVersion='44444444-4444-4444-8444-444444444444';
const worker='clawrouter-native-qualification-abcdef012345',origin='https://'+worker+'.fixture.workers.dev';
const unsafe='fixture-private-text-never-in-diagnostics';
function snapshot(closed=false,runtimeSha=runtime){
 const slots=Array.from({length:8},(_,slot)=>({slot,generation:1,phase:closed?'idle':'ready',fingerprint,ids:[]}));
 const members=slots.map(()=>closed?null:{boot:version,quarantined:false});
 return {status:200,state:{schema:2,accepting:!closed,phase:closed?'closed':'serving',slots,pool:{members,grants:[],issued:0,seen:{}}},
  control:{schema:1,revision:0,runtimeSha,fingerprint},slots:slots.map(s=>({...s,qualified:!closed,protocol:1,boot:version,runtimeSha,config:{runtimeSha,fingerprint}}))};
}
const catalog={version:'clawrouter.client-catalog.v1',scope:{authType:'proxy_key',credentialId:'fixture'},providers:[{id:'openai',allowed:true,nativeBaseUrl:'/v1/native/openai',policies:['fixture'],routes:[{endpoint:'responses',path:'/v1/responses',methods:['POST'],requestFormat:'openai.responses',responseFormat:'openai.responses',streaming:'sse'}],models:[{id:'openai/gpt-6-astra',upstream:'gpt-6-astra',capabilities:['llm.responses']}],offers:[{eligible:true,routeKind:'native',policyId:'fixture',policyGeneration:'1',affordability:'request-dependent',modelId:'openai/gpt-6-astra',endpoint:'responses',route:'/v1/native/openai/v1/responses',transport:'http'}]}]};
// The server and app-server child read the same state concurrently. Publish
// complete JSON atomically; truncating the shared file can crash either reader.
async function publishFixtureState(path,state){
 const next=path+'.server-'+randomUUID();await writeFile(next,JSON.stringify(state),{flag:'wx',mode:0o600});await rename(next,path);
}
async function entrypoint(t,mode,{setup=true,candidateRuntime=runtime,followupVersion=version,followupRuntime=runtime}={}){
 const directory=await mkdtemp(join(tmpdir(),'native-client-cli-'));let server;const requests=[],observedVersions=[];let closed=false,transitionReads=0,afterRelease=0,readinessReads=0,ownershipReads=0;
 const modeFile=join(directory,'mode.json'),stateFile=join(directory,'fixture-state.json');await writeFile(modeFile,JSON.stringify(mode));await publishFixtureState(stateFile,{phase:'ready',cases:[],callbacks:[],replays:0,accounting:{events:[]}});
 t.after(async()=>{await new Promise(resolve=>server?.close(resolve)??resolve());await rm(directory,{recursive:true,force:true});});
 server=createServer(async(r,s)=>{
  requests.push(r.method+' '+r.url);let body='';for await(const chunk of r)body+=chunk;
  const state=JSON.parse(await readFile(stateFile,'utf8'));
  s.setHeader('content-type','application/json');s.setHeader('x-clawrouter-version-id',version);
  if(mode.startsWith('after-')&&!closed&&state.cases.some(c=>c.mode==='hold'&&c.outcome==='completed')){
   const ownership=r.url==='/__native_rehearsal/snapshot';
   const control=r.url==='/v1/admin/large-http';
   if(ownership)afterRelease++;
   const fixtureFailure=ownership&&afterRelease>=3&&(mode.startsWith('after-fixture-')||mode==='after-ownership'&&afterRelease===3);
   if(fixtureFailure||(control&&(transitionReads++===0||mode==='after-persistent'))){
    if(mode.endsWith('-foreign'))s.setHeader('x-clawrouter-version-id',foreignVersion);
    else s.removeHeader('x-clawrouter-version-id');
    s.statusCode=500;return s.end('{}');
   }
   if(control)s.setHeader('x-clawrouter-version-id',greenVersion);
  }
  if(r.url==='/__native_rehearsal/snapshot'){
   if(mode.startsWith('latest-http-')&&!closed){
    ownershipReads++;
    if(mode==='latest-http-fixture'&&ownershipReads===2){s.removeHeader('x-clawrouter-version-id');s.statusCode=500;return s.end('{}');}
    if(ownershipReads===3)s.setHeader('x-test-elapsed-ms','600001');
   }
   if(mode==='followup-fixture-http'&&!closed){s.removeHeader('x-clawrouter-version-id');s.statusCode=500;return s.end('{}');}
   return s.end(JSON.stringify(state));
  }
  if(r.url==='/__native_rehearsal/release'){const c=state.cases.find(c=>c.id===JSON.parse(body).id);c.outcome='completed';c.releasedAt=Date.now();state.accounting.events.push({});state.callbacks.push({op:'finish',runtimeSha:runtime,at:Date.now(),status:200,clean:true});await publishFixtureState(stateFile,state);return s.end('{}');}
  if(r.url==='/__native_rehearsal/setup'){
   s.setHeader('x-private-fixture',unsafe);
   if(mode==='setup-diagnostic'){s.statusCode=500;s.setHeader('x-clawrouter-fixture-setup-stage','grant_primary');s.setHeader('x-clawrouter-fixture-setup-error','worker_not_found');return s.end(JSON.stringify({error:unsafe}));}
   if(mode==='setup-private-diagnostic'){s.statusCode=500;s.setHeader('x-clawrouter-fixture-setup-stage',unsafe);s.setHeader('x-clawrouter-fixture-setup-error',unsafe);return s.end(JSON.stringify({error:unsafe}));}
   if(mode==='setup-http'){s.statusCode=503;return s.end(JSON.stringify({error:unsafe,headers:{authorization:unsafe}}));}
   if(mode==='setup-decode')return s.end(unsafe);
   if(mode==='setup-commit')await writeFile(join(directory,'client/session.json.next'),unsafe,{flag:'wx'});
   return s.end('{}');
  }
  if(r.url==='/__native_rehearsal/close'){closed=true;return s.end('{}');}
  if(r.url==='/v1/admin/large-http'){
   if(mode.startsWith('latest-http-')&&!closed){if(readinessReads++>0)s.removeHeader('x-clawrouter-version-id');s.statusCode=500;return s.end('{}');}
   if(mode==='followup-foreign'&&!closed)s.setHeader('x-clawrouter-version-id',foreignVersion);
   if(mode==='followup-control-http'&&!closed){s.removeHeader('x-clawrouter-version-id');s.statusCode=500;return s.end('{}');}
   if(mode==='followup-blocked'&&!closed){const value=snapshot();value.state.slots[3].phase='blocked';value.slots[3].qualified=false;return s.end(JSON.stringify(value));}
   if(mode==='readiness-http-then-unready'&&!closed){if(readinessReads++===0){s.statusCode=500;return s.end('{}');}const value=snapshot();value.state.slots[3].phase='starting';value.slots[3].qualified=false;return s.end(JSON.stringify(value));}
   if(mode==='followup-transient-readiness'&&!closed){
    s.setHeader('x-clawrouter-version-id',followupVersion);const value=snapshot(false,followupRuntime);
    if(readinessReads++<2){value.state.slots[3].phase='starting';value.slots[3].qualified=false;}
    return s.end(JSON.stringify(value));
   }
   if(['repair-transition','foreign-transition'].includes(mode)&&state.cases.some(c=>c.mode==='hold'&&c.outcome==='completed')&&!closed){
    const selected=transitionReads++===0?(mode==='repair-transition'?recoveryVersion:foreignVersion):greenVersion;
    s.setHeader('x-clawrouter-version-id',selected);observedVersions.push(selected);
   }
   if(mode==='readiness-not-warm'&&!closed){const value=snapshot();value.state.slots[3].phase='starting';value.slots[3].qualified=false;return s.end(JSON.stringify(value));}
   if(mode==='readiness-http'&&!closed){s.statusCode=500;return s.end(JSON.stringify({error:unsafe}));}
   const value=snapshot(closed),held=state.cases.find(c=>c.outcome==='active');
   if(held&&!closed){value.state.accepting=false;value.state.phase='draining';value.state.pool.grants=[{id:held.id,slot:held.slot,generation:held.generation,stage:'intent'}];}
   return s.end(JSON.stringify(value));
  }
  if(r.url==='/v1/catalog'){
   if(mode==='catalog-http'){s.statusCode=403;return s.end(JSON.stringify({error:unsafe}));}
   if(mode==='catalog-decode')return s.end('{');
   return s.end(JSON.stringify(mode==='catalog-projection'?{...catalog,providers:[]}:catalog));
  }
  s.statusCode=404;s.end('{}');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const bridge='http://127.0.0.1:'+server.address().port;
 // Transport substitution stays in this child-only test preload. Production
 // identity/target guards and the CLI entrypoint remain unchanged; external
 // network is rejected. The app-server below is a protocol fixture, not Codex.
 const preload=join(directory,'bridge.mjs');await writeFile(preload,`import{readFileSync}from'node:fs';const real=globalThis.fetch;globalThis.fetch=(input,init)=>{const r=new Request(input,init),u=new URL(r.url);if(u.origin!==${JSON.stringify(origin)})throw Error('unexpected egress');const mode=JSON.parse(readFileSync(${JSON.stringify(modeFile)},'utf8'));if(u.pathname==='/__native_rehearsal/setup'){const unsafe=${JSON.stringify(unsafe)};if(mode==='setup-timeout')throw new DOMException(unsafe,'TimeoutError');if(['setup-transport','setup-unclassified'].includes(mode))throw new TypeError(unsafe,{cause:Object.assign(new Error(unsafe),{code:mode==='setup-transport'?'ENOTFOUND':unsafe,hostname:unsafe,path:unsafe})});}return real(${JSON.stringify(bridge)}+u.pathname+u.search,{method:r.method,headers:r.headers,body:r.body,duplex:'half',redirect:'error',signal:r.signal});};\n`);
 const binary=join(directory,'codex-fixture.mjs');
 await writeFile(binary,`#!/usr/bin/env node
import{createInterface}from'node:readline';import{createHash,randomUUID}from'node:crypto';import{writeFileSync,readFileSync,appendFileSync,renameSync}from'node:fs';
const mode=JSON.parse(readFileSync(${JSON.stringify(modeFile)},'utf8')),unsafe=${JSON.stringify(unsafe)};
if(process.argv.includes('--version')){console.log('codex-cli 0.167.1');process.exit(0);}
if(process.argv.includes('--bundled')){if(mode==='native-export')process.exit(1);console.log(JSON.stringify({models:[{slug:'gpt-6-astra',base_instructions:'Synthetic instructions'}]}));process.exit(0);}
process.on('SIGTERM',()=>{writeFileSync(${JSON.stringify(join(directory,'native-closed'))},'closed');process.exit(0);});
const send=v=>console.log(JSON.stringify(v));
createInterface({input:process.stdin}).on('line',line=>{const v=JSON.parse(line);if(v.id==null)return;appendFileSync(${JSON.stringify(join(directory,'rpc.log'))},v.method+'\\n');
if(v.method==='initialize'){send(mode==='initialize-error'?{id:v.id,error:{code:-32603,message:unsafe}}:{id:v.id,result:{}});return;}
if(v.method==='thread/start'||v.method==='thread/resume'){if(mode==='session-save-error')writeFileSync(${JSON.stringify(join(directory,'client/session.json.next'))},'fixture');send(mode==='thread-error'?{id:v.id,error:{code:-32603,message:unsafe}}:{id:v.id,result:{thread:{id:'fixture-thread'}}});return;}
if(v.method==='turn/start'){
 if(mode==='turn-error'){send({id:v.id,error:{code:-32603,message:unsafe}});return;}
 const text=v.params.input[0].text,match=/NATIVE_REHEARSAL_SEED:([a-f0-9]+)/.exec(text),parts=/NATIVE_REHEARSAL_CASE:([a-f0-9]+):([a-z]+):([a-z]+)/.exec(text),[,id,kind,direction]=parts;
 send({id:v.id,result:{turn:{id}}});
 const seedFile=${JSON.stringify(join(directory,'fixture-seed'))};if(match)writeFileSync(seedFile,match[1]);const seed=readFileSync(seedFile,'utf8');
 const stateFile=${JSON.stringify(stateFile)},state=JSON.parse(readFileSync(stateFile,'utf8'));
 state.cases.push({id,mode:kind,direction,slot:0,generation:1,runtimeSha:kind==='recall'&&direction==='forward'?${JSON.stringify(candidateRuntime)}:${JSON.stringify(runtime)},outcome:kind==='hold'?'active':'completed'});if(kind!=='hold')state.accounting.events.push({});const nextState=stateFile+'.child-'+randomUUID();writeFileSync(nextState,JSON.stringify(state),{flag:'wx',mode:0o600});renameSync(nextState,stateFile);
 const answer=createHash('sha256').update(seed+':'+direction+':'+id).digest('hex');
 const finish=()=>{send({method:'item/completed',params:{turnId:id,item:{type:'agentMessage',text:answer}}});send({method:'turn/completed',params:{turn:{id,status:mode==='failed-turn'?'failed':'completed'}}});};
 if(kind==='hold'){const timer=setInterval(()=>{if(JSON.parse(readFileSync(stateFile,'utf8')).cases.find(c=>c.id===id).outcome==='completed'){clearInterval(timer);finish();}},10);}else finish();return;
}throw Error('unexpected fixture method');});
`,{mode:0o700});
 const preparation=join(directory,'preparation.json'),client=join(directory,'client');
 await writeFile(preparation,JSON.stringify({schema:1,qualified:false,source:'a'.repeat(40),controlSha256:nativeControlDigest(),worker,origin,blueRuntimeSha:runtime,greenRuntimeSha:candidateRuntime}));
 const clock=join(directory,'clock.mjs');await writeFile(clock,`import{readFileSync}from'node:fs';const mode=JSON.parse(readFileSync(${JSON.stringify(modeFile)},'utf8'));if(process.argv[2]==='followup'&&['readiness-http','readiness-not-warm','readiness-http-then-unready'].includes(mode)){let now=Date.now();Date.now=()=>now+=30000;}if(mode.startsWith('latest-http-')){let now=Date.now();Date.now=()=>now;const fetch=globalThis.fetch;globalThis.fetch=async(...args)=>{const response=await fetch(...args);now+=Number(response.headers.get('x-test-elapsed-ms')??0);return response;};}\n`);
 const env={PATH:process.env.PATH,HOME:directory,NODE_OPTIONS:'--import='+preload+' --import='+clock,NATIVE_REHEARSAL_ACCOUNT_ID:'a'.repeat(32),NATIVE_REHEARSAL_ADMIN_TOKEN:'synthetic-admin',CLAWROUTER_CODEX_BINARY:binary};
 const run=async(command,...args)=>{try{return {code:0,...await exec(process.execPath,[resolve('scripts/native-rehearsal-client.mjs'),command,preparation,client,...(args.length?args:command==='seed'?[version]:[])],{cwd:process.cwd(),env,timeout:20000})};}catch(e){return {code:e.code,stdout:e.stdout??'',stderr:e.stderr??''};}};
 if(setup){const result=await run('setup');assert.equal(result.code,0,result.stderr);}
 return {directory,client,preparation,requests,observedVersions,run,async setMode(value){mode=value;await writeFile(modeFile,JSON.stringify(value));}};
}
for(const [mode,stage,failure,status] of [
 ['setup-http','fixture_setup',{kind:'http',status:503},503],
 ['setup-decode','fixture_decode',{kind:'unclassified'},200],
 ['setup-transport','fixture_setup',{kind:'transport',code:'ENOTFOUND'}],
 ['setup-timeout','fixture_setup',{kind:'timeout'}],
 ['setup-unclassified','fixture_setup',{kind:'unclassified'}],
 ['setup-commit','setup_commit',{kind:'filesystem',code:'EEXIST'},200],
])test('actual setup CLI retains only allowlisted diagnostics: '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,mode,{setup:false}),result=await f.run('setup');assert.equal(result.code,1);
 const path=join(f.client,'setup-diagnostic.json'),text=await readFile(path,'utf8'),receipt=JSON.parse(text);
 assert.equal(receipt.stage,stage);assert.equal(receipt.outcome,'failed');assert.deepEqual(receipt.failure,failure);
 assert.deepEqual(receipt.response,status?{status}:undefined);assert.equal(receipt.elapsedMs,Math.max(0,receipt.updatedAt-receipt.startedAt));
 assert.deepEqual(Object.keys(receipt).sort(),['command','elapsedMs','failure','outcome',...(status?['response']:[]),'schema','stage','startedAt','updatedAt'].sort());
 const local=JSON.parse(await readFile(join(f.client,'session.json'),'utf8'));
 for(const secret of [unsafe,local.secret,local.seed,'synthetic-admin',f.directory,origin])for(const output of [text,result.stdout,result.stderr])assert(!output.includes(secret));
 assert.equal(local.pending,'setup','uncertain fixture initialization is not marked completed');
 assert.equal((await stat(path)).mode&0o777,0o600);await assert.rejects(access(join(f.client,'owner')));
 const count=f.requests.length;assert.equal(count,status?1:0);assert(f.requests.every(x=>x==='POST /__native_rehearsal/setup'));
 assert.equal((await f.run('setup')).code,1);assert.equal(f.requests.length,count);assert.equal(await readFile(path,'utf8'),text);
 assert.equal((await f.run('cleanup')).code,0);assert.equal(await readFile(path,'utf8'),text);await assert.rejects(access(join(f.client,'session.json')));
 t.diagnostic(JSON.stringify({kind:'setup-cli-proof',mode,stage,failure,status,clientExit:result.code,setupRequests:count,replayed:false,cleanup:true,privateTextRetained:false,limits:'Actual CLI with controlled loopback fixture and injected transport failures; no Cloudflare mutation or inference'}));
});
for(const mode of ['setup-diagnostic','setup-private-diagnostic'])test('actual setup CLI projects fixture diagnostic headers: '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,mode,{setup:false});assert.equal((await f.run('setup')).code,1);
 const path=join(f.client,'setup-diagnostic.json'),text=await readFile(path,'utf8'),receipt=JSON.parse(text);
 assert.deepEqual(receipt.response,mode==='setup-diagnostic'?{status:500,fixtureStage:'grant_primary',fixtureError:'worker_not_found'}:{status:500});
 assert.deepEqual(publicSetupDiagnostic(receipt),receipt);assert(!text.includes(unsafe));
 assert.equal(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending,'setup');
 assert.equal(f.requests.length,1);assert.equal((await f.run('setup')).code,1);assert.equal(f.requests.length,1);
 assert.equal(await readFile(path,'utf8'),text);assert.equal((await f.run('cleanup')).code,0);
});
test('setup input failures and successful initialization retain bounded records',{timeout:30000},async t=>{
 const failed=await entrypoint(t,'success',{setup:false});await writeFile(failed.preparation,unsafe);
 assert.equal((await failed.run('setup')).code,1);
 const failure=JSON.parse(await readFile(join(failed.client,'setup-diagnostic.json'),'utf8'));
 assert.equal(failure.stage,'client_inputs');assert.deepEqual(failure.failure,{kind:'unclassified'});assert.equal(failed.requests.length,0);
 const f=await entrypoint(t,'success');
 const receipt=JSON.parse(await readFile(join(f.client,'setup-diagnostic.json'),'utf8'));
 assert.equal(receipt.outcome,'completed');assert.equal(receipt.stage,'setup_commit');assert.deepEqual(receipt.response,{status:200});assert.equal(receipt.failure,undefined);
 assert.equal(f.requests.filter(x=>x==='POST /__native_rehearsal/setup').length,1);
 assert.equal(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending,null);
 assert.equal((await f.run('cleanup')).code,0);
});
test('public setup projection drops private fields and refuses arbitrary enum/status/code values',()=>{
 const base={schema:1,command:'setup',stage:'fixture_setup',outcome:'failed',startedAt:100,updatedAt:125};
 const expected={...base,elapsedMs:25,response:{status:503},failure:{kind:'http',status:503}};
 assert.deepEqual(publicSetupDiagnostic({...base,name:unsafe,message:unsafe,url:unsafe,path:unsafe,seed:unsafe,secret:unsafe,elapsedMs:unsafe,response:{status:503,body:unsafe,headers:{authorization:unsafe}},failure:{kind:'http',status:503,message:unsafe,stack:unsafe,cause:{secret:unsafe}}}),expected);
 for(const failure of [{kind:unsafe},{kind:'filesystem',code:unsafe},{kind:'transport',code:unsafe},{kind:'http',status:unsafe},{kind:'http',status:600},{kind:'http',status:200}]){
  const result=publicSetupDiagnostic({...base,response:{status:unsafe},failure});assert.deepEqual(result.failure,{kind:'unclassified'});assert.equal(result.response,undefined);assert(!JSON.stringify(result).includes(unsafe));
 }
 for(const failure of [{kind:'filesystem',code:'ENOSPC'},{kind:'transport',code:'CERT_HAS_EXPIRED'},{kind:'assertion'},{kind:'timeout'}])assert.deepEqual(publicSetupDiagnostic({...base,failure:{...failure,message:unsafe}}).failure,failure);
 for(const response of [
  {status:500,fixtureStage:'grant_primary',fixtureError:unsafe},
  {status:500,fixtureStage:unsafe,fixtureError:'worker_not_found'},
  {status:200,fixtureStage:'policy',fixtureError:'worker_not_found'},
 ])assert.deepEqual(publicSetupDiagnostic({...base,response}).response,{status:response.status});
 for(const patch of [{stage:unsafe},{outcome:unsafe},{command:unsafe},{schema:2},{startedAt:unsafe},{updatedAt:unsafe}])assert.equal(publicSetupDiagnostic({...base,...patch}),null);
});
for(const [mode,stage,failure] of [
 ['readiness-http','native_readiness',{kind:'http',status:500,read:'native_control',versionHeader:'present'}],
 ['catalog-http','catalog_request',{kind:'http',status:403}],
 ['native-export','catalog_native_export',{kind:'unexpected'}],
 ['catalog-decode','catalog_decode',{kind:'unexpected'}],
 ['catalog-projection','catalog_projection',{kind:'unexpected'}],
 ['initialize-error','codex_initialize',{kind:'unexpected'}],
 ['thread-error','codex_thread',{kind:'unexpected'}],
 ['session-save-error','session_save',{kind:'filesystem',code:'EEXIST'}],
 ['turn-error','turn_start',{kind:'unexpected'}],
 ['failed-turn','turn_complete',{kind:'assertion'}],
])test('actual CLI retains bounded seed diagnostics: '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,mode),result=await f.run('seed');assert.equal(result.code,1);
 const path=join(f.client,'seed-diagnostic.json'),text=await readFile(path,'utf8'),receipt=JSON.parse(text);
 assert.equal(receipt.stage,stage);assert.equal(receipt.outcome,'failed');assert.deepEqual(receipt.failure,failure);
 assert.deepEqual(Object.keys(receipt).sort(),['command','failure','outcome','schema','stage','startedAt','updatedAt']);
 assert(!text.includes(unsafe));assert(!result.stdout.includes(unsafe));assert(!result.stderr.includes(unsafe));
 const local=JSON.parse(await readFile(join(f.client,'session.json'),'utf8'));assert(!text.includes(local.secret));assert(!text.includes(local.seed));
 assert.equal((await stat(path)).mode&0o777,0o600);await assert.rejects(access(join(f.client,'owner')));
 const count=f.requests.length;assert.equal((await f.run('seed')).code,1);assert.equal(f.requests.length,count,'failed seed is not replayed');assert.equal(await readFile(path,'utf8'),text,'first failure evidence is preserved');
 if(['initialize-error','thread-error','session-save-error','turn-error','failed-turn'].includes(mode))assert.equal(await readFile(join(f.directory,'native-closed'),'utf8'),'closed');
 assert.equal((await f.run('cleanup')).code,0);assert.equal(await readFile(path,'utf8'),text,'cleanup retains diagnostics');await assert.rejects(access(join(f.client,'session.json')));
 t.diagnostic(JSON.stringify({kind:'seed-cli-smoke',mode,stage,failure,clientExit:result.code,replayed:false,cleanup:true,rawErrorRetained:false,limits:'Loopback control/catalog and app-server protocol fixture; not hosted native or official-Codex inference proof'}));
});
test('actual CLI completes the seed and preserves normal cleanup with diagnostics',{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);
 const receipt=JSON.parse(await readFile(join(f.client,'seed-diagnostic.json'),'utf8'));assert.equal(receipt.outcome,'completed');assert.equal(receipt.failure,undefined);
 const evidence=JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8'));assert.equal(evidence.steps[0].kind,'seed');assert.equal(evidence.steps[0].threadId,'fixture-thread');
 assert.equal(await readFile(join(f.directory,'native-closed'),'utf8'),'closed');assert.equal((await f.run('cleanup')).code,0);
});

for(const command of ['overlap','followup'])for(const direction of ['forward','recovery'])for(const [mode,stage,failure] of [
 ['readiness-http','native_readiness',{kind:'http',status:500,read:'native_control',versionHeader:'present'}],
 ['readiness-not-warm','native_readiness',{kind:'assertion'}],
 ['readiness-http-then-unready','native_readiness',{kind:'http',status:500,read:'native_control',versionHeader:'present'}],
 ['initialize-error','codex_initialize',{kind:'unexpected'}],
 ['thread-error','codex_thread',{kind:'unexpected'}],
 ['session-save-error','session_save',{kind:'filesystem',code:'EEXIST'}],
 ['turn-error','turn_start',{kind:'unexpected'}],
])test('resumed CLI failure boundary: '+command+' '+direction+' '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);await f.setMode(mode);await rm(join(f.directory,'native-closed'));
 const args=command==='overlap'?[direction,version,version]:[direction,version];
 const result=await f.run(command,...args);assert.equal(result.code,1);
 const path=join(f.client,command+'-'+direction+'-diagnostic.json'),text=await readFile(path,'utf8'),receipt=JSON.parse(text);
 const expectedFailure=command==='followup'&&['readiness-not-warm','readiness-http-then-unready'].includes(mode)?{kind:'timeout'}:failure;
 assert.equal(receipt.command,command);assert.equal(receipt.direction,direction);assert.equal(receipt.stage,stage);assert.equal(receipt.outcome,'failed');assert.deepEqual(receipt.failure,expectedFailure);
 assert.deepEqual(Object.keys(receipt).sort(),['command','direction','failure','outcome','schema','stage','startedAt','updatedAt']);
 assert.equal((await stat(path)).mode&0o777,0o600);
 const local=JSON.parse(await readFile(join(f.client,'session.json'),'utf8'));
 for(const secret of [unsafe,local.seed,local.secret]){assert(!text.includes(secret));assert(!result.stdout.includes(secret));assert(!result.stderr.includes(secret));}
 assert.equal(local.pending===null,mode!=='turn-error');
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');
 assert.equal(rpc.split('turn/start').length-1,mode==='turn-error'?2:1);
 assert.equal(JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8')).steps.length,1);
 await assert.rejects(access(join(f.client,'owner')));
 if(!mode.startsWith('readiness'))assert.equal(await readFile(join(f.directory,'native-closed'),'utf8'),'closed');
 const count=f.requests.length;assert.equal((await f.run(command,...args)).code,1);assert.equal(f.requests.length,count);assert.equal(await readFile(path,'utf8'),text);assert.equal(await readFile(join(f.directory,'rpc.log'),'utf8'),rpc);
 assert.equal((await f.run('cleanup')).code,0);assert.equal(await readFile(path,'utf8'),text);await assert.rejects(access(join(f.client,'session.json')));
 t.diagnostic(JSON.stringify({command,direction,mode,stage,failure:receipt.failure,clientExit:result.code,pending:local.pending!==null,turnStarts:rpc.split('turn/start').length-1,replayed:false,cleanup:true,limits:'Controlled local boundary; historical cause unknown'}));
});
for(const direction of ['forward','recovery'])test('followup CLI waits for transient native readiness before resuming '+direction,{timeout:30000},async t=>{
 const candidateRuntime='e'.repeat(64),selectedVersion=direction==='forward'?greenVersion:recoveryVersion,selectedRuntime=direction==='forward'?candidateRuntime:runtime;
 const f=await entrypoint(t,'success',{candidateRuntime,followupVersion:selectedVersion,followupRuntime:selectedRuntime});assert.equal((await f.run('seed')).code,0);await f.setMode('followup-transient-readiness');
 const before=f.requests.filter(x=>x==='GET /v1/admin/large-http').length;
 const result=await f.run('followup',direction,selectedVersion);assert.equal(result.code,0,result.stderr);
 assert.equal(f.requests.filter(x=>x==='GET /v1/admin/large-http').length-before,3);
 const evidence=JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8'));
 assert.deepEqual(evidence.steps.map(x=>x.kind),['seed','followup']);assert.equal(evidence.steps[1].threadId,evidence.steps[0].threadId);assert.ok(evidence.steps[1].answerSha256);
 assert.equal(evidence.steps[1].version,selectedVersion);assert.equal(evidence.steps[1].pool.control.runtimeSha,selectedRuntime);
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,2);assert.equal(rpc.split('thread/resume').length-1,1);
 assert.equal(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending,null);
 assert.equal((await f.run('cleanup')).code,0);
});
for(const direction of ['forward','recovery'])for(const read of ['fixture','control'])test('followup CLI reports the latest retry failure at deadline: '+direction+' '+read,{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);await f.setMode('latest-http-'+read);
 const before=f.requests.length,result=await f.run('followup',direction,version);assert.equal(result.code,1);
 const text=await readFile(join(f.client,'followup-'+direction+'-diagnostic.json'),'utf8'),receipt=JSON.parse(text);
 assert.deepEqual(receipt.failure,{kind:'http',status:500,read:read==='fixture'?'fixture_snapshot':'native_control',versionHeader:'missing'});
 assert.equal(f.requests.slice(before).filter(x=>x==='POST /__native_rehearsal/snapshot').length,3);
 assert.equal(f.requests.slice(before).filter(x=>x==='GET /v1/admin/large-http').length,read==='fixture'?1:2);
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,1);assert.equal(rpc.split('thread/resume').length-1,0);
 for(const value of [unsafe,version,origin,'synthetic-admin'])assert(!text.includes(value));
 const count=f.requests.length;assert.equal((await f.run('followup',direction,version)).code,1);assert.equal(f.requests.length,count);
 assert.equal((await f.run('cleanup')).code,0);
});
for(const direction of ['forward','recovery'])for(const read of ['fixture','control'])test('followup CLI preserves terminal unversioned HTTP details: '+direction+' '+read,{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);await f.setMode('followup-'+read+'-http');
 const result=await f.run('followup',direction,version);assert.equal(result.code,1);
 const text=await readFile(join(f.client,'followup-'+direction+'-diagnostic.json'),'utf8'),receipt=JSON.parse(text);
 assert.equal(receipt.stage,'native_readiness');assert.deepEqual(receipt.failure,{kind:'http',status:500,read:read==='fixture'?'fixture_snapshot':'native_control',versionHeader:'missing'});
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,1);assert.equal(rpc.split('thread/resume').length-1,0);
 for(const value of [unsafe,version,origin,'synthetic-admin'])assert(!text.includes(value));
 const count=f.requests.length;assert.equal((await f.run('followup',direction,version)).code,1);assert.equal(f.requests.length,count);
 assert.equal((await f.run('cleanup')).code,0);
});
for(const direction of ['forward','recovery'])for(const mode of ['followup-foreign','followup-blocked'])test('followup CLI refuses unsafe readiness without starting a turn: '+direction+' '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);await f.setMode(mode);
 const before=f.requests.filter(x=>x==='GET /v1/admin/large-http').length;
 const result=await f.run('followup',direction,version);assert.equal(result.code,1);
 assert.equal(f.requests.filter(x=>x==='GET /v1/admin/large-http').length-before,1);
 const receipt=JSON.parse(await readFile(join(f.client,'followup-'+direction+'-diagnostic.json'),'utf8'));assert.equal(receipt.stage,'native_readiness');assert.equal(receipt.outcome,'failed');assert.deepEqual(receipt.failure,{kind:mode==='followup-blocked'?'assertion':'unexpected'});
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,1);assert.equal(rpc.split('thread/resume').length-1,0);
 assert.equal(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending,null);
 const count=f.requests.length;assert.equal((await f.run('followup',direction,version)).code,1);assert.equal(f.requests.length,count);
 assert.equal((await f.run('cleanup')).code,0);
});
for(const command of ['overlap','followup'])test('actual resumed CLI succeeds in both directions: '+command,{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);
 for(const direction of ['forward','recovery']){
  const args=command==='overlap'?[direction,version,version]:[direction,version];
  assert.equal((await f.run(command,...args)).code,0);
  const receipt=JSON.parse(await readFile(join(f.client,command+'-'+direction+'-diagnostic.json'),'utf8'));assert.equal(receipt.outcome,'completed');assert.equal(receipt.failure,undefined);
 }
 const evidence=JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8'));assert.deepEqual(evidence.steps.map(x=>x.kind),['seed',command,command]);assert(evidence.steps.every(x=>x.threadId==='fixture-thread'));
 assert.equal((await f.run('cleanup')).code,0);
 t.diagnostic(JSON.stringify({command,directions:['forward','recovery'],sameSavedThread:true,cleanup:true,limits:'Loopback protocol fixture, no hosted deployment or real Codex'}));
});
test('actual overlap CLI resumes the saved thread across the exact allowed repair version',{timeout:30000},async t=>{
 const f=await entrypoint(t,'repair-transition');assert.equal((await f.run('seed')).code,0);
 const result=await f.run('overlap','forward',version,greenVersion,recoveryVersion);assert.equal(result.code,0,result.stderr);
 assert.deepEqual(f.observedVersions,[recoveryVersion,greenVersion]);
 const evidence=JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8')),step=evidence.steps[1];
 assert.equal(step.threadId,evidence.steps[0].threadId);assert.equal(step.threadId,'fixture-thread');
 assert.equal(step.intermediateVersion,recoveryVersion);assert.equal(step.afterVersion,greenVersion);assert.equal(step.resumedAppServer,true);assert.ok(step.followup.answerSha256);
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,3);assert.equal(rpc.split('thread/resume').length-1,2);
 assert.equal(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending,null);
 assert.equal((await f.run('cleanup')).code,0);
 t.diagnostic(JSON.stringify({kind:'repair-transition-cli-proof',versions:f.observedVersions,sameSavedThread:true,distinctFollowup:true,turnStarts:3,cleanup:true,limits:'Actual CLI with loopback admin and app-server protocol fixture; no hosted deployment or real Codex'}));
});
for(const [mode,allowed] of [['repair-transition',undefined],['foreign-transition',recoveryVersion]])test('actual overlap CLI refuses an unapproved version: '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,mode);assert.equal((await f.run('seed')).code,0);
 const args=['forward',version,greenVersion,...(allowed?[allowed]:[])],result=await f.run('overlap',...args);assert.equal(result.code,1);
 assert.deepEqual(f.observedVersions,[mode==='repair-transition'?recoveryVersion:foreignVersion]);
 const receipt=JSON.parse(await readFile(join(f.client,'overlap-forward-diagnostic.json'),'utf8'));assert.equal(receipt.stage,'native_after_readiness');assert.equal(receipt.outcome,'failed');
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,2,'no follow-up on foreign selection');
 assert.ok(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending);
 const count=f.requests.length;assert.equal((await f.run('overlap',...args)).code,1);assert.equal(f.requests.length,count);assert.equal(await readFile(join(f.directory,'rpc.log'),'utf8'),rpc,'uncertain turn is never replayed');
 assert.equal((await f.run('cleanup')).code,0);
});
for(const [direction,transition] of [['forward','old-before'],['forward','not-a-version'],['recovery',recoveryVersion]])test('overlap CLI rejects invalid transition arguments: '+direction+' '+transition,{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);
 const count=f.requests.length,rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal((await f.run('overlap',direction,version,version,transition)).code,1);assert.equal(f.requests.length,count);assert.equal(await readFile(join(f.directory,'rpc.log'),'utf8'),rpc);
 assert.equal((await f.run('cleanup')).code,0);
});
test('overlap CLI preserves old-before recovery compatibility',{timeout:30000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);assert.equal((await f.run('overlap','recovery',version,version,'old-before')).code,0);
 assert.equal((await f.run('cleanup')).code,0);
});

for(const mode of ['after-control','after-ownership','after-foreign','after-persistent','after-fixture-foreign','after-fixture-persistent'])test('overlap CLI rechecks only transient observations without repeating a turn: '+mode,{timeout:30000},async t=>{
 const f=await entrypoint(t,mode);assert.equal((await f.run('seed')).code,0);
 const result=await f.run('overlap','forward',version,greenVersion,recoveryVersion);
 const pass=mode==='after-control'||mode==='after-ownership';
 const release=f.requests.indexOf('POST /__native_rehearsal/release');
 const reads=f.requests.slice(release+1);
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');
 const receipt=JSON.parse(await readFile(join(f.client,'overlap-forward-diagnostic.json'),'utf8'));
 t.diagnostic(JSON.stringify({mode,exit:result.code,stage:receipt.stage,reads,turns:rpc.split('turn/start').length-1}));
 assert.equal(result.code,pass?0:1,result.stderr);
 assert.equal(f.requests.filter(x=>x==='POST /__native_rehearsal/release').length,1);
 assert.equal(rpc.split('turn/start').length-1,pass?3:2);
 const fixture=mode.startsWith('after-fixture-'),foreign=mode.endsWith('-foreign');
 assert.equal(reads.filter(x=>x==='GET /v1/admin/large-http').length,fixture?0:pass?2:foreign?1:4);
 assert.equal(reads.filter(x=>x==='POST /__native_rehearsal/snapshot').length,pass?(mode==='after-ownership'?6:5):foreign?3:6);
 if(pass){
  const {steps}=JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8'));
  assert.equal(steps[1].threadId,steps[0].threadId);assert.ok(steps[1].followup.answerSha256);
 }else{
  assert.equal(receipt.stage,'native_after_readiness');
  assert.deepEqual(receipt.failure,{kind:'http',status:500,read:fixture?'fixture_snapshot':'native_control',versionHeader:foreign?'present':'missing'});
  assert(!JSON.stringify(receipt).includes(foreignVersion));
 }
});
