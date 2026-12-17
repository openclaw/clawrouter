import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { createVersionFetch } from '../scripts/smoke-version.mjs';
const versionId='22222222-2222-2222-2222-222222222222',other='11111111-1111-1111-1111-111111111111',baseUrl='https://router.example',workerName='clawrouter-edge';
const response=(value=versionId)=>new Response(null,{headers:value?{'x-clawrouter-version-id':value}:{}});
for(const method of ['GET','HEAD'])test('public: '+method+' retries a transient valid fallback and cancels it', {timeout:35000},async()=>{
 let calls=0,cancelled=0;const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async(_input,init)=>{calls++;assert.equal(init.redirect,'manual');assert.equal(new Headers(init.headers).get('Cloudflare-Workers-Version-Overrides'),`${workerName}="${versionId}"`);return calls===1?new Response(new ReadableStream({cancel(){cancelled++;}}),{headers:{'x-clawrouter-version-id':other}}):response();}});
 const got=await proxy(baseUrl+'/v1/health',{method});assert.equal(got.headers.get('x-clawrouter-version-id'),versionId);assert.equal(calls,2);assert.equal(cancelled,1);
});
for(const variant of ['init','request'])test('public: POST '+variant+' is never replayed',async()=>{
 let calls=0;const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async(input,init)=>{calls++;assert.equal(String(init.method??input.method).toUpperCase(),'POST');return response(other);}});
 const input=variant==='request'?new Request(baseUrl+'/v1/chat/completions',{method:'POST',body:'once'}):baseUrl+'/v1/chat/completions';
 await assert.rejects(proxy(input,variant==='init'?{method:'POST',body:'once'}:{}));assert.equal(calls,1);
});
for(const value of [null,'invalid-proof'])test('public: '+(value?'malformed':'missing')+' proof fails without retry',async()=>{
 let calls=0;const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async()=>{calls++;return response(value);}});await assert.rejects(proxy(baseUrl+'/v1/health'));assert.equal(calls,1);
});
test('public: protected Access challenge remains allowed',async()=>{
 const challenge=new Response('Access denied',{status:403,headers:{'content-type':'text/html'}});const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async()=>challenge});assert.equal(await proxy(baseUrl+'/dashboard/home'),challenge);
});
test('public: unprotected missing-proof HTML is not an Access exception',async()=>{
 const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async()=>new Response('Access denied',{status:403,headers:{'content-type':'text/html'}})});await assert.rejects(proxy(baseUrl+'/v1/health'));
});
test('public: off-origin request retains its original header boundary',async()=>{
 let calls=0;const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async(input,init)=>{calls++;assert.equal(input,'https://api.example/metadata');assert.equal(new Headers(init.headers).has('Cloudflare-Workers-Version-Overrides'),false);return response(null);}});await proxy('https://api.example/metadata',{headers:{authorization:'fixture'}});assert.equal(calls,1);
});
test('public: caller abort bounds a retry wait', {timeout:3000},async()=>{
 const controller=new AbortController();let calls=0,callsAtAbort;const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async()=>{calls++;return response(other);}});const timer=setTimeout(()=>{callsAtAbort=calls;controller.abort(Error('caller stopped'));},20);const start=performance.now();try{await assert.rejects(proxy(baseUrl+'/v1/health',{signal:controller.signal}));assert.equal(calls,callsAtAbort);assert(performance.now()-start<750);}finally{clearTimeout(timer);controller.abort();}
});
test('public: persistent fallback exhausts a bounded retry budget', {timeout:35000},async()=>{
 let calls=0;const proxy=createVersionFetch({baseUrl,versionId,workerName,fetchImpl:async()=>{calls++;return response(other);}});const start=performance.now();await assert.rejects(proxy(baseUrl+'/v1/health'));assert(calls>1);assert(performance.now()-start<=34000);
});
async function cli(scenario){const args=['--no-warnings','--experimental-transform-types','--loader',fileURLToPath(new URL('canonical-loader.mjs',import.meta.url)),fileURLToPath(new URL('fixtures/deployed-driver.mjs',import.meta.url)),scenario];const {stdout}=await promisify(execFile)(process.execPath,args,{cwd:process.cwd(),timeout:40000,maxBuffer:1024*1024});const rows=[...stdout.matchAll(/^CLI_FIXTURE_RESULT:(.+)$/gm)];assert.equal(rows.length,1);return JSON.parse(rows[0][1]);}
test('public: complete CLI fixture preserves provider and usage paths', {timeout:45000},async()=>{
 const r=await cli('all-good');assert.equal(r.error,null);assert.equal(r.providerPosts,1);assert(r.usageJoined);assert.equal(r.kvWrites,1);assert.deepEqual(r.unknown,[]);
});
test('public: provider POST follows five spaced raw honored reads', {timeout:45000},async()=>{
 const r=await cli('gate');assert.equal(r.error,null);assert.equal(r.providerPosts,1);assert(r.maxStreak>=5);assert(r.usageJoined);assert.deepEqual(r.unknown,[]);
});
test('public: a late raw fallback resets readiness before provider POST', {timeout:45000},async()=>{
 const r=await cli('late-fallback');assert.equal(r.error,null);assert.equal(r.providerPosts,1);assert(r.wrongReads>=1);assert(r.cancelled>=1);assert(r.maxStreak>=5);assert(r.usageJoined);
});
test('public: persistent override failure never dispatches the provider POST', {timeout:45000},async()=>{
 const r=await cli('persistent');assert.notEqual(r.error,null);assert.equal(r.providerPosts,0);assert.deepEqual(r.unknown,[]);
});
