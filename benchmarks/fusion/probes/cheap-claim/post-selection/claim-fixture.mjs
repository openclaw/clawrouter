import assert from 'node:assert/strict';
import {createIsolatedResources,qualificationIdentity} from '../scripts/deploy-release-resources.mjs';
export async function exercise(options={}) {
 const env={GITHUB_REPOSITORY:'openclaw/clawrouter',GITHUB_SHA:'a'.repeat(40),GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',CLOUDFLARE_ACCOUNT_ID:'e'.repeat(32),CLOUDFLARE_API_TOKEN:'fixture-token'};
 const identity=qualificationIdentity(env),namespace='f'.repeat(32),prefix='/client/v4/accounts/'+identity.account;
 let clock=0,claim=null,namespaceExists=!!options.foreignNamespace,bucketExists=false,calls=0;
 const queues=[],logs=[],unexpected=[],journal=[],violations=[];
 const expectedOwner={schema:1,repository:env.GITHUB_REPOSITORY,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,source:env.GITHUB_SHA,worker:identity.worker,queueCustody:1};
 const stats={claimObserved:false,claimWrites:[],namespacePosts:0,queuePosts:0,bucketPosts:0,reads:0,waits:[]};
 const json=(result,status=200)=>Response.json({success:status<400,result,...(status>=400?{errors:(options.errorCodes??[options.errorCode??10013]).map(code=>({code,message:'FIXTURE_PRIVATE_MESSAGE'}))}:{})},{status});
 const unstableError=()=>{const error=Error('FIXTURE_PRIVATE_TRANSPORT');for(const [key,value] of [['status',403],['code',10013]]){let reads=0;Object.defineProperty(error,key,{get(){return ++reads===1?value:'FIXTURE_PRIVATE_CODE';}});}return error;};
 const fetchImpl=async(input,init={})=>{
  assert(++calls<4000,'fixture request limit');const url=new URL(input);assert.equal(url.origin,'https://api.cloudflare.com');assert(url.pathname.startsWith(prefix));const route=url.pathname.slice(prefix.length),method=init.method??'GET';assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-token');
  if(method==='GET')stats.reads++;
  if(route==='/storage/kv/namespaces'&&method==='GET')return json(namespaceExists?[{id:namespace,title:identity.kv}]:[]);
  if(route==='/storage/kv/namespaces'&&method==='POST'){stats.namespacePosts++;namespaceExists=true;if(options.namespaceGetter)throw unstableError();if(options.namespaceAckLost)throw Error('FIXTURE_PRIVATE_TRANSPORT');return json({id:namespace,title:identity.kv});}
  if(route==='/storage/kv/namespaces/'+namespace+'/values/release-owner'){
   if(method==='GET'){if(claim===null)return json(null,404);try{assert.deepEqual(JSON.parse(claim),expectedOwner);stats.claimObserved=true;}catch{if(!options.foreignAfterRefusal)violations.push('wrong owner observed');}return new Response(claim);}
   if(method==='PUT'){
    assert.equal(new Headers(init.headers).get('content-type'),'application/octet-stream');stats.claimWrites.push({at:clock,body:String(init.body)});
    try{assert.deepEqual(JSON.parse(String(init.body)),expectedOwner);}catch{violations.push('wrong claim bytes');}
    const n=stats.claimWrites.length;
    if(options.foreignAfterRefusal&&n===1){claim=JSON.stringify({...expectedOwner,run:'999'});return json(null,404);}
    if(options.foreignAfterRefusal&&n>1)violations.push('foreign claim overwritten');
    if(options.claimGetter)throw unstableError();
    if(options.errorProperties)throw Object.assign(Error('FIXTURE_PRIVATE_TRANSPORT'),{providerCodes:'FIXTURE_PRIVATE_MESSAGE'});
    if(options.ackLostEmpty)throw Error('FIXTURE_PRIVATE_TRANSPORT');
    if(options.ackLost){claim=String(init.body);throw Error('FIXTURE_PRIVATE_TRANSPORT');}
    if(options.status&&options.status!==404)return json(null,options.status);
    if(n<=(options.refusals??0))return json(null,404);
    claim=String(init.body);return json(null);
   }
  }
  if(route==='/queues'&&method==='GET')return json(queues);
  if(route==='/queues'&&method==='POST'){stats.queuePosts++;if(!stats.claimObserved)violations.push('queue before observed claim');if(options.queue404)return json(null,404);const value={queue_id:'fixture-queue-'+stats.queuePosts,queue_name:JSON.parse(init.body).queue_name};queues.push(value);return json(value);}
  if(route.startsWith('/queues/')&&method==='GET')return json(queues.find(q=>route==='/queues/'+q.queue_id)??null,queues.some(q=>route==='/queues/'+q.queue_id)?200:404);
  if(route==='/r2/buckets/'+identity.bucket&&method==='GET')return bucketExists?json({name:identity.bucket}):json(null,404);
  if(route==='/r2/buckets'&&method==='POST'){stats.bucketPosts++;if(!stats.claimObserved)violations.push('bucket before observed claim');bucketExists=true;return json({name:identity.bucket});}
  if(route==='/workers/scripts/'+identity.worker+'/settings'&&method==='GET')return json(null,404);
  if(route==='/containers/applications'&&method==='GET')return json([]);
  unexpected.push(method+' '+route);throw Error('unexpected fixture request');
 };
 const saved={log:console.log,warn:console.warn,error:console.error};for(const key of Object.keys(saved))console[key]=(...args)=>logs.push(args.map(String).join(' '));
 let ok=false,error=null;
 try{const resources=createIsolatedResources({env,identity,fetchImpl,now:()=>clock,wait:async ms=>{assert(Number.isFinite(ms)&&ms>0&&ms<=300000);assert(stats.waits.length<700,'fixture wait limit');stats.waits.push(ms);clock+=ms;},save:async value=>journal.push(structuredClone(value))});await resources.provision();ok=true;}catch(e){error=e.message;}finally{Object.assign(console,saved);}
 assert.deepEqual(unexpected,[]);assert.deepEqual(violations,[]);assert(!logs.join('\n').includes('FIXTURE_PRIVATE_MESSAGE'));assert(!logs.join('\n').includes('FIXTURE_PRIVATE_TRANSPORT'));assert(!logs.join('\n').includes('fixture-token'));assert(!logs.join('\n').includes('FIXTURE_PRIVATE_CODE'));
 return{ok,error,clock,logs,stats,journal};
}
