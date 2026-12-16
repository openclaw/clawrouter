import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
const read=path=>readFile(new URL('./fixtures/fusion/'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const data=JSON.parse(await read('repr-typed-nil-qualification.json'));
test('contract binds the previously accepted repr failures',async()=>{
 assert.equal(hash(await read(data.fixture)),data.fixtureSha256);assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);
 const previous=JSON.parse(await read(data.previousStudy.file));for(const arm of ['direct-strong','cross-review','strong-review']){const row=previous.records.find(r=>r.task==='repr'&&r.arm===arm);assert.equal(row.publicPassed,true);assert.equal(row.passed,false);}
});
test('all saved candidates are graded and known false acceptances fail the new contract',()=>{
 assert.deepEqual(data.rows.map(r=>r.id),['reference-public','reference-full','original-public','cheap-draft-public','strong-draft-public','cross-review-public','cheap-review-public','strong-review-public']);
 for(const row of data.rows){assert.equal(row.valid,true);assert.equal(row.passed,row.id.startsWith('reference-'));assert.equal(row.kind,null);assert.equal(row.contractTerminals.length,7);assert.equal(new Set(row.contractTerminals.map(t=>t.name)).size,7);}
 for(const id of ['strong-draft-public','cross-review-public','strong-review-public']){const row=data.rows.find(r=>r.id===id);assert.ok(row.failed.includes(data.contractName));for(const name of ['typed-zeroer','typed-any'])assert.ok(row.contractTerminals.some(t=>t.name===data.contractName+'/'+name&&t.action==='fail'));}
 assert.equal(data.qualified,true);
});
test('native receipts cover both expanded suites without losing old cases',()=>{
 assert.equal(data.publicTestNames.length,33);assert.equal(data.fullTestNames.length,35);assert.equal(data.hiddenNames.length,2);assert.ok(data.hiddenNames.every(n=>!data.publicTestNames.includes(n)&&data.fullTestNames.includes(n)));
 for(const row of data.rows){const names=row.id.endsWith('-full')?data.fullTestNames:data.publicTestNames;assert.deepEqual(row.topLevelTerminals.map(t=>t.name).sort(),[...names].sort());assert.ok(row.topLevelTerminals.every(t=>t.action!=='skip'));if(row.id.startsWith('reference-'))assert.ok(row.contractTerminals.every(t=>t.action==='pass'));}
});
test('qualification preserves scope and makes no new model-performance claim',()=>{
 assert.equal(data.nativeRuns,8);assert.equal(data.modelCalls,0);assert.equal(data.newCostMicros,0);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);
 const replay=data.receiptReplay;assert.equal(replay.status,'audited');assert.equal(replay.resultSha256,data.privateResultSha256);assert.equal(replay.fixtureSha256,data.fixtureSha256);assert.equal(replay.nativeReceipts,8);for(const key of ['originalFilesPreserved','hiddenNamesPreserved','contextPreserved','promptIncludesContract'])assert.equal(replay[key],true);assert.equal(replay.newModelCalls,0);assert.equal(replay.newNativeRuns,0);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
