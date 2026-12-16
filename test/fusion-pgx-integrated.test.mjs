import {readPublishedModule} from './helpers/fusion-published-modules.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizeSharedPrefixEvidence} from '../scripts/fusion-shared-prefix-summary.mjs';
const read=path=>readFile(new URL('./fixtures/fusion/'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const data=JSON.parse(await read('pgx-integrated-results.json'));
test('one task retains three complete shared-prefix comparisons',()=>{
 assert.equal(data.sources.length,1);assert.equal(data.records.length,12);assert.equal(data.comparisons.length,3);
 for(const repeat of [1,2,3])assert.deepEqual(data.records.filter(r=>r.repeat===repeat).map(r=>r.arm).sort(),['cheap-only','direct-strong','repair-first','strong-fallback']);
 assert.equal(data.comparisons.filter(c=>c.directFirst).length,2);assert.equal(data.comparisons.filter(c=>c.order[0]==='repair-first').length,2);
 for(const row of data.records)assert.equal(row.passed,row.publicPassed&&row.hidden?.passed===true);
 assert.deepEqual(summarizeSharedPrefixEvidence(data.records,data.comparisons,{taskIds:['pgx'],repeats:[1,2,3]}),data.summary);
});
test('all model calls use the same bounded import-admission path',()=>{
 assert.equal(data.modelCalls,data.calls.length);assert.ok(data.modelCalls<=15);assert.equal(new Set(data.calls.map(c=>c.responseIdentitySha256)).size,data.modelCalls);
 for(const call of data.calls){assert.equal(call.model,call.branch==='direct-strong'||call.stage==='strong-fallback'?'openai/gpt-6.1-sol':'openai/gpt-6-luna');assert.equal(typeof call.recovery.attempted,'boolean');assert.equal(typeof call.recovery.accepted,'boolean');if(call.recovery.accepted){assert.equal(call.recovery.attempted,true);assert.ok(call.recovery.changedIndexes.length>0);assert.ok(call.patch);}}
});
test('physical cost and shared attribution remain separate',()=>{
 assert.equal(data.newCostMicros,data.calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
 for(const row of data.records){const calls=data.calls.filter(c=>c.id.startsWith(row.task+'-'+row.repeat+'-')&&(row.arm==='direct-strong'?c.branch===row.arm:row.arm==='cheap-only'?c.branch==='prefix':c.branch==='prefix'||c.branch===row.arm));assert.equal(row.costMicros,calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(row.normalizedMicros,calls.reduce((n,c)=>n+c.normalizedMicros,0));}
});
test('published artifacts and qualified dependencies match their pins',async()=>{
 for(const call of data.calls)if(call.patch)assert.equal(hash(await read(call.patch)),call.patchSha256);
 for(const[name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readPublishedModule(name,sha)),sha);
 assert.equal(JSON.parse(await read('pgx-waiting-reader-qualification.json')).privateResultSha256,data.qualifications.waitingReaderResultSha256);
 assert.equal(JSON.parse(await read('import-anchor-recovery-qualification.json')).privateResultSha256,data.qualifications.importRecoveryResultSha256);
});
test('replay covers all new operations without claiming independent shared outcomes',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.generationReceipts,data.modelCalls);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.sourceCount,1);assert.equal(data.receiptReplay.selectionCount,12);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 const hidden=new Set(data.records.filter(r=>r.hidden).map(r=>r.hidden.receiptId));assert.equal(data.nativeRuns,1+data.calls.filter(c=>c.visible).length+hidden.size);assert.ok(data.nativeRuns<=28);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
test('cheap success is not relabelled as exercised fusion',()=>{
 assert.equal(data.modelCalls,6);assert.equal(data.summary.repairAttempts,0);assert.equal(data.summary.successfulRepairs,0);assert.equal(data.summary.cheapWins,0);assert.equal(data.summary.gate,false);
 assert.ok(data.comparisons.every(c=>c.prefixPassed&&c.physicalCalls.length===1));assert.ok(data.calls.every(c=>c.stage==='draft'&&!c.recovery.attempted));assert.ok(data.records.every(r=>r.passed));
 assert.equal(data.summary.controls['direct-strong'].localEfficiencyGain,true);
});
