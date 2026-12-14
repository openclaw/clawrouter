import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {hostedBoundaryFixture} from './helpers/native-rehearsal.mjs';
import {fixtureSetupStages,fixtureSetupFailure,fixtureSetupStageHeader,fixtureSetupErrorHeader} from '../shared/native-rehearsal-setup.ts';

const hash=x=>createHash('sha256').update(x).digest('hex');
const input={seedHash:hash('synthetic-seed'),credentialHash:hash('synthetic-client')};
const privateText='fixture-private-error-never-retained';
for(const stage of fixtureSetupStages)test('real fixture reports setup failure at '+stage,{timeout:30000},async t=>{
 const f=await hostedBoundaryFixture(t,{setupFault:{stage}});
 const response=await f.call('setup',input);
 assert.equal(response.status,500);assert.equal(response.headers.get(fixtureSetupStageHeader),stage,await response.clone().text());
 assert.equal(response.headers.get(fixtureSetupErrorHeader),'worker_not_found');
 assert.deepEqual(await response.json(),{error:{code:'synthetic_setup_failed'}});
 const ns=await f.mf.getDurableObjectNamespace('NATIVE_REHEARSAL_STATE','fixture'),stub=ns.get(ns.idFromName('native-rehearsal'));
 const count=async()=>(await(await stub.fetch('https://rehearsal/test-fault-count')).json()).count;
 assert.equal(await count(),1,'failed operation is attempted once');
 if(stage!=='claim'){
  assert.equal((await f.call('setup',input)).status,409,'partial initialization remains owned');
  assert.equal(await count(),1,'duplicate setup does not replay dependency calls');
 }
 assert.deepEqual(f.outbound,[]);
 t.diagnostic(JSON.stringify({surface:'workerd HTTP/DO fixture',stage,status:500,category:'worker_not_found',failedOperationCalls:1,replayed:false,externalRequests:0}));
});
test('real fixture does not disclose arbitrary dependency errors',{timeout:30000},async t=>{
 const f=await hostedBoundaryFixture(t,{setupFault:{stage:'policy',message:privateText}}),r=await f.call('setup',input);
 assert.equal(r.status,500);assert.equal(r.headers.get(fixtureSetupErrorHeader),'unclassified');
 assert(!JSON.stringify([...r.headers]).includes(privateText));assert(!(await r.text()).includes(privateText));
 assert.equal((await f.call('setup',input)).status,409);
});
test('setup classification uses a closed vocabulary and does not infer retry permission',()=>{
 for(const error of [null,undefined,privateText,Error(privateText),{message:'Worker not found. '+privateText}])assert.equal(fixtureSetupFailure(error),'unclassified');
 assert.equal(fixtureSetupFailure(Error('Worker not found.')),'worker_not_found');
 assert.equal(fixtureSetupFailure({retryable:true,message:privateText}),'retryable');
 assert.equal(fixtureSetupFailure({overloaded:true,retryable:true}),'overloaded');
 assert.equal(fixtureSetupFailure({retryable:'true',overloaded:1}),'unclassified');
});
