import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
const read=path=>readFile(new URL('./fixtures/fusion/'+path,import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const data=JSON.parse(await read('pgx-waiting-reader-qualification.json'));
test('contract fixture and previous comparison match the qualification',async()=>{
 assert.equal(hash(await read(data.fixture)),data.fixtureSha256);
 assert.equal(hash(await read(data.previousStudy.file)),data.previousStudy.sha256);
 const previous=JSON.parse(await read(data.previousStudy.file));
 for(const repeat of [1,2]){const row=previous.records.find(r=>r.task==='case-4'&&r.repeat===repeat&&r.arm==='cheap-only');assert.equal(row.publicPassed,true);assert.equal(row.passed,false);assert.equal(row.hidden.kind,'test-timeout');}
 assert.equal(previous.records.find(r=>r.task==='case-4'&&r.repeat===3&&r.arm==='repair-first').passed,true);
});
test('reference and saved repair pass while all known bad inputs fail the added contract',()=>{
 assert.deepEqual(data.rows.map(row=>row.id),['reference-public','reference-full','original-public','bad-1-public','bad-2-public','repair-public','repair-full']);
 for(const row of data.rows){const passes=row.id.startsWith('reference-')||row.id.startsWith('repair-');assert.equal(row.valid,true);assert.equal(row.passed,passes);assert.deepEqual(row.contractTerminals.map(x=>x.name).sort(),[data.contractName+'/direct',data.contractName+'/wrapped']);assert.ok(row.contractTerminals.every(x=>x.action===(passes?'pass':'fail')));if(!passes)assert.ok(row.failed.includes(data.contractName));}
 assert.equal(data.qualified,true);
});
test('native receipts cover every expected original, public and full test',()=>{
 assert.equal(data.publicTestNames.length,9);assert.equal(data.fullTestNames.length,11);
 assert.ok(data.publicTestNames.includes(data.contractName));assert.ok(data.fullTestNames.includes(data.contractName));
 assert.equal(data.hiddenNames.length,2);assert.ok(data.hiddenNames.every(name=>!data.publicTestNames.includes(name)&&data.fullTestNames.includes(name)));
 for(const row of data.rows){const expected=row.id.endsWith('-full')?data.fullTestNames:data.publicTestNames;assert.deepEqual(row.topLevelTerminals.map(x=>x.name).sort(),[...expected].sort());assert.ok(data.originalTestNames.every(name=>row.topLevelTerminals.some(x=>x.name===name&&x.action==='pass')));assert.ok(row.topLevelTerminals.every(x=>x.action!=='skip'));}
});
test('replay verifies preservation without claiming new model success or production qualification',()=>{
 assert.equal(data.nativeRuns,7);assert.equal(data.modelCalls,0);assert.equal(data.newCostMicros,0);
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.fixtureSha256,data.fixtureSha256);assert.equal(data.receiptReplay.nativeReceipts,7);assert.equal(data.receiptReplay.originalFilesPreserved,true);assert.equal(data.receiptReplay.hiddenNamesPreserved,true);assert.equal(data.receiptReplay.promptIncludesContract,true);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
