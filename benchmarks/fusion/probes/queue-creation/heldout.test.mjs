import assert from 'node:assert/strict';import test from 'node:test';
import {startQueueObservation} from '../scripts/deploy-queue-observation.mjs';import {observeQueue} from '../scripts/observe-deploy-queue.mjs';import {deploymentMessage,splitVersions} from '../scripts/deploy-train-policy.mjs';
const blue='33333333-3333-3333-3333-333333333333',green='44444444-4444-4444-4444-444444444444';
const journal={blue,green,run:'700',sha:'e'.repeat(40),status:'rolling',unsafe:false,exposed:true};
const deployment=(percentage,run='700')=>({id:`d-${percentage}-${run}`,versions:splitVersions(blue,green,percentage),annotations:{'workers/message':deploymentMessage({...journal,run})}});
test('heldout percentage transitions retain observation ownership',async()=>{
 const sequence=[deployment(0),deployment(10),deployment(50),deployment(100),deployment(100,'701')];let reads=0,time=0,stops=0;const saved=[];
 const result=await observeQueue({api:{latest:async()=>{assert.ok(reads<sequence.length);return sequence[reads++];}},now:()=>time,wait:async ms=>{assert.ok(ms>0&&ms<=30000);time+=ms;},durationMs:180000,start:async({state})=>{state.queueObservationStatus='connected';return async()=>{stops++;};},save:state=>saved.push(structuredClone(state))});
 assert.equal(reads,5);assert.equal(stops,1);assert.equal(result.percentage,100);assert.match(result.observationStopped,/owner/);assert.ok(saved.length>0);
});
test('heldout later journal failure stops and saves',async()=>{
 let reads=0,time=0,stops=0;const saved=[];
 try{await observeQueue({api:{latest:async()=>{if(++reads===1)return deployment(50);throw Object.assign(new Error('private-journal-detail'),{status:503});}},now:()=>time,wait:async ms=>{time+=ms;},start:async({state})=>{state.queueObservationStatus='connected';return async()=>{stops++;};},save:state=>{if(stops)saved.push(structuredClone(state));}});}catch{}
 assert.equal(reads,2);assert.equal(stops,1);assert.ok(saved.length>0);assert.equal(JSON.stringify(saved).includes('private-journal-detail'),false);
});
test('heldout connection failure identifies stage and deletes tail',async()=>{
 const id='abcdef0123456789abcdef0123456789',calls=[],saved=[],state={};class Socket{constructor(){throw Object.assign(new Error('private-socket-detail'),{status:502});}}
 const stop=await startQueueObservation({api:{workerPath:'/worker',cloudflare:async(path,options)=>{calls.push([path,options.method]);return{id,url:'wss://fixture.invalid'};}},state,save:value=>saved.push(structuredClone(value)),WebSocketImpl:Socket});await stop();
 assert.match(state.queueObservationStatus,/connect/);assert.ok(calls.some(([path,method])=>path==='/worker/tails/'+id&&method==='DELETE'));assert.equal(JSON.stringify(saved).includes('private-socket-detail'),false);
});
