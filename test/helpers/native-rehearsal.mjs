import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const worker='clawrouter-native-qualification-abcdef012345',origin='https://'+worker+'.fixture.workers.dev';
const sha='c'.repeat(64),seed='a'.repeat(64),hash=x=>createHash('sha256').update(x).digest('hex');
const config=()=>({schema:1,worker,origin,createdAt:Date.now()-1000,expiresAt:Date.now()+600000,maxStarts:24,maxRequests:8});
const env=()=>({NATIVE_REHEARSAL:JSON.stringify(config()),NATIVE_REHEARSAL_STATE:{},LARGE_HTTP_ORIGIN:origin,CLAWROUTER_PUBLIC_ORIGIN:origin,LARGE_HTTP_CAPACITY:'8',LARGE_HTTP_TESTING:'1'});
const require=createRequire(import.meta.resolve('wrangler/package.json')),{build}=require('esbuild'),{Miniflare,convertV4MiniflareOptions}=require('miniflare');
export async function hostedBoundaryFixture(t,{outboundService=async()=>new Response(null,{status:403}),versionId,setupFault}={}){
 const directory=await mkdtemp(join(tmpdir(),'native-rehearsal-test-'));let mf;
 t.after(async()=>{await mf?.dispose();await rm(directory,{recursive:true,force:true});});
 // Faults enter only this local test build, never deployed fixture code/config.
 const faultSource=setupFault?`import {NativeRehearsalState as Journal} from './worker/native-rehearsal/state.ts';
 export class NativeRehearsalState extends Journal {
  testCount; constructor(ctx,e){
   let count=0,transactions=0;const fault=${JSON.stringify(setupFault)};
   const fail=()=>{count++;throw Object.assign(Error(fault.message??'Worker not found.'),{retryable:fault.retryable,overloaded:fault.overloaded});};
   const storage=new Proxy(ctx.storage,{get(s,k){
    if(k==='transaction')return (...args)=>{transactions++;if(fault.stage==='claim'&&transactions===1||fault.stage==='ready'&&transactions===2)fail();return s.transaction(...args);};
    if(k==='setAlarm')return (...args)=>{if(fault.stage==='alarm')fail();return s.setAlarm(...args);};
    const v=Reflect.get(s,k,s);return typeof v==='function'?v.bind(s):v;
   }});
   const kv=new Proxy(e.POLICY_KV,{get(s,k){
    if(k==='put')return (key,...args)=>{if(fault.stage===({'policies/rehearsal':'policy','credentials/rehearsal':'credential','connections/openai':'connection'})[key])fail();return s.put(key,...args);};
    const v=Reflect.get(s,k,s);return typeof v==='function'?v.bind(s):v;
   }});
   const ns=e.GRANT_CREDENTIALS,grants={idFromName:key=>ns.idFromName(key),get:id=>{
    const stub=ns.get(id);return {fetch:(...args)=>{if(['grant_primary','grant_alternate'].includes(fault.stage)&&id.toString()===ns.idFromName('oauth/rehearsal/'+fault.stage.slice(6)).toString())fail();return stub.fetch(...args);}};
   }};
   super(ctx,{...e,POLICY_KV:kv,GRANT_CREDENTIALS:grants});
   Object.defineProperty(this,'ctx',{value:new Proxy(ctx,{get(s,k){if(k==='storage')return storage;const v=Reflect.get(s,k,s);return typeof v==='function'?v.bind(s):v;}})});
   this.testCount=()=>count;
  }
  async fetch(r){if(new URL(r.url).pathname==='/test-fault-count')return Response.json({count:this.testCount()});return super.fetch(r);}
 }
 `:'';
 const bundle=await build({stdin:{contents:faultSource+
  "export * from './worker/native-rehearsal-entry.ts';import handler from './worker/native-rehearsal-entry.ts';import {largeHttpService} from './worker/large-http/service.ts';import {upstreamKey} from './worker/native-rehearsal/contract.ts';export default {queue:handler.queue,async fetch(r,e,c){const p=new URL(r.url).pathname;if(p.startsWith('/__large_http/'))return largeHttpService(r,{...e,LARGE_HTTP_TOKEN:'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',LARGE_HTTP_POOL:{},LARGE_HTTP_SLOTS:{getByName:()=>({fetch:()=>Response.json({authorized:true,boot:'fixture',phase:'ready'})})}});if(p==='/test-upstream'||p==='/v1/native/openai/v1/responses'){const h=new Headers(r.headers);h.set('authorization','Bearer '+upstreamKey);return c.exports.NativeRehearsalEgress({props:{slot:0,generation:1,runtimeSha:'"+sha+"'}}).fetch(new Request('https://api.openai.com/v1/responses',new Request(r,{headers:h})));}if(p==='/test-egress')return c.exports.NativeRehearsalEgress({props:{slot:0,generation:1,runtimeSha:'"+sha+"'}}).fetch(new Request(r.headers.get('x-test-url'),r));if(p==='/test-bootstrap')return c.exports.NativeRehearsalDeny({props:{slot:0,generation:1,runtimeSha:'"+sha+"'}}).fetch(new Request(r.headers.get('x-test-url'),r));if(p==='/test-denied'){return c.exports.NativeRehearsalEgress({props:{slot:0,generation:1,runtimeSha:'"+sha+"'}}).fetch(new Request(r.headers.get('x-test-url'),r));}return handler.fetch(r,e,c);}};",
  resolveDir:process.cwd(),loader:'ts'},bundle:true,format:'esm',write:false,platform:'browser',external:['cloudflare:workers'],logLevel:'silent'});
 const outbound=[];
 mf=new Miniflare(convertV4MiniflareOptions({resourceTmpPath:directory,workers:[{name:'fixture',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-06-05',compatibilityFlags:['enable_request_signal'],bindings:{...Object.fromEntries(Object.entries(env()).filter(([k])=>k!=='NATIVE_REHEARSAL_STATE')),...(versionId?{CF_VERSION_METADATA:{id:versionId}}:{}),CLAWROUTER_ADMIN_TOKEN_SHA256:hash('synthetic-admin'),LARGE_HTTP_ENABLED:'0'},kvNamespaces:['POLICY_KV'],durableObjects:{NATIVE_REHEARSAL_STATE:{className:'NativeRehearsalState',useSQLite:true},ACCESS_CONTROL:{className:'PolicyBindingIndexObject',useSQLite:true},BUDGET_LEDGER:{className:'BudgetLedgerObject',useSQLite:true},USAGE_LEDGER:{className:'UsageLedgerObject',useSQLite:true},GRANT_CREDENTIALS:{className:'GrantCredentialObject',useSQLite:true}},queueProducers:{USAGE_QUEUE:'usage'},queueConsumers:{usage:{maxBatchSize:1,maxBatchTimeout:0}},outboundService:async r=>{outbound.push(r.url);return outboundService(r);}}]}));
 await mf.ready;
 const call=(op,value={},auth='synthetic-admin')=>mf.dispatchFetch(origin+'/__native_rehearsal/'+op,{method:'POST',headers:{authorization:'Bearer '+auth},body:JSON.stringify(value)});
 return {mf,call,outbound,directory,origin};
}
