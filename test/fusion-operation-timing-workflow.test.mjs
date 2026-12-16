import assert from 'node:assert/strict';
import test from 'node:test';
import {measureFusionOperation} from '../scripts/fusion-operation-timing.mjs';
import {runVerifiedWorkflow} from '../scripts/fusion-verified-workflow.mjs';
test('verification exceptions retain charged-work timing without invoking a fallback',async()=>{
 const original=new Error('verifier unavailable'),events=[];let calls=0,charged=0;const ticks=[10,20];
 await assert.rejects(()=>measureFusionOperation(()=>runVerifiedWorkflow({strategy:'cascade',models:{draft:'cheap',repair:'strong'},invoke:async()=>{calls++;charged+=7;return{artifact:{id:'draft'},costMicros:7};},verify:async()=>{throw original;}}),event=>events.push(event),{now:()=>ticks.shift()}),error=>error===original);
 assert.equal(calls,1);assert.equal(charged,7);assert.deepEqual(events,[{status:'failed',elapsedMs:10}]);
});
test('candidate rejection and a successful fallback complete the measured workflow',async()=>{
 const events=[],calls=[];const ticks=[5,25];
 const result=await measureFusionOperation(()=>runVerifiedWorkflow({strategy:'cascade',models:{draft:'cheap',repair:'strong'},invoke:async({stage})=>{calls.push(stage);return{artifact:{stage},costMicros:stage==='draft'?2:8};},verify:async({artifact})=>({compilerPassed:artifact.stage!=='draft',runtimePassed:artifact.stage!=='draft'})}),event=>events.push(event),{now:()=>ticks.shift()});
 assert.deepEqual(calls,['draft','strong-fallback']);assert.equal(result.passed,true);assert.equal(result.costMicros,10);assert.deepEqual(events,[{status:'completed',elapsedMs:20}]);
});
