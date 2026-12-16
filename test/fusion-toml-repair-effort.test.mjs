import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const data=JSON.parse(await read('fusion-toml-repair-effort-results.json'));
const prior=JSON.parse(await read(data.previousStudy.file));
test('every retained failure gets all three independently identified repairs',()=>{
 assert.equal(data.records.length,9);assert.equal(data.originalStates.length,3);assert.equal(new Set(data.records.map(r=>r.responseIdentitySha256)).size,9);
 assert.deepEqual(data.records.map(r=>r.arm),['low','medium','strong','medium','strong','low','strong','low','medium']);
 for(const state of data.originalStates){assert.deepEqual(data.records.filter(r=>r.repeat===state.repeat).map(r=>r.arm).sort(),['low','medium','strong']);const old=prior.artifacts.find(a=>a.id===state.originalCallId);assert.equal(old.costMicros,state.priorCostMicros);assert.equal(old.normalizedMicros,state.priorNormalizedMicros);assert.deepEqual(old.files.map(f=>({path:f.path,sha256:f.afterSha256})),state.files);}
});
test('both repair-only efficiency comparisons reproduce without prefix attribution',()=>{
 for(const control of ['medium','strong']){const rows=data.records.filter(r=>r.arm==='low'||r.arm===control).map(r=>({...r,caseId:'toml'}));assert.deepEqual(summarizePairedEfficiency(rows,{taskIds:['toml'],repeats:[1,2,3],candidate:'low',control,maximumCostRatio:control==='medium'?1:.8,maximumElapsedRatio:control==='medium'?.8:1.1}),data.summary[control]);}
 assert.equal(data.summary.gate,data.summary.medium.localEfficiencyGain&&data.summary.strong.localEfficiencyGain);
 for(const r of data.records){assert.equal(r.publicPassed,Boolean(r.visible?.valid&&r.visible?.passed));assert.equal(r.hiddenPassed,r.hidden?Boolean(r.hidden.valid&&r.hidden.passed):null);assert.equal(r.passed,r.publicPassed&&r.hiddenPassed===true);assert.ok(r.elapsedMs>=r.modelElapsedMs);assert.equal(r.effort,r.arm==='low'?'low':'medium');assert.equal(r.model,r.arm==='strong'?'openai/gpt-6.1-sol':'openai/gpt-6-luna');}
});
test('old prefix costs are attributed without being charged again',()=>{
 assert.equal(data.newCostMicros,data.records.reduce((n,r)=>n+r.costMicros,0));assert.equal(data.oldInitialCostMicros,data.originalStates.reduce((n,s)=>n+s.priorCostMicros,0));
 assert.equal(data.originalInclusiveAttributedMicros,data.newCostMicros+3*data.oldInitialCostMicros);
 for(const row of data.records){const state=data.originalStates.find(s=>s.repeat===row.repeat);assert.equal(row.originalCallId,state.originalCallId);assert.equal(row.originalInclusiveCostMicros,row.costMicros+state.priorCostMicros);assert.equal(row.originalInclusiveNormalizedMicros,row.normalizedMicros+state.priorNormalizedMicros);}
 assert.equal(data.spentOrReservedMicros,data.priorSpentOrReservedMicros+data.newCostMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
});
test('patches and references retain their published identity',async()=>{
 assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);for(const r of data.records)if(r.patch)assert.equal(hash(await read(r.patch)),r.patchSha256);
 for(const[name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readFile(new URL('../scripts/'+name,import.meta.url))),sha);
});
test('all new native/model receipts are covered without a production claim',()=>{
 assert.equal(data.modelCalls,9);assert.equal(data.nativeRuns,1+data.records.filter(r=>r.visible).length+data.records.filter(r=>r.hidden).length);assert.ok(data.nativeRuns<=19);
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.mediumRequestsMatchPriorRepairs,true);assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.generationReceipts,data.modelCalls);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
