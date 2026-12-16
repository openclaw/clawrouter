import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const hash=x=>createHash('sha256').update(x).digest('hex');
const data=JSON.parse(await read('fusion-paired-prefix-results.json'));
const tasks=['structtag','ordered-map'],repeats=[1,2,3,4,5,6];
test('paired study retains every prefix and all three policy outcomes',()=>{
 assert.equal(data.prefixes.length,12);assert.equal(data.records.length,36);
 for(const task of tasks)for(const repeat of repeats){assert.equal(data.prefixes.filter(p=>p.task===task&&p.repeat===repeat).length,1);assert.deepEqual(data.records.filter(r=>r.task===task&&r.repeat===repeat).map(r=>r.arm).sort(),['direct-strong','repair-first','strong-fallback']);}
 for(const r of data.records){assert.equal(r.passed,r.publicPassed&&r.hidden?.passed===true);assert.equal(r.timeKind,r.arm==='direct-strong'?'observed-controller':'shared-prefix-attribution');}
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
test('physical spending counts shared drafts once and attribution counts them in both policies',()=>{
 assert.equal(data.artifacts.length,data.modelCalls);assert.equal(data.newCostMicros,data.artifacts.reduce((n,c)=>n+c.costMicros,0));assert.equal(data.attributedCostMicros,data.records.reduce((n,r)=>n+r.costMicros,0));assert.equal(data.attributedCostMicros,data.newCostMicros+data.prefixes.reduce((n,p)=>n+p.costMicros,0));
 assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
 for(const r of data.records)for(const key of ['costMicros','normalizedMicros'])assert.equal(r[key],r.callIds.reduce((n,id)=>n+data.artifacts.find(c=>c.id===id)[key],0));
 for(const p of data.prefixes){assert.equal(p.physicalCostMicros,p.physicalCallIds.reduce((n,id)=>n+data.artifacts.find(c=>c.id===id).costMicros,0));for(const b of Object.values(p.branches)){assert.equal(b.attributedCostMicros,p.costMicros+b.tailCostMicros);assert.equal(b.attributedElapsedMs,p.elapsedMs+b.tailElapsedMs);if(p.publicPassed){assert.equal(b.tailCostMicros,0);assert.equal(b.tailElapsedMs,0);}}}
});
test('both gates are reproduced from paired rows with per-task non-regression',()=>{
 for(const control of ['strong-fallback','direct-strong']){
  const rows=data.records.filter(r=>r.arm==='repair-first'||r.arm===control).map(r=>({...r,caseId:r.task}));assert.deepEqual(summarizePairedEfficiency(rows,{taskIds:tasks,repeats,candidate:'repair-first',control}),data.summary.controls[control]);
 }
 const repairs=data.prefixes.reduce((n,p)=>n+p.physicalCalls.filter(c=>c.branch==='repair-first'&&c.stage==='draft-repair').length,0);assert.equal(repairs,data.summary.repairAttempts);
 assert.equal(data.summary.gate,repairs>=2&&Object.values(data.summary.controls).every(c=>c.aggregate.efficiencyGate&&c.perTask.every(t=>t.latencyGate&&t.cost.allPairedPass&&t.cost.costRatio<=1&&t.cost.normalizedCostRatio<=1)));
});
test('physical generations, hidden receipt reuse and source patches are explicit',async()=>{
 assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);const ids=new Set();for(const a of data.artifacts){assert.match(a.responseIdentitySha256,/^[a-f0-9]{64}$/);assert.ok(!ids.has(a.responseIdentitySha256));ids.add(a.responseIdentitySha256);if(a.patch)assert.equal(hash(await read(a.patch)),a.patchSha256);}
 const receipts=new Set(data.records.filter(r=>r.hidden).map(r=>r.hidden.receiptId));assert.equal(data.nativeRuns,data.warmups.length+data.artifacts.filter(a=>a.visible).length+receipts.size);assert.ok(data.modelCalls<=60);assert.ok(data.nativeRuns<=98);
});
test('receipt replay covers the complete physical experiment',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.prefixes,12);assert.equal(data.receiptReplay.selectedOutcomes,36);assert.equal(data.receiptReplay.generationReceipts,data.modelCalls);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 assert.equal(data.summary.gate,false);assert.ok(data.summary.controls['direct-strong'].perTask.find(x=>x.caseId==='ordered-map').timing.elapsedRatio>1.1);
});
