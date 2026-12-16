import assert from 'node:assert/strict';
import test from 'node:test';
import {FusionTimingError,measureFusionOperation} from '../scripts/fusion-operation-timing.mjs';
const clock = (...values) => () => values.shift();
test('records completion before returning the original value',async()=>{
 const result={passed:false};const events=[];
 assert.equal(await measureFusionOperation(()=>result,async e=>{await Promise.resolve();events.push(e);},{now:clock(10,17)}),result);
 assert.deepEqual(events,[{status:'completed',elapsedMs:7}]);assert.ok(Object.isFrozen(events[0]));
});
test('records a rejected operation and preserves its error identity',async()=>{
 const failure=new Error('verification failed'),events=[];
 await assert.rejects(()=>measureFusionOperation(async()=>{throw failure;},e=>events.push(e),{now:clock(5,13)}),e=>e===failure);
 assert.deepEqual(events,[{status:'failed',elapsedMs:8}]);
});
test('primitive rejection including undefined is not confused with completion',async()=>{
 const events=[];let caught=false;
 try{await measureFusionOperation(()=>Promise.reject(undefined),e=>events.push(e),{now:clock(0,0)});}catch(e){caught=true;assert.equal(e,undefined);}
 assert.ok(caught);assert.deepEqual(events,[{status:'failed',elapsedMs:0}]);
});
test('recording failure cannot trigger an implicit repeat or hide completed work',async()=>{
 const failure=new Error('disk full');let calls=0;
 await assert.rejects(()=>measureFusionOperation(()=>{calls++;return 1;},()=>{throw failure;},{now:clock(0,1)}),e=>{
  assert.ok(e instanceof FusionTimingError);assert.equal(e.phase,'record');assert.equal(e.operationStatus,'completed');assert.equal(e.elapsedMs,1);assert.deepEqual(e.errors,[failure]);return true;
 });assert.equal(calls,1);
});
test('both operation and recording failures are retained',async()=>{
 const original=new Error('operation'),record=new Error('record');
 await assert.rejects(()=>measureFusionOperation(()=>{throw original;},()=>{throw record;},{now:clock(1,3)}),e=>{
  assert.equal(e.operationStatus,'failed');assert.deepEqual(e.errors,[original,record]);assert.equal(e.cause,record);return true;
 });
});
test('invalid start time prevents execution; invalid end preserves operation status',async()=>{
 let calls=0;await assert.rejects(()=>measureFusionOperation(()=>calls++,()=>{}, {now:clock(NaN)}),RangeError);assert.equal(calls,0);
 await assert.rejects(()=>measureFusionOperation(()=>calls++,()=>{throw Error('must not record');},{now:clock(5,4)}),e=>e instanceof FusionTimingError&&e.phase==='clock'&&e.operationStatus==='completed'&&e.elapsedMs===null);assert.equal(calls,1);
});
test('abort rejection is measured without authorizing another operation',async()=>{
 const aborted=new DOMException('stopped','AbortError');const events=[];let calls=0;
 await assert.rejects(()=>measureFusionOperation(()=>{calls++;throw aborted;},e=>events.push(e),{now:clock(1,4)}),e=>e===aborted);
 assert.equal(calls,1);assert.equal(events[0].status,'failed');
});
test('recorder time is outside the measured operation boundary',async()=>{
 let time=1;const events=[];
 await measureFusionOperation(()=>{time=6;},e=>{events.push(e);time=1000;},{now:()=>time});assert.equal(events[0].elapsedMs,5);
});
