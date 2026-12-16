import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
const read=path=>readFile(new URL('../docs/'+path,import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const data=JSON.parse(await read('fusion-cheap-repair-results.json'));
const baselineBytes=await read(data.baselineStudy.file),baseline=JSON.parse(baselineBytes);
test('conditional repair evidence retains both cases and every frozen attempt',()=>{
 assert.equal(hash(baselineBytes),data.baselineStudy.sha256);
 assert.deepEqual(data.design.tasks,['structtag','backoff']);assert.deepEqual(data.design.confirmationRepeats,[1,2,3]);
 assert.equal(data.design.baselineReuse,true);assert.equal(data.design.originalDraftReuse,true);
 assert.equal(data.heldOutEligible,false);assert.equal(data.productionQualified,false);assert.equal(data.rawReceiptsPublished,false);
 assert.equal(data.design.repairSelection,'combined-visible-only');assert.equal(data.design.hiddenAfterAllSelections,true);
 assert.deepEqual(data.studies.map(s=>s.modelCalls),[2,6]);assert.equal(data.records.length,8);
 for(const task of data.design.tasks){
  assert.equal(data.records.filter(r=>r.task===task&&r.study==='pilot').length,1);
  assert.deepEqual(data.records.filter(r=>r.task===task&&r.study==='confirmation').map(r=>r.repeat),[1,2,3]);
 }
 for(const r of data.records){assert.equal(r.repairModel,'openai/gpt-6-luna');assert.equal(r.publicPassed,r.public?.passed===true);assert.equal(r.hiddenPassed,r.hidden?.passed??null);assert.equal(r.passed,r.publicPassed&&r.hiddenPassed===true);}
});
test('repair charges are distinct from repeated baseline cost attribution',()=>{
 assert.equal(data.newModelCalls,data.studies.reduce((n,s)=>n+s.modelCalls,0));
 assert.equal(data.newNativeRuns,data.studies.reduce((n,s)=>n+s.nativeRuns,0));
 assert.equal(data.newCostMicros,data.studies.reduce((n,s)=>n+s.newCostMicros,0));
 assert.equal(data.newCostMicros,data.records.reduce((n,r)=>n+r.repairCostMicros,0));
 for(const [i,s]of data.studies.entries()){
  assert.ok(s.newCostMicros<=s.maximumReservationMicros);assert.ok(s.modelCalls<=s.maximumModelCalls);assert.ok(s.nativeRuns<=s.maximumNativeRuns);
  assert.equal(s.spentOrReservedMicros,s.priorSpentOrReservedMicros+s.newCostMicros);
  if(i)assert.equal(s.priorSpentOrReservedMicros,data.studies[i-1].spentOrReservedMicros);
 }
 assert.equal(data.remainingMicros+data.studies.at(-1).spentOrReservedMicros,400000000);
 for(const r of data.records){
  const initial=baseline.artifacts.find(a=>a.id===r.initialId),fallback=baseline.artifacts.find(a=>a.id===r.fallbackId);
  assert.equal(r.costMicros,initial.costMicros+r.repairCostMicros);assert.equal(r.normalizedMicros,initial.normalizedMicros+r.repairNormalizedMicros);
  assert.equal(r.baselineCostMicros,initial.costMicros+fallback.costMicros);assert.equal(r.baselineNormalizedMicros,initial.normalizedMicros+fallback.normalizedMicros);
  assert.equal(initial.visibleChecks.some(c=>!c.passed),true);
  const result=baseline.records.find(row=>row.callIds.includes(fallback.id));assert.equal(result.passed,true);
 }
});
test('confirmation gate includes every outcome and both cost bases',()=>{
 const rows=data.records.filter(r=>r.study==='confirmation'),sum=key=>rows.reduce((n,r)=>n+r[key],0),s=data.confirmationSummary;
 assert.equal(s.attempts,rows.length);assert.equal(s.passes,rows.filter(r=>r.passed).length);
 assert.equal(s.attributedCostMicros,sum('costMicros'));assert.equal(s.baselineAttributedCostMicros,sum('baselineCostMicros'));
 assert.equal(s.costRatio,sum('costMicros')/sum('baselineCostMicros'));assert.equal(s.normalizedCostRatio,sum('normalizedMicros')/sum('baselineNormalizedMicros'));
 assert.equal(s.gate,rows.every(r=>r.passed&&r.costMicros<=.8*r.baselineCostMicros&&r.normalizedMicros<=.8*r.baselineNormalizedMicros));
});
test('published repair patches and native receipt identities stay pinned',async()=>{
 for(const s of data.studies)for(const key of ['protocolSha256','privateResultSha256'])assert.match(s[key],/^[a-f0-9]{64}$/);
 for(const row of data.records){
  if(row.patch){assert.equal(hash(await read(row.patch)),row.patchSha256);assert.ok(row.files.length>0);}
  for(const f of row.files)for(const key of ['beforeSha256','afterSha256'])assert.match(f[key],/^[a-f0-9]{64}$/);
  for(const receipt of [row.public,row.hidden])if(receipt){assert.match(receipt.sha256,/^[a-f0-9]{64}$/);if(receipt.passed){assert.equal(receipt.compiled,true);assert.ok(receipt.topLevelTests>0);}}
 }
});
test('receipt replay and workflow integration account for all eight repairs',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.generationReceipts,8);assert.equal(data.receiptReplay.nativeReceipts,16);
 assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 assert.equal(data.workflowReplay.newModelCalls,0);assert.equal(data.workflowReplay.newNativeRuns,0);
 assert.equal(data.workflowReplay.rows.length,8);
 for(const row of data.records){const replay=data.workflowReplay.rows.find(r=>r.id===row.id);assert.equal(replay.passed,true);assert.equal(replay.usesFallback,false);assert.equal(replay.attributedCostMicros,row.costMicros);assert.equal(replay.simulatedInvocations,2);assert.equal(replay.cachedChecks,2);}
 assert.equal(data.previousSubsetControl.censusSize,47);assert.equal(data.previousSubsetControl.originalPasses,45);assert.equal(data.previousSubsetControl.eligibleFailures,1);assert.equal(data.previousSubsetControl.strictAnchorRejections,1);
 assert.deepEqual(data.previousSubsetControl.attempts.map(a=>a.passed),[false,false,false]);assert.equal(data.previousSubsetControl.selected,false);
});
