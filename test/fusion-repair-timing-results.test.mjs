import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const hash=x=>createHash('sha256').update(x).digest('hex');
const data=JSON.parse(await read('fusion-repair-timing-results.json'));
test('timed repair comparison keeps all independent calls and the fixed grid',()=>{
 assert.deepEqual(data.design,{tasks:['structtag','backoff'],repeats:[1,2,3]});assert.equal(data.records.length,18);
 const ids=new Set(),responses=new Set();
 for(const r of data.records){assert.ok(!ids.has(r.id));ids.add(r.id);assert.match(r.responseIdentitySha256,/^[a-f0-9]{64}$/);assert.ok(!responses.has(r.responseIdentitySha256));responses.add(r.responseIdentitySha256);
  assert.equal(r.model,r.arm==='luna-repair'?'openai/gpt-6-luna':'openai/gpt-6.1-sol');assert.equal(r.passed,r.publicPassed&&r.hiddenPassed===true);assert.equal(r.publicPassed,r.public?.passed===true);assert.equal(r.hiddenPassed,r.hidden?.passed??null);
  assert.equal(r.timing.status,'completed');assert.equal(r.elapsedMs,r.timing.elapsedMs);assert.ok(r.modelElapsedMs>=0&&r.modelElapsedMs<=r.elapsedMs);
 }
 for(const task of data.design.tasks)for(const repeat of data.design.repeats)assert.deepEqual(data.records.filter(r=>r.task===task&&r.repeat===repeat).map(r=>r.arm).sort(),['luna-repair','sol-fresh','sol-repair']);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
test('both published comparison gates include stage and attributed costs',()=>{
 for(const control of ['sol-repair','sol-fresh'])for(const basis of ['stage','attributed']){
  const rows=data.records.filter(r=>r.arm==='luna-repair'||r.arm===control).map(r=>({...r,caseId:r.task,costMicros:r.costMicros+(basis==='attributed'?r.originalCostMicros:0),normalizedMicros:r.normalizedMicros+(basis==='attributed'?r.originalNormalizedMicros:0)}));
  assert.deepEqual(summarizePairedEfficiency(rows,{taskIds:data.design.tasks,repeats:data.design.repeats,candidate:'luna-repair',control}),data.pairedControls[control][basis]);
 }
 assert.equal(data.gate,Object.values(data.pairedControls).every(c=>Object.values(c).every(s=>s.localEfficiencyGain)));assert.equal(data.privateSummary.gate,data.gate);
});
test('spend counts each generation once and preserves all native runs',()=>{
 assert.equal(data.records.reduce((n,r)=>n+r.costMicros,0),data.newCostMicros);assert.equal(data.newModelCalls,18);assert.ok(data.newModelCalls<=data.maximumModelCalls);
 assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);
 assert.ok(data.newCostMicros<=data.maximumReservationMicros);assert.ok(data.newNativeRuns<=data.maximumNativeRuns);
 assert.equal(data.newNativeRuns,data.warmups.length+data.records.filter(r=>r.public).length+data.records.filter(r=>r.hidden).length);assert.equal(data.warmups.length,2);assert.ok(data.warmups.every(r=>r.passed));
});
test('source evidence, patches and receipt identities remain pinned',async()=>{
 assert.equal(hash(await read(data.sourceStudy.file)),data.sourceStudy.sha256);
 for(const r of data.records){
  for(const k of ['generationAuditSha256'])assert.match(r[k],/^[a-f0-9]{64}$/);assert.match(r.timing.sha256,/^[a-f0-9]{64}$/);
  if(r.patch)assert.equal(hash(await read(r.patch)),r.patchSha256);
  for(const f of r.files)for(const k of ['beforeSha256','afterSha256'])assert.match(f[k],/^[a-f0-9]{64}$/);
  for(const receipt of [r.public,r.hidden])if(receipt){assert.match(receipt.sha256,/^[a-f0-9]{64}$/);if(receipt.passed){assert.equal(receipt.compiled,true);assert.ok(receipt.topLevelTests>0);}}
 }
});
test('receipt replay covers the frozen complete study without new execution',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);
 assert.equal(data.receiptReplay.generationReceipts,18);assert.equal(data.receiptReplay.nativeReceipts,data.newNativeRuns);
 assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
});
