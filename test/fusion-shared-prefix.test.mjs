import assert from 'node:assert/strict';
import test from 'node:test';
import {compareSharedPrefix} from '../scripts/fusion-shared-prefix.mjs';
const models={draft:'cheap',repair:'strong'};
const good={runtimePassed:true,compilerPassed:true};
function setup(outcomes){const calls=[],checks=[];return{models,calls,checks,invoke:async r=>{calls.push(r);return{artifact:outcomes[calls.length-1]===null?null:{ok:outcomes[calls.length-1],id:calls.length},costMicros:10};},verify:async r=>{checks.push(r);return{runtimePassed:r.artifact.ok,compilerPassed:true,feedback:'visible failure'};}};}
test('passing prefix is invoked and checked once, with explicit shared attribution',async()=>{
 const f=setup([true]);const r=await compareSharedPrefix(f);assert.equal(f.calls.length,1);assert.equal(f.checks.length,1);assert.equal(r.physicalCostMicros,10);assert.equal(r.physicalCalls.length,1);
 for(const b of Object.values(r.branches)){assert.equal(b.result.passed,true);assert.equal(b.attributedCostMicros,10);assert.equal(b.tailCostMicros,0);assert.equal(b.tailElapsedMs,0);assert.equal(b.attributedElapsedMs,r.prefix.elapsedMs);}
});
test('failed prefix is shared, while both tails are independently dispatched',async()=>{
 const f=setup([false,true,true]);const r=await compareSharedPrefix(f);assert.equal(f.calls.length,3);assert.equal(f.checks.length,3);assert.equal(r.physicalCostMicros,30);assert.deepEqual(r.physicalCalls.map(c=>[c.branch,c.stage]),[['prefix','draft'],['repair-first','draft-repair'],['strong-fallback','strong-fallback']]);
 for(const b of Object.values(r.branches)){assert.equal(b.attributedCostMicros,20);assert.equal(b.tailCostMicros,10);assert.equal(b.attributedElapsedMs,r.prefix.elapsedMs+b.tailElapsedMs);}
 assert.equal(f.calls[2].draft,null);assert.equal(f.calls[2].feedback,null);
});
test('failed cheap repair uses a fresh strong fallback and retains all physical charges',async()=>{
 const f=setup([false,false,true,true]);const r=await compareSharedPrefix(f);assert.equal(r.physicalCostMicros,40);assert.equal(r.branches['repair-first'].attributedCostMicros,30);assert.equal(r.branches['strong-fallback'].attributedCostMicros,20);assert.equal(f.calls[2].draft,null);
});
test('reversed branch order and missing drafts preserve the same policy limits',async()=>{
 const f=setup([null,true,true]);const r=await compareSharedPrefix({...f,order:['strong-fallback','repair-first']});assert.equal(r.physicalCostMicros,30);assert.equal(f.calls.length,3);assert.ok(f.calls.slice(1).every(c=>c.stage==='strong-fallback'));assert.deepEqual(r.order,['strong-fallback','repair-first']);
});
test('invalid options and callback errors never dispatch the other branch',async()=>{
 for(const order of [[],['repair-first','repair-first'],['bad','strong-fallback']]){const f=setup([true]);await assert.rejects(compareSharedPrefix({...f,order}),/invalid_shared_prefix/);assert.equal(f.calls.length,0);}
 const f=setup([false]);await assert.rejects(compareSharedPrefix({...f,invoke:async r=>{if(r.branch!=='prefix')throw Error('provider stopped');return f.invoke(r);}}),/provider stopped/);assert.equal(f.calls.length,1);
});
test('branch mutations cannot alter the shared prefix or next branch',async()=>{
 const f=setup([false,true,true]),invoke=f.invoke;f.invoke=async r=>{if(r.draft)r.draft.id=999;return invoke(r);};const r=await compareSharedPrefix(f);assert.equal(r.prefix.artifact.id,1);assert.equal(r.branches['strong-fallback'].result.passed,true);
});
test('caller cancellation stops before any other branch dispatch',async()=>{
 const f=setup([false,true]),controller=new AbortController(),verify=f.verify;f.verify=async r=>{const v=await verify(r);if(r.branch==='repair-first')controller.abort(Error('stop paired comparison'));return v;};await assert.rejects(compareSharedPrefix({...f,signal:controller.signal}),/stop paired comparison/);assert.equal(f.calls.length,2);
});
test('caller mutation cannot change branch order or model identity mid-comparison',async()=>{
 const order=['repair-first','strong-fallback'],f=setup([false,true,true]),invoke=f.invoke;
 f.invoke=async r=>{order.push('repair-first');f.models.repair='changed';return invoke(r);};
 const r=await compareSharedPrefix({...f,order});assert.deepEqual(r.order,['repair-first','strong-fallback']);assert.equal(f.calls.length,3);assert.equal(f.calls.at(-1).model,'strong');
 const sparse=Array(2);sparse[1]='repair-first';await assert.rejects(compareSharedPrefix({...setup([true]),order:sparse}),/invalid_shared_prefix/);
});
test('all failed branches retain their verdicts and physical charges',async()=>{
 const f=setup([false,false,false,false]),r=await compareSharedPrefix(f);assert.equal(r.physicalCalls.length,4);assert.equal(r.physicalCostMicros,40);assert.equal(r.branches['repair-first'].result.passed,false);assert.equal(r.branches['strong-fallback'].result.passed,false);
});
test('invalid generation receipts stop before another physical call',async()=>{
 for(const value of [{costMicros:1},{artifact:undefined,costMicros:1},{artifact:{},costMicros:-1}]){let calls=0;await assert.rejects(compareSharedPrefix({models,invoke:async()=>{calls++;return value;},verify:async()=>good}),/invalid_shared_prefix/);assert.equal(calls,1);}
});
