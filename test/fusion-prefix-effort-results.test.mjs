import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const hash=x=>createHash('sha256').update(x).digest('hex');
const data=JSON.parse(await read('fusion-prefix-effort-results.json'));
const arms=['low','medium','strong'];
test('all nine independent selections and failures remain in rotated order',()=>{
 assert.equal(data.records.length,9);assert.equal(data.modelCalls,9);
 const order=[...arms, 'medium','strong','low','strong','low','medium'];
 assert.deepEqual(data.records.map(r=>r.arm),order);
 for(const repeat of [1,2,3])assert.deepEqual(data.records.filter(r=>r.repeat===repeat).map(r=>r.arm).sort(),[...arms].sort());
 for(const row of data.records){assert.equal(row.passed,row.publicPassed&&row.hiddenPassed===true);assert.deepEqual({model:row.model,effort:row.effort},data.arms[row.arm]);assert.ok(row.elapsedMs>=row.modelElapsedMs);}
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
test('both frozen quality, cost and latency comparisons reproduce',()=>{
 for(const control of ['medium','strong']){
  const rows=data.records.filter(r=>r.arm==='low'||r.arm===control).map(r=>({...r,caseId:'ordered-map'}));
  assert.deepEqual(summarizePairedEfficiency(rows,{taskIds:['ordered-map'],repeats:[1,2,3],candidate:'low',control,maximumCostRatio:control==='medium'?1:.8,maximumElapsedRatio:control==='medium'?.8:1.1}),data.summary[control]);
 }
 assert.equal(data.summary.gate,data.summary.medium.localEfficiencyGain&&data.summary.strong.localEfficiencyGain);
});
test('physical costs, native checks and reserved budget reconcile',()=>{
 assert.equal(data.newCostMicros,data.records.reduce((n,r)=>n+r.costMicros,0));
 assert.equal(data.nativeRuns,1+data.records.filter(r=>r.visible).length+data.records.filter(r=>r.hidden).length);
 assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);
 assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);assert.ok(data.nativeRuns<=19);
 for(const row of data.records){if(row.visible)assert.equal(row.visible.passed,row.publicPassed);if(row.hidden)assert.equal(row.hidden.passed,row.hiddenPassed);}
});
test('published patches and previous study stay bound to evidence identities',async()=>{
 assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);
 const ids=new Set();for(const row of data.records){assert.match(row.responseIdentitySha256,/^[a-f0-9]{64}$/);assert.ok(!ids.has(row.responseIdentitySha256));ids.add(row.responseIdentitySha256);if(row.patch)assert.equal(hash(await read(row.patch)),row.patchSha256);}
 for(const [name,sha] of Object.entries(data.publishedModules))assert.equal(hash(await readFile(new URL('../scripts/'+name,import.meta.url))),sha);
});
test('replay covers every model and native receipt without new calls',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.selectedOutcomes,9);assert.equal(data.receiptReplay.generationReceipts,data.modelCalls);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
});
