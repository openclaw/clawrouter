import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
const data=JSON.parse(await readFile(new URL('./fixtures/fusion/challenger-panel-qualification.json',import.meta.url)));
test('all three sources preserve positive and negative current-runtime controls',()=>{
 assert.deepEqual(data.sources.map(s=>s.label),['kong','repr','toml']);assert.equal(data.rows.length,9);assert.equal(new Set(data.sources.map(s=>s.sourceId)).size,3);
 for(const source of data.sources){const rows=data.rows.filter(r=>r.label===source.label);assert.deepEqual(rows.map(r=>r.view),['reference-public','reference-full','original-public']);for(const row of rows){assert.equal(row.valid,true);assert.equal(row.passed,row.view!=='original-public');assert.equal(row.completedTopLevelTests,row.view==='reference-full'?source.fullTestCount:source.publicTestCount);assert.equal(row.namesSha256,row.view==='reference-full'?source.fullNamesSha256:source.publicNamesSha256);}}
 assert.equal(data.qualified,true);
});
test('previously missing original context is explicit',()=>{
 assert.ok(data.sources.find(s=>s.label==='kong').originalContext.some(f=>f.path==='build.go'));
 assert.ok(data.sources.find(s=>s.label==='repr').originalContext.some(f=>f.path==='repr_test.go'));
 for(const source of data.sources)for(const file of source.originalContext)assert.match(file.sha256,/^[a-f0-9]{64}$/);
});
test('qualification is zero-model development evidence',()=>{
 assert.equal(data.nativeRuns,9);assert.equal(data.newModelCalls,0);assert.equal(data.newCostMicros,0);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.nativeReceipts,9);assert.equal(data.receiptReplay.originalContextPreserved,true);assert.equal(data.receiptReplay.publicFullProjectionsPreserved,true);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
