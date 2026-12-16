import assert from 'node:assert/strict';
import test from 'node:test';
import {compareReviewPolicies} from '../scripts/fusion-review-comparison.mjs';
const models={cheap:'cheap',strong:'strong'};
const passed=()=>({runtimePassed:true,compilerPassed:true});
test('runs all three reviewers even when both drafts pass, with shared cost attribution',async()=>{
 const calls=[],checks=[];const result=await compareReviewPolicies({models,invoke:async request=>{calls.push(request);return{artifact:{id:request.branch},costMicros:request.model==='cheap'?2:10};},verify:async request=>{checks.push(request);return passed();}});
 assert.equal(calls.length,5);assert.equal(checks.length,5);assert.equal(result.physicalCostMicros,34);
 assert.equal(result.branches['cheap-review'].attributedCostMicros,4);assert.equal(result.branches['cross-review'].attributedCostMicros,12);assert.equal(result.branches['strong-review'].attributedCostMicros,20);
 for(const name of ['cross-review','cheap-review'])assert.equal(calls.find(c=>c.branch===name).artifact.id,'cheap-draft');
 for(const branch of Object.values(result.branches)){assert.equal(branch.mode,'review');assert.equal(branch.result.publicPassed,true);assert.ok(branch.attributedElapsedMs>=branch.tailElapsedMs);}
});
test('both missing prefixes receive one admission retry within the five-call limit',async()=>{
 const calls=[],checks=[];const result=await compareReviewPolicies({models,invoke:async request=>{calls.push(request);return{artifact:request.stage==='draft'?null:{id:request.branch},feedback:'bad anchor',costMicros:1};},verify:async request=>{checks.push(request);return passed();}});
 assert.ok(checks.every(c=>c.stage==='admission-retry'));
 assert.equal(calls.length,5);assert.ok(calls.slice(2).every(c=>c.stage==='admission-retry'&&c.artifact===null&&c.feedback.feedback==='bad anchor'));
 for(const branch of Object.values(result.branches)){assert.equal(branch.mode,'admission-retry');assert.equal(branch.result.passed,true);assert.equal(branch.attributedCostMicros,2);}
});
test('preserves failed public feedback and independent strong draft context',async()=>{
 const calls=[];await compareReviewPolicies({models,prefixOrder:['strong','cheap'],order:['strong-review','cheap-review','cross-review'],invoke:async request=>{calls.push(request);return{artifact:{id:request.branch},costMicros:1};},verify:async()=>({runtimePassed:false,compilerPassed:true,feedback:'failed check'})});
 assert.deepEqual(calls.map(c=>c.branch),['strong-draft','cheap-draft','strong-review','cheap-review','cross-review']);assert.equal(calls[2].artifact.id,'strong-draft');assert.equal(calls[4].feedback.feedback,'failed check');
});
test('callback mutations cannot change models, order or shared draft data',async()=>{
 const pool={...models},order=['cross-review','cheap-review','strong-review'],prefixOrder=['cheap','strong'];const calls=[];
 const result=await compareReviewPolicies({models:pool,order,prefixOrder,invoke:async request=>{calls.push(structuredClone({...request,signal:undefined}));pool.strong='changed';order.reverse();prefixOrder.reverse();if(request.artifact)request.artifact.id='mutated';return{artifact:{id:request.branch},costMicros:1};},verify:async()=>passed()});
 assert.deepEqual(result.order,['cross-review','cheap-review','strong-review']);assert.equal(calls.find(c=>c.branch==='cheap-review').artifact.id,'cheap-draft');assert.equal(calls.find(c=>c.branch==='strong-review').model,'strong');
});
test('provider errors and caller cancellation stop later calls',async()=>{
 let calls=0;await assert.rejects(()=>compareReviewPolicies({models,invoke:async()=>{calls++;throw Error('provider failed');},verify:async()=>passed()}),/provider failed/);assert.equal(calls,1);
 const abort=new AbortController();calls=0;await assert.rejects(()=>compareReviewPolicies({models,signal:abort.signal,invoke:async()=>{calls++;abort.abort();return{artifact:null,costMicros:1};},verify:async()=>passed()}));assert.equal(calls,1);
});
test('invalid schedules and generation receipts are rejected',async()=>{
 for(const options of [{order:['cross-review','cross-review','strong-review']},{prefixOrder:['cheap']},{deadlineMs:0},{models:{cheap:'',strong:'x'}},{models:{cheap:'same',strong:'same'}}])await assert.rejects(()=>compareReviewPolicies({models,invoke:async()=>{throw Error('must not dispatch');},verify:async()=>passed(),...options}));
 await assert.rejects(()=>compareReviewPolicies({models,invoke:async()=>({artifact:null,costMicros:-1}),verify:async()=>passed()}),/invalid_review_generation/);
});

test('failed reviews stay recorded and charged while verified drafts are retained',async()=>{
 const result=await compareReviewPolicies({models,invoke:async request=>({artifact:request.stage==='draft'?{id:request.branch}:null,costMicros:3}),verify:async()=>passed()});
 assert.equal(result.physicalCalls.length,5);assert.equal(result.physicalCostMicros,15);
 for(const branch of Object.values(result.branches)){assert.equal(branch.publicPassed,true);assert.equal(branch.retainedPrefix,true);assert.ok(branch.artifact);assert.equal(branch.result.artifact,null);assert.equal(branch.attributedCostMicros,6);}
});

test('unrelated callback metadata is not copied into model feedback',async()=>{
 const result=await compareReviewPolicies({models,invoke:async()=>({artifact:{ok:true},costMicros:1,localLogger:()=>{}}),verify:async()=>passed()});
 assert.equal(result.physicalCalls.length,5);assert.equal(result.branches['cross-review'].publicPassed,true);
});

test('a failed prefix cannot become a pass by retaining a failed review',async()=>{
 const result=await compareReviewPolicies({models,invoke:async request=>({artifact:{id:request.branch},costMicros:1}),verify:async()=>({runtimePassed:false,compilerPassed:true})});
 for(const branch of Object.values(result.branches)){assert.equal(branch.publicPassed,false);assert.equal(branch.retainedPrefix,false);}
});
