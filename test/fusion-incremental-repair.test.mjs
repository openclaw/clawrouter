import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizePairedEfficiency} from '../scripts/fusion-paired-efficiency-summary.mjs';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const data=JSON.parse(await read('fusion-incremental-repair-results.json'));
test('complete comparison preserves current and original edit baselines',()=>{
 assert.equal(data.records.length,9);assert.equal(data.originalStates.length,3);assert.deepEqual(data.records.map(r=>r.arm),['original','incremental','strong','incremental','strong','original','strong','original','incremental']);
 for(const row of data.records){const state=data.originalStates.find(s=>s.repeat===row.repeat);assert.equal(row.contextMode,row.arm==='original'?'original':'incremental');assert.deepEqual(row.baselineDigests,row.arm==='original'?data.originalDigests:state.candidateDigests);assert.equal(row.effort,'medium');assert.equal(row.model,row.arm==='strong'?'openai/gpt-6.1-sol':'openai/gpt-6-luna');assert.equal(row.publicPassed,Boolean(row.visible?.valid&&row.visible?.passed));assert.equal(row.hiddenPassed,row.hidden?Boolean(row.hidden.valid&&row.hidden.passed):null);assert.equal(row.passed,row.publicPassed&&row.hiddenPassed===true);}
});
test('development criterion is reproduced and does not require successful controls',()=>{
 const summary={};for(const control of ['original','strong']){summary[control]=summarizePairedEfficiency(data.records.filter(r=>r.arm==='incremental'||r.arm===control).map(r=>({...r,caseId:'toml'})),{taskIds:['toml'],repeats:[1,2,3],candidate:'incremental',control,maximumCostRatio:control==='original'?1:.8,maximumElapsedRatio:1.1});assert.deepEqual(summary[control],data.summary[control]);}
 const pairs=summary.original.aggregate.cost.pairs,other=summary.strong.aggregate.cost.pairs,wins=pairs.filter(p=>p.candidatePassed&&!p.controlPassed).length,losses=pairs.filter(p=>!p.candidatePassed&&p.controlPassed).length,strongLosses=other.filter(p=>!p.candidatePassed&&p.controlPassed).length;
 assert.equal(data.summary.winsVsOriginal,wins);assert.equal(data.summary.lossesVsOriginal,losses);assert.equal(data.summary.lossesVsStrong,strongLosses);
 const a=summary.original.aggregate,b=summary.strong.aggregate,candidates=data.records.filter(r=>r.arm==='incremental');
 const lead=candidates.length===3&&candidates.every(r=>r.passed)&&losses===0&&strongLosses===0&&b.cost.costRatio<=.8&&b.cost.normalizedCostRatio<=.8&&b.latencyGate&&(wins>0||(a.cost.costRatio<=1&&a.cost.normalizedCostRatio<=1&&a.timing.elapsedRatio<=1&&a.timing.medianElapsedRatio<=1));
 assert.equal(data.summary.developmentLead,lead);assert.equal(data.summary.allControlsPassGate,summary.original.localEfficiencyGain&&summary.strong.localEfficiencyGain);
});
test('old prefixes are attributed without new initial model calls',()=>{
 assert.equal(data.modelCalls,9);assert.equal(new Set(data.records.map(r=>r.responseIdentitySha256)).size,9);assert.equal(data.newCostMicros,data.records.reduce((n,r)=>n+r.costMicros,0));assert.equal(data.originalInclusiveAttributedMicros,data.newCostMicros+3*data.oldInitialCostMicros);
 for(const row of data.records){const s=data.originalStates.find(s=>s.repeat===row.repeat);assert.equal(row.originalCallId,s.originalCallId);assert.equal(row.originalInclusiveCostMicros,row.costMicros+s.priorCostMicros);assert.equal(row.originalInclusiveNormalizedMicros,row.normalizedMicros+s.priorNormalizedMicros);}
 assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
});
test('published patch and module identities match the data',async()=>{
 assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);for(const row of data.records)if(row.patch)assert.equal(hash(await read(row.patch)),row.patchSha256);for(const[name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readFile(new URL('../scripts/'+name,import.meta.url))),sha);
});
test('receipt replay covers every operation and retains scope limits',()=>{
 assert.equal(data.nativeRuns,1+data.records.filter(r=>r.visible).length+data.records.filter(r=>r.hidden).length);assert.ok(data.nativeRuns<=19);assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.generationReceipts,9);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
