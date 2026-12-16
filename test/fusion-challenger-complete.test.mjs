import {readPublishedModule} from './helpers/fusion-published-modules.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {compareReviewPolicies} from './fixtures/fusion/runtime/ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d/fusion-review-comparison.mjs';
import {runVerifiedWorkflow} from './fixtures/fusion/runtime/ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d/fusion-verified-workflow.mjs';
const read=path=>readFile(new URL('./fixtures/fusion/'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const data=JSON.parse(await read('challenger-complete-results.json'));
const labels=['kong','repr','toml'],arms=['cheap-only','direct-strong','cross-review','cheap-review','strong-review'];
const selected=(task,arm)=>data.records.find(r=>r.task===task&&r.arm===arm);
test('all three tasks retain five selected outcomes and five physical calls',()=>{
 assert.deepEqual(data.sources.map(s=>s.label),labels);assert.equal(data.records.length,15);assert.equal(data.calls.length,15);assert.equal(data.modelCalls,15);assert.equal(new Set(data.calls.map(c=>c.responseIdentitySha256)).size,15);
 for(const task of labels){assert.deepEqual(data.records.filter(r=>r.task===task).map(r=>r.arm),arms);const c=data.comparisons.find(c=>c.task===task).comparison;assert.equal(c.physicalCalls.length,5);assert.equal(c.physicalCostMicros,data.calls.filter(x=>x.task===task).reduce((n,x)=>n+x.costMicros,0));for(const arm of arms)assert.equal(selected(task,arm).passed,selected(task,arm).publicPassed&&selected(task,arm).hidden?.passed===true);}
});
test('retaining a prefix preserves its identity and still charges the failed review',()=>{
 for(const {task,comparison} of data.comparisons)for(const arm of ['cross-review','cheap-review','strong-review']){const b=comparison.branches[arm],prefix=comparison.drafts[arm==='strong-review'?'strong':'cheap'],row=selected(task,arm);assert.equal(row.artifactId,b.artifactId);assert.equal(row.publicPassed,b.publicPassed);assert.equal(row.retainedPrefix,b.retainedPrefix);assert.equal(row.costMicros,prefix.costMicros+b.tailCostMicros);assert.equal(row.elapsedMs,prefix.elapsedMs+b.tailElapsedMs);if(b.retainedPrefix){assert.equal(b.artifactId,prefix.artifactId);assert.equal(prefix.passed,true);assert.equal(b.publicPassed,true);}}
});
test('smoke target is reproduced without a hidden latency criterion',()=>{
 const totals=Object.fromEntries(arms.map(arm=>{const rows=labels.map(t=>selected(t,arm)),times=rows.map(r=>r.elapsedMs).sort((a,b)=>a-b);return[arm,{passed:rows.filter(r=>r.passed).length,costMicros:rows.reduce((n,r)=>n+r.costMicros,0),normalizedMicros:rows.reduce((n,r)=>n+r.normalizedMicros,0),elapsedMs:times.reduce((n,v)=>n+v,0),medianElapsedMs:times[1]}];}));assert.deepEqual(data.summary.totals,totals);
 const winsVsCheapSelf=labels.filter(t=>selected(t,'cross-review').passed&&!selected(t,'cheap-review').passed).length,winsVsDirect=labels.filter(t=>selected(t,'cross-review').passed&&!selected(t,'direct-strong').passed).length,lossesVsStrongSelf=labels.filter(t=>!selected(t,'cross-review').passed&&selected(t,'strong-review').passed).length;
 const actualRescues=labels.filter(t=>{const b=data.comparisons.find(c=>c.task===t).comparison.branches['cross-review'];return b.mode==='review'&&!b.retainedPrefix&&selected(t,'cross-review').passed&&!selected(t,'cheap-only').passed;}).length;
 for(const[k,v]of Object.entries({winsVsCheapSelf,winsVsDirect,lossesVsStrongSelf,actualRescues}))assert.equal(data.summary[k],v);
 const c=totals['cross-review'],s=totals['strong-review'];assert.equal(data.summary.costRatio,c.costMicros/s.costMicros);assert.equal(data.summary.normalizedCostRatio,c.normalizedMicros/s.normalizedMicros);assert.equal(data.summary.elapsedRatio,c.elapsedMs/s.elapsedMs);assert.equal(data.summary.medianElapsedRatio,c.medianElapsedMs/s.medianElapsedMs);assert.equal(data.summary.smokeLead,actualRescues>0&&winsVsCheapSelf>0&&winsVsDirect>0&&lossesVsStrongSelf===0&&c.costMicros/s.costMicros<=1&&c.normalizedMicros/s.normalizedMicros<=1);
});
test('physical accounting does not sum shared policy costs',()=>{
 assert.equal(data.newCostMicros,data.calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
 for(const row of data.records){const prefix=row.arm==='strong-review'?'strong-draft':'cheap-draft',calls=data.calls.filter(c=>c.task===row.task&&(row.arm==='cheap-only'?c.branch==='cheap-draft':row.arm==='direct-strong'?c.branch==='strong-draft':c.branch===prefix||c.branch===row.arm));assert.equal(row.costMicros,calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(row.normalizedMicros,calls.reduce((n,c)=>n+c.normalizedMicros,0));}
});
test('patches, runtime and qualified input identities are pinned',async()=>{
 for(const call of data.calls)if(call.patch)assert.equal(hash(await read(call.patch)),call.patchSha256);
 for(const[name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readPublishedModule(name,sha)),sha);
 assert.equal(hash(await read(data.qualification.file)),data.qualification.sha256);
});
test('replay coverage and scope remain explicit',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.generationReceipts,15);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.selectionCount,15);assert.equal(data.receiptReplay.sourceCount,3);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 const hidden=new Set(data.records.filter(r=>r.hidden).map(r=>r.hidden.receiptId));assert.equal(data.nativeRuns,3+data.calls.filter(c=>c.visible).length+hidden.size);assert.ok(data.nativeRuns<=33);assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});

test('published controller reproduces saved artifact selections and physical costs',async()=>{
 for(const {task,comparison:saved} of data.comparisons){
  const calls=data.calls.filter(c=>c.task===task),byId=new Map(calls.map(c=>[c.id,c]));let index=0;const verified=[];
  const actual=await compareReviewPolicies({models:{cheap:calls.find(c=>c.branch==='cheap-draft').model,strong:calls.find(c=>c.branch==='strong-draft').model},prefixOrder:saved.prefixOrder,order:saved.order,
   invoke:async request=>{const c=calls[index++];assert.equal(request.branch,c.branch);assert.equal(request.stage,c.stage);assert.equal(request.model,c.model);return{artifact:c.patch?{id:c.id}:null,costMicros:c.costMicros,feedback:c.artifactRejection};},
   verify:async request=>{const c=byId.get(request.artifact.id);assert.ok(c.visible);verified.push(c.id);return{runtimePassed:c.visible.valid&&c.visible.passed,compilerPassed:c.visible.valid};}});
  assert.equal(index,5);assert.equal(new Set(verified).size,verified.length);assert.equal(verified.length,calls.filter(c=>c.visible).length);assert.equal(actual.physicalCostMicros,saved.physicalCostMicros);assert.deepEqual(actual.physicalCalls,saved.physicalCalls);
  for(const name of ['cheap','strong']){const a=actual.drafts[name],b=saved.drafts[name];assert.equal(a.artifact?.id??null,b.artifactId);assert.equal(a.passed,b.passed);assert.equal(a.costMicros,b.costMicros);}
  for(const name of ['cross-review','cheap-review','strong-review']){const a=actual.branches[name],b=saved.branches[name];for(const key of ['mode','retainedPrefix','publicPassed','tailCostMicros','attributedCostMicros'])assert.equal(a[key],b[key]);assert.equal(a.artifact?.id??null,b.artifactId);assert.equal(a.result.artifact?.id??null,b.rawArtifactId);}
 }
});

test('both the original panel and expanded repr qualification are bound',async()=>{assert.equal(hash(await read(data.baseQualification.file)),data.baseQualification.sha256);assert.equal(JSON.parse(await read(data.qualification.file)).qualified,true);});

test('post-hoc cascade replay uses only public verdicts to select saved drafts',async()=>{
 const replay=JSON.parse(await read('challenger-complete-cascade-replay.json'));assert.equal(replay.sourceFixtureSha256,hash(await read('challenger-complete-results.json')));assert.equal(replay.resultSha256,data.privateResultSha256);assert.equal(replay.prospective,false);assert.equal(replay.productionQualified,false);assert.equal(replay.newModelCalls,0);assert.equal(replay.newNativeRuns,0);
 for(const row of replay.rows){const cheap=data.calls.find(c=>c.task===row.task&&c.branch==='cheap-draft'),strong=data.calls.find(c=>c.task===row.task&&c.branch==='strong-draft'),invoked=[];
  const result=await runVerifiedWorkflow({models:{draft:cheap.model,repair:strong.model},strategy:'cascade',maxAttempts:2,invoke:async request=>{const c=request.stage==='draft'?cheap:strong;assert.equal(request.draft,null);assert.equal(request.feedback,null);invoked.push(c);return{artifact:c.patch?{id:c.id}:null,costMicros:c.costMicros};},verify:async request=>{const c=invoked.find(c=>c.id===request.artifact.id);return{runtimePassed:c.visible.valid&&c.visible.passed,compilerPassed:c.visible.valid};}});
  assert.equal(result.artifact.id,row.selectedArtifactId);assert.equal(result.passed,row.publicPassed);assert.equal(result.costMicros,row.attributedCostMicros);assert.deepEqual(invoked.map(c=>c.id),row.generationIds);assert.equal(invoked.reduce((n,c)=>n+c.normalizedMicros,0),row.normalizedMicros);assert.equal(data.records.find(r=>r.task===row.task&&r.arm===row.selectedArm).passed,row.fullPassed);
 }
 for(const key of ['attributedCostMicros','normalizedMicros','componentTimeMs'])assert.equal(replay.totals[key],replay.rows.reduce((n,r)=>n+r[key],0));assert.equal(replay.totals.fullPassed,replay.rows.filter(r=>r.fullPassed).length);
});
