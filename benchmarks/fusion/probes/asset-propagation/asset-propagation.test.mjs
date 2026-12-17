import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyConsoleAssets } from '../scripts/deploy-console-assets.mjs';
const version='22222222-2222-2222-2222-222222222222',other='11111111-1111-1111-1111-111111111111';
const bytes=Buffer.from('public asset fixture'),asset={path:'/assets/index-Green123.js',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
const options={assets:[asset],baseUrl:'https://router.example',version};
function evidence(error){const seen=new Set();function visit(value){if(value===null||['string','number','boolean'].includes(typeof value))return value;if(!value||typeof value!=='object'||seen.has(value))return undefined;seen.add(value);return Object.fromEntries(Object.getOwnPropertyNames(value).filter(key=>key!=='stack').map(key=>[key,visit(value[key])]));}return JSON.stringify(visit(error));}
async function failure(fetchImpl,expected){let calls=0,caught;try{await verifyConsoleAssets({...options,fetchImpl:async(...args)=>{calls++;return fetchImpl(...args);}});}catch(error){caught=error;}assert(caught instanceof Error);const detail=evidence(caught);assert(detail.includes(asset.path),'retain the failing asset path');for(const item of expected)assert(detail.includes(item));assert(!detail.includes('PRIVATE_BODY_FIXTURE')&&!detail.includes('PRIVATE_TRANSPORT_FIXTURE')&&!detail.includes('PRIVATE_HEADER_FIXTURE'));return calls;}
test('public: a successful wrong-runtime read may converge to exact selected bytes',{timeout:35000},async()=>{
 let calls=0,cancelled=0;await verifyConsoleAssets({...options,fetchImpl:async(url,init)=>{assert.equal(url,options.baseUrl+asset.path);assert.equal(init.redirect,'error');assert.equal(new Headers(init.headers).get('Cloudflare-Workers-Version-Overrides'),`clawrouter-edge="${version}"`);assert(init.signal instanceof AbortSignal);calls++;if(calls===1)return new Response(new ReadableStream({cancel(){cancelled++;}}),{headers:{'x-clawrouter-version-id':other}});return new Response(bytes,{headers:{'x-clawrouter-version-id':version}});}});assert.equal(calls,2);assert.equal(cancelled,1);
});
test('public: persistent valid mismatch exhausts the per-asset deadline with metadata',{timeout:35000},async()=>{
 const start=performance.now();let calls=0,caught;
 try{await verifyConsoleAssets({...options,fetchImpl:async()=>{calls++;return new Response('PRIVATE_BODY_FIXTURE',{headers:{'x-clawrouter-version-id':other}});}});}catch(error){caught=error;}
 assert(caught instanceof Error);assert(calls>=1);assert(performance.now()-start<=34000);const detail=evidence(caught);assert(detail.includes(asset.path)&&detail.includes(other)&&detail.includes('200'));assert(!detail.includes('PRIVATE_BODY_FIXTURE'));
});
for(const [name,status,header]of [['HTTP failure',503,other],['missing version',200,null],['malformed version',200,'PRIVATE_HEADER_FIXTURE']])test('public: '+name+' is fatal without retry',async()=>{
 const calls=await failure(async()=>new Response('PRIVATE_BODY_FIXTURE',{status,headers:header?{'x-clawrouter-version-id':header}:{}}),[String(status),...(header&&name!=='malformed version'?[header]:[])]);assert.equal(calls,1);
});
test('public: selected runtime with wrong bytes is fatal and content-free',async()=>{
 const calls=await failure(async()=>new Response('PRIVATE_BODY_FIXTURE',{headers:{'x-clawrouter-version-id':version}}),['200',version]);assert.equal(calls,1);
});
test('public: transport failure is fatal without exposing exception text',async()=>{
 const calls=await failure(async()=>{throw Error('PRIVATE_TRANSPORT_FIXTURE');},[]);assert.equal(calls,1);
});
test('public: legacy null-header reads still require exact bytes',async()=>{
 let calls=0;await verifyConsoleAssets({...options,legacy:true,fetchImpl:async()=>{calls++;return new Response(bytes);}});assert.equal(calls,1);
});
test('public: legacy probe assets remain skipped',async()=>{
 await verifyConsoleAssets({...options,assets:[{...asset,probe:true}],legacy:true,fetchImpl:async()=>assert.fail('legacy probe must be skipped')});
});

for(const phase of ['fetch','body'])test('public: stalled '+phase+' is bounded and preserves safe metadata',{timeout:35000},async()=>{
 let cleanup=()=>{};const start=performance.now(),keepalive=setInterval(()=>{},1000);
 try{const calls=await failure(async(_url,init)=>{
   assert(init.signal instanceof AbortSignal);
   if(phase==='fetch')return new Promise((_resolve,reject)=>{const abort=()=>reject(Error('PRIVATE_TRANSPORT_FIXTURE'));init.signal.addEventListener('abort',abort,{once:true});cleanup=()=>init.signal.removeEventListener('abort',abort);});
   let control;const stream=new ReadableStream({start(value){control=value;}});const abort=()=>control.error(Error('PRIVATE_BODY_FIXTURE'));init.signal.addEventListener('abort',abort,{once:true});cleanup=()=>init.signal.removeEventListener('abort',abort);
   return new Response(stream,{headers:{'x-clawrouter-version-id':version}});
 },phase==='body'?['200',version]:[]);assert.equal(calls,1);assert(performance.now()-start<=34000);
 }finally{cleanup();clearInterval(keepalive);}
});
