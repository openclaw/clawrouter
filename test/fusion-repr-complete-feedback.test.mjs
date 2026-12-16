import {readPublishedModule} from './helpers/fusion-published-modules.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
const read=path=>readFile(new URL('./fixtures/fusion/'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const data=JSON.parse(await read('repr-complete-feedback-results.json'));
const arms=['cheap-review','cross-review','strong-review','direct-strong'];
test('all four new attempts are retained with separate reused prefix accounting',()=>{
 assert.deepEqual(data.records.map(r=>r.arm),arms);assert.deepEqual(data.calls.map(c=>c.arm),arms);assert.equal(data.modelCalls,4);assert.equal(new Set(data.calls.map(c=>c.responseIdentitySha256)).size,4);
 for(const row of data.records){const call=data.calls.find(c=>c.arm===row.arm),prefix=row.arm==='direct-strong'?null:data.reusedPrefixes[row.arm==='strong-review'?'strong':'cheap'];assert.equal(row.costMicros,call.costMicros+(prefix?.costMicros??0));assert.equal(row.normalizedMicros,call.normalizedMicros+(prefix?.normalizedMicros??0));assert.equal(row.reusedPrefixId,prefix?.artifactId??null);assert.equal(row.newCostMicros,call.costMicros);assert.equal(row.modelElapsedMs,call.modelElapsedMs);assert.equal(row.publicPassed,call.visible?.passed===true&&call.visible.valid);assert.equal(row.passed,row.publicPassed&&row.hidden?.passed===true);assert.ok(row.publicElapsedMs>=0);}
 assert.equal(data.newCostMicros,data.calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(data.spentOrReservedMicros,data.priorSpentOrReservedMicros+data.newCostMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
});
test('repair lead requires full correctness and both half-cost thresholds',()=>{
 const [cheap,cross,strong,direct]=data.records,s=data.summary;
 assert.deepEqual(s.passed,Object.fromEntries(data.records.map(r=>[r.arm,r.passed])));assert.equal(s.cheapCostRatio,cheap.costMicros/direct.costMicros);assert.equal(s.cheapNormalizedRatio,cheap.normalizedMicros/direct.normalizedMicros);assert.equal(s.cheapRepairLead,cheap.passed&&direct.passed&&strong.passed&&s.cheapCostRatio<=0.5&&s.cheapNormalizedRatio<=0.5);assert.equal(s.crossRepairGain,cross.passed&&!cheap.passed);
});
test('both saved drafts are freshly checked by the expanded public verifier',async()=>{
 const old=JSON.parse(await read(data.previousStudy.file));assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);assert.equal(hash(await read(data.qualification.file)),data.qualification.sha256);assert.equal(JSON.parse(await read(data.qualification.file)).qualified,true);
 assert.deepEqual(data.prefixReceipts.map(r=>r.role),['cheap','strong']);
 for(const role of ['cheap','strong']){const prefix=data.reusedPrefixes[role],call=old.calls.find(c=>c.id===prefix.artifactId),receipt=data.prefixReceipts.find(r=>r.role===role);assert.equal(call.costMicros,prefix.costMicros);assert.equal(call.normalizedMicros,prefix.normalizedMicros);assert.equal(prefix.publicPassed,false);assert.equal(receipt.valid,true);assert.equal(receipt.passed,false);assert.equal(receipt.receiptSha256,prefix.expandedPublicReceiptSha256);}
});
test('all patches and published runtime files match the bound hashes',async()=>{
 for(const c of data.calls)if(c.patch)assert.equal(hash(await read(c.patch)),c.patchSha256);
 for(const [name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readPublishedModule(name,sha)),sha);
});
test('receipt replay has no new execution or production claim',()=>{
 const a=data.receiptReplay;assert.equal(a.status,'audited');assert.equal(a.resultSha256,data.privateResultSha256);assert.equal(a.generationReceipts,4);assert.equal(a.nativeReceipts,data.nativeRuns);assert.equal(a.reusedDrafts,2);assert.equal(a.freshPrefixReceipts,2);assert.equal(a.sourceCount,1);assert.equal(a.newModelCalls,0);assert.equal(a.newNativeRuns,0);assert.equal(data.nativeRuns,2+data.calls.filter(c=>c.visible).length+new Set(data.records.filter(r=>r.hidden).map(r=>r.hidden.receiptId)).size);assert.ok(data.nativeRuns<=10);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
