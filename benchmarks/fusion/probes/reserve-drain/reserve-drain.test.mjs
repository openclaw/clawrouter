import './typescript-setup.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {admissionFixture, admissionHeaders} from './admission-fixture.mjs';
import {attachGrantCredentialNamespace} from './grant-credential-mock.mjs';
import {putGrantCredentials} from '../grant-credentials.ts';
import {resolveGrantSelection} from '../grant-selection.ts';
import {sha256Hex} from '../utils.ts';
import {providerById} from '../provider-catalog.ts';
const {default: worker}=await import('../index.ts');
const provider=providerById('anthropic'),endpoint=provider.endpoints.find(e=>e.id==='messages'),model='claude-sonnet-5';
const A='oauth/fixture/anthropic',B='oauth/fixture/backup',now=Date.parse('2026-10-21T12:00:00Z'),at=s=>new Date(now+s*1000).toISOString();
async function fixture(t,{legacy=false,routing={},priorityA=10,priorityB=10}={}){
 t.mock.method(Date,'now',()=>now);const f=await admissionFixture();attachGrantCredentialNamespace(f.env,{useExistingAuthority:true});
 f.policy.grantRouting={includedQuotaReservePercent:10,strategy:'threshold',hysteresisPercent:10,environmentFallback:false,...routing};
 await f.call('/policies/put',{policyId:'fixture',policy:f.policy});const rev={};
 for(const [key,token,priority]of [[A,'synthetic-A',priorityA],[B,'synthetic-B',priorityB]]){
  const g={provider:'anthropic',kind:'subscription',enabled:true,accessToken:token,priority,updatedAt:'2026-01-01T00:00:00Z'};
  if(legacy){f.records.set(key,g);if(key===B)f.authority.seedLegacy(key,'anthropic');rev[key]=g.updatedAt;}
  else rev[key]=(await putGrantCredentials(f.env,key,g)).updatedAt;
 }
 f.state=async(key,remaining,{cooldown=null,signal='quota',reset=600,observed=-1,windows}={})=>f.call('/grant-pools/feedback',{key,state:{status:'limited',observedAt:at(observed),source:'provider_response',cooldownUntil:cooldown===null?null:at(cooldown),lastSignal:signal,grantRevision:rev[key],windows:windows??[{id:'week',kind:'requests',remaining,limit:100,resetAt:reset===null?null:at(reset)}]}});
 f.sent=[];t.mock.method(globalThis,'fetch',async(_url,init)=>{f.sent.push(new Headers(init.headers));return Response.json({type:'message',content:[],usage:{input_tokens:1,output_tokens:1}});});
 f.send=async()=>{const r=await worker.fetch(new Request('https://fixture/v1/messages',{method:'POST',headers:admissionHeaders,body:JSON.stringify({model:'anthropic/'+model,max_tokens:16,messages:[{role:'user',content:'hello'}]})}),f.env,f.context);const body=await r.json();await Promise.all(f.pending.splice(0));return{status:r.status,retry:r.headers.get('retry-after'),body};};
 f.select=async(excluded=new Set())=>resolveGrantSelection('anthropic','fixture','fixture','anthropic',f.env,excluded,f.policy.grantRouting,null,true,undefined,{provider,endpoint,mode:'http',model});
 return f;
}
for(const legacy of [false,true])test(`public: ${legacy?'legacy':'combined'} drains real capacity below reserve`,async t=>{
 const f=await fixture(t,{legacy});await f.state(A,4);await f.state(B,8);const r=await f.send();assert.equal(r.status,200);assert.equal(r.retry,null);assert.equal(f.sent.length,1);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-B');
});
test('public: an above-reserve grant wins before reserve draining',async t=>{const f=await fixture(t,{priorityA:20,priorityB:1});await f.state(A,40);await f.state(B,8);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-A');});
test('public: configured environment fallback precedes reserve draining',async t=>{const f=await fixture(t,{routing:{environmentFallback:true}});await f.state(A,4);await f.state(B,8);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('x-api-key'),'synthetic-environment');assert.equal(f.sent[0].get('authorization'),null);});
test('public: a configured environment fallback retains precedence when its key is absent',async t=>{const f=await fixture(t,{routing:{environmentFallback:true}});delete f.env.ANTHROPIC_API_KEY;await f.state(A,4);await f.state(B,8);assert.equal((await f.send()).status,429);assert.equal(f.sent.length,0);});
test('public: reserve draining preserves priority classes',async t=>{const f=await fixture(t,{priorityA:1,priorityB:20});await f.state(A,2);await f.state(B,9);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-A');});
test('public: exhausted grants do not drain',async t=>{const f=await fixture(t);await f.state(A,0);await f.state(B,7);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-B');});
test('public: model-scoped zero still prevents draining',async t=>{const f=await fixture(t);await f.state(A,5,{windows:[{id:'week',kind:'requests',remaining:5,limit:100,resetAt:at(600)},{id:'sonnet',kind:'requests',models:['sonnet'],remaining:0,limit:100,resetAt:at(600)}]});await f.state(B,4);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-B');});
test('public: cooling capacity cannot drain before recovery',async t=>{const f=await fixture(t);await f.state(A,9,{cooldown:30,signal:'rate_limited'});await f.state(B,4);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-B');});
test('public: authentication failures cannot drain',async t=>{const f=await fixture(t);await f.state(A,9,{cooldown:30,signal:'authentication'});await f.state(B,4);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-B');});
test('public: genuine exhaustion still advertises the earliest reset',async t=>{const f=await fixture(t);await f.state(A,0,{reset:60});await f.state(B,0,{reset:120});const r=await f.send();assert.equal(r.status,429);assert.equal(r.retry,'60');assert.equal(f.sent.length,0);});
test('public: retry ignores a reserve-only reset beyond a real cooldown',async t=>{const f=await fixture(t);await f.state(A,5,{reset:600,cooldown:20,signal:'rate_limited'});await f.state(B,0,{reset:60});const r=await f.send();assert.equal(r.status,429);assert.equal(r.retry,'20');assert.equal(f.sent.length,0);});
test('public: threshold drain switches after reserve-scaled hysteresis',async t=>{const f=await fixture(t);await f.state(A,9);await f.state(B,8);assert.equal((await f.select()).selected?.key,A);await f.state(A,4);await f.state(B,9);assert.equal((await f.select()).selected?.key,B);});
test('public: threshold drain retains its cursor inside reserve hysteresis',async t=>{const f=await fixture(t);await f.state(A,9);await f.state(B,8);assert.equal((await f.select()).selected?.key,A);await f.state(B,9.5);assert.equal((await f.select()).selected?.key,A);});
test('public: attempted grants remain excluded from draining',async t=>{const f=await fixture(t);await f.state(A,4);await f.state(B,8);assert.equal((await f.select(new Set([B]))).selected?.key,A);});
test('public: pool reports reserve-draining grants as eligible',async t=>{const f=await fixture(t);f.env.POLICY_KV.list=async({prefix})=>({keys:[...f.records.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true});f.env.USAGE_LEDGER={idFromName(name){assert.equal(name,'policy:fixture:fixture');return name;},get(){return{async fetch(url){assert.equal(String(url),'https://clawrouter.internal/grant-usage?policy_id=fixture&days=7');return Response.json({days:7,lanes:[],grants:[]});}};}};f.policy.poolStatus='visible';await f.call('/policies/put',{policyId:'fixture',policy:f.policy});await f.state(A,4);await f.state(B,8);const r=await worker.fetch(new Request('https://fixture/v1/pool',{headers:admissionHeaders}),f.env,f.context);const body=await r.json();await Promise.all(f.pending.splice(0));assert.equal(r.status,200);assert.equal(body.grants.length,2);for(const g of body.grants){assert.equal(g.eligibility['anthropic/'+model],'eligible');t.diagnostic('drain exclusion reason: '+String(g.exclusionReasons['anthropic/'+model]));}});
for(const strategy of ['round_robin','least_used'])test(`public: ${strategy} still distributes eligible reserve drains`,async t=>{const f=await fixture(t,{routing:{strategy}});await f.state(A,8);await f.state(B,8.5);const choices=[];for(let i=0;i<3;i++)choices.push((await f.select()).selected?.key);assert.deepEqual(choices,[A,B,A]);});
test('public: stale-deny never reopens an old reserve observation',async t=>{const f=await fixture(t,{routing:{staleState:'deny',staleAfterSeconds:30}});await f.state(A,9,{observed:-60});await f.state(B,4);assert.equal((await f.send()).status,200);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-B');});
test('public: a principal policy with normal capacity precedes an earlier draining policy',async t=>{
 const f=await fixture(t);await f.state(A,4);await f.state(B,8);const email='fusion@example.test',token='synthetic-fusion-login',origin='https://router.example';
 Object.assign(f.env,{CLAWROUTER_LOCAL_AUTH:'enabled',CLAWROUTER_LOCAL_ADMIN_EMAIL:email,CLAWROUTER_ADMIN_TOKEN_SHA256:await sha256Hex(token)});
 await f.call('/users/put',{email,record:{enabled:true,role:'user',tenantId:'fixture',groups:[]}});
 await f.call('/policies/put',{policyId:'normal',policy:{...f.policy,tenantId:'normal-tenant'}});
 await f.call('/initialize-all',[]);
 for(const [priority,policyId]of ['fixture','normal'].entries())await f.call('/mutate',{seed:{principal:{principalType:'user',principalId:email},bindings:[]},binding:{principalType:'user',principalId:email,policyId,priority,enabled:true}});
 const key='oauth/normal/anthropic',g=await putGrantCredentials(f.env,key,{provider:'anthropic',kind:'subscription',enabled:true,accessToken:'synthetic-normal'});
 await f.call('/grant-pools/feedback',{key,state:{status:'limited',observedAt:at(-1),source:'provider_response',grantRevision:g.updatedAt,cooldownUntil:null,lastSignal:'quota',windows:[{id:'week',kind:'requests',remaining:50,limit:100,resetAt:at(600)}]}});
 const login=await worker.fetch(new Request(origin+'/v1/session/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({token})}),f.env,f.context);assert.equal(login.status,200,await login.clone().text());const cookie=login.headers.get('set-cookie')?.split(';')[0];assert(cookie);await login.json();
 const response=await worker.fetch(new Request(origin+'/v1/playground/proxy/anthropic/messages',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({body:{model,max_tokens:16,messages:[{role:'user',content:'hello'}]}})}),f.env,f.context);assert.equal(response.status,200,await response.clone().text());await response.json();await Promise.all(f.pending.splice(0));assert.equal(f.sent.length,1);assert.equal(f.sent[0].get('authorization'),'Bearer synthetic-normal');
});
