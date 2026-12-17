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
function snapshot(closed=false){
 const slots=Array.from({length:8},(_,slot)=>({slot,generation:1,phase:closed?'idle':'ready',fingerprint,ids:[]}));
 const members=slots.map(()=>closed?null:{boot:version,quarantined:false});
 return {status:200,state:{schema:2,accepting:!closed,phase:closed?'closed':'serving',slots,pool:{members,grants:[],issued:0,seen:{}}},
  control:{schema:1,revision:0,runtimeSha:runtime,fingerprint},slots:slots.map(s=>({...s,qualified:!closed,protocol:1,boot:version,runtimeSha:runtime,config:{runtimeSha:runtime,fingerprint}}))};
}
const catalog={version:'clawrouter.client-catalog.v1',scope:{authType:'proxy_key',credentialId:'fixture'},providers:[{id:'openai',allowed:true,nativeBaseUrl:'/v1/native/openai',policies:['fixture'],routes:[{endpoint:'responses',path:'/v1/responses',methods:['POST'],requestFormat:'openai.responses',responseFormat:'openai.responses',streaming:'sse'}],models:[{id:'openai/gpt-6-astra',upstream:'gpt-6-astra',capabilities:['llm.responses']}],offers:[{eligible:true,routeKind:'native',policyId:'fixture',policyGeneration:'1',affordability:'request-dependent',modelId:'openai/gpt-6-astra',endpoint:'responses',route:'/v1/native/openai/v1/responses',transport:'http'}]}]};
// The server and app-server child read the same state concurrently. Publish
// complete JSON atomically; truncating the shared file can crash either reader.
async function publishFixtureState(path,state){
 const next=path+'.server-'+randomUUID();await writeFile(next,JSON.stringify(state),{flag:'wx',mode:0o600});await rename(next,path);
}
async function entrypoint(t,mode,{setup=true}={}){
 const directory=await mkdtemp(join(tmpdir(),'native-client-cli-'));let server;const requests=[],observedVersions=[],failedReads=[];let closed=false,transitionReads=0,afterRelease=0,failures=0;
 const modeFile=join(directory,'mode.json'),stateFile=join(directory,'fixture-state.json');await writeFile(modeFile,JSON.stringify(mode));await publishFixtureState(stateFile,{phase:'ready',cases:[],callbacks:[],replays:0,accounting:{events:[]}});
 t.after(async()=>{await new Promise(resolve=>server?.close(resolve)??resolve());await rm(directory,{recursive:true,force:true});});
 server=createServer(async(r,s)=>{
  requests.push(r.method+' '+r.url);let body='';for await(const chunk of r)body+=chunk;
  const state=JSON.parse(await readFile(stateFile,'utf8'));
  s.setHeader('content-type','application/json');s.setHeader('x-clawrouter-version-id',version);
  if(mode.startsWith('probe-')&&!closed&&state.cases.some(c=>c.mode==='hold'&&c.outcome==='completed')){
   const [,source,header,recover]=mode.split('-'),ownership=r.url==='/__native_rehearsal/snapshot',control=r.url==='/v1/admin/large-http';
   if(ownership)afterRelease++;
   let readiness=false;try{readiness=JSON.parse(await readFile(join(directory,'client/overlap-forward-diagnostic.json'),'utf8')).stage==='native_after_readiness';}catch{}
   const target=readiness&&(source==='fixture'?ownership:control);
   if(control)s.setHeader('x-clawrouter-version-id',greenVersion);
   if(target&&(!recover||failures===0)){
    failures++;failedReads.push({at:Date.now(),source});
    if(header==='missing')s.removeHeader('x-clawrouter-version-id');
    else s.setHeader('x-clawrouter-version-id',header==='empty'?'':foreignVersion);
    s.statusCode=500;return s.end(JSON.stringify({error:unsafe}));
   }
  }
  if(mode.startsWith('after-')&&!closed&&state.cases.some(c=>c.mode==='hold'&&c.outcome==='completed')){
   const ownership=r.url==='/__native_rehearsal/snapshot';
   const control=r.url==='/v1/admin/large-http';
   if(ownership)afterRelease++;
   if((ownership&&mode==='after-ownership'&&afterRelease===3)||(control&&(transitionReads++===0||mode==='after-persistent'))){
    if(mode==='after-foreign')s.setHeader('x-clawrouter-version-id',foreignVersion);
    else s.removeHeader('x-clawrouter-version-id');
    s.statusCode=500;return s.end('{}');
   }
   if(control)s.setHeader('x-clawrouter-version-id',greenVersion);
  }
  if(r.url==='/__native_rehearsal/snapshot')return s.end(JSON.stringify(state));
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
 state.cases.push({id,mode:kind,direction,slot:0,generation:1,runtimeSha:${JSON.stringify(runtime)},outcome:kind==='hold'?'active':'completed'});if(kind!=='hold')state.accounting.events.push({});const nextState=stateFile+'.child-'+randomUUID();writeFileSync(nextState,JSON.stringify(state),{flag:'wx',mode:0o600});renameSync(nextState,stateFile);
 const answer=createHash('sha256').update(seed+':'+direction+':'+id).digest('hex');
 const finish=()=>{send({method:'item/completed',params:{turnId:id,item:{type:'agentMessage',text:answer}}});send({method:'turn/completed',params:{turn:{id,status:mode==='failed-turn'?'failed':'completed'}}});};
 if(kind==='hold'){const timer=setInterval(()=>{if(JSON.parse(readFileSync(stateFile,'utf8')).cases.find(c=>c.id===id).outcome==='completed'){clearInterval(timer);finish();}},10);}else finish();return;
}throw Error('unexpected fixture method');});
`,{mode:0o700});
 const preparation=join(directory,'preparation.json'),client=join(directory,'client');
 await writeFile(preparation,JSON.stringify({schema:1,qualified:false,source:'a'.repeat(40),controlSha256:nativeControlDigest(),worker,origin,blueRuntimeSha:runtime,greenRuntimeSha:runtime}));
 const env={PATH:process.env.PATH,HOME:directory,NODE_OPTIONS:'--import='+preload,NATIVE_REHEARSAL_ACCOUNT_ID:'a'.repeat(32),NATIVE_REHEARSAL_ADMIN_TOKEN:'synthetic-admin',CLAWROUTER_CODEX_BINARY:binary};
 const run=async(command,...args)=>{try{return {code:0,...await exec(process.execPath,[resolve('scripts/native-rehearsal-client.mjs'),command,preparation,client,...(args.length?args:command==='seed'?[version]:[])],{cwd:process.cwd(),env,timeout:20000})};}catch(e){return {code:e.code,stdout:e.stdout??'',stderr:e.stderr??''};}};
 if(setup)assert.equal((await run('setup')).code,0);
 return {directory,client,preparation,requests,observedVersions,failedReads,run,async setMode(value){mode=value;await writeFile(modeFile,JSON.stringify(value));}};
}

// Field spelling is flexible; the public requirement is origin and header presence.
function diagnosticOrigin(failure) {
 const values=Object.entries(failure??{}).filter(([k,v])=>/source|origin|operation|read|boundary/i.test(k)&&typeof v==='string').map(([,v])=>v.replace(/[^a-z]/gi,'').toLowerCase());
 if(values.some(v=>['fixture','fixturesnapshot','snapshot','fixturesnapshotread'].includes(v)))return 'fixture';
 if(values.some(v=>['native','nativecontrol','control','nativepool','pool','nativecontrolread'].includes(v)))return 'control';
 return null;
}
function headerPresent(failure) {
 for(const [k,v]of Object.entries(failure??{}))if(/version.*header|header.*version/i.test(k)){
  if(typeof v==='boolean')return v;
  if(['missing','absent'].includes(v))return false;
  if(['present','valid','invalid','empty'].includes(v))return true;
 }
 return null;
}
async function assertPrivateOutputs(f,result,text){
 const local=JSON.parse(await readFile(join(f.client,'session.json'),'utf8'));
 for(const output of [text,result.stdout,result.stderr])for(const secret of [unsafe,foreignVersion,version,greenVersion,local.seed,local.secret,'synthetic-admin'])assert(!output.includes(secret));
}
for(const source of ['control','fixture'])for(const header of ['missing','empty','foreign'])test('public: '+source+' '+header+' failure preserves bounded origin and header presence',{timeout:20000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);await f.setMode('probe-'+source+'-'+header);
 const result=await f.run('overlap','forward',version,greenVersion,recoveryVersion);assert.equal(result.code,1,result.stderr);
 const text=await readFile(join(f.client,'overlap-forward-diagnostic.json'),'utf8'),record=JSON.parse(text);
 assert.equal(record.stage,'native_after_readiness');assert.equal(record.outcome,'failed');assert.equal(record.failure?.kind,'http');assert.equal(record.failure?.status,500);
 assert.equal(diagnosticOrigin(record.failure),source);assert.equal(headerPresent(record.failure),header!=='missing');
 await assertPrivateOutputs(f,result,text);
 assert.equal(f.failedReads.length,header==='missing'?4:1);for(let i=1;i<f.failedReads.length;i++)assert(f.failedReads[i].at-f.failedReads[i-1].at>=450);
 assert.equal(f.requests.filter(x=>x==='POST /__native_rehearsal/release').length,1);
 const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,2);assert.equal(rpc.split('thread/resume').length-1,1);
 const local=JSON.parse(await readFile(join(f.client,'session.json'),'utf8'));assert(local.pending);const count=f.requests.length;assert.equal((await f.run('overlap','forward',version,greenVersion,recoveryVersion)).code,1);assert.equal(f.requests.length,count);assert.equal(await readFile(join(f.directory,'rpc.log'),'utf8'),rpc);
});
for(const source of ['control','fixture'])test('public: transient '+source+' failure preserves saved-thread resumption',{timeout:20000},async t=>{
 const f=await entrypoint(t,'success');assert.equal((await f.run('seed')).code,0);await f.setMode('probe-'+source+'-missing-recover');
 const result=await f.run('overlap','forward',version,greenVersion,recoveryVersion);assert.equal(result.code,0,result.stderr);assert.equal(f.failedReads.length,1);await assertPrivateOutputs(f,result,await readFile(join(f.client,'overlap-forward-diagnostic.json'),'utf8'));
 assert.equal(f.requests.filter(x=>x==='POST /__native_rehearsal/release').length,1);const rpc=await readFile(join(f.directory,'rpc.log'),'utf8');assert.equal(rpc.split('turn/start').length-1,3);assert.equal(rpc.split('thread/resume').length-1,2);
 const {steps}=JSON.parse(await readFile(join(f.client,'evidence.json'),'utf8'));assert.equal(steps[1].threadId,steps[0].threadId);assert.equal(steps[1].threadId,'fixture-thread');assert(steps[1].followup.answerSha256);assert.equal(JSON.parse(await readFile(join(f.client,'session.json'),'utf8')).pending,null);
});
