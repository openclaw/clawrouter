import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const data=JSON.parse(await read('fusion-commented-toml-contract.json'));
test('published contract matches the native-qualified fixture',async()=>{
 const content=await read(data.fixture.file);assert.equal(createHash('sha256').update(content).digest('hex'),data.fixture.sha256);assert.equal(data.fixture.commentedCases,6*2*2*2*3);assert.equal(data.fixture.uncommentedRoundtrips,6);
 for(const row of data.rows.filter(r=>r.id.startsWith('reference-'))){assert.equal(row.passed,true);assert.equal(row.contractPassedCases,150);assert.equal(row.contractFailedCases,0);}
});
test('expanded verifier rejects the old public false acceptance',()=>{
 const old=data.priorModelPublicResults.find(r=>r.id==='old-draft-public'),now=data.rows.find(r=>r.id===old.id);assert.equal(old.previousPublicPassed,true);assert.equal(data.weakContractAcceptedRetainedDraft,true);assert.equal(now.valid,true);assert.equal(now.passed,false);assert.ok(now.failedRootTests.includes(data.fixture.name));assert.ok(now.contractFailedCases>0);
});
test('qualification includes both reference and original suites and both retained drafts',()=>{
 assert.deepEqual(data.rows.map(r=>r.id),['reference-public','reference-full','original-public','original-full','old-draft-public','old-strong-public']);
 for(const row of data.rows){assert.equal(row.valid,true);assert.equal(row.passed,row.id.startsWith('reference-'));}
 assert.equal(data.qualified,true);assert.equal(data.originalSuitesPreserved,true);assert.equal(data.originalTestNamesPreserved,true);assert.deepEqual(data.originalSkipAllowance,['FuzzUnmarshal/seed#0']);assert.equal(data.heldOutEligible,false);assert.equal(data.productionQualified,false);assert.equal(data.rawReceiptsPublished,false);
});
test('receipt replay and budget preserve zero additional model use',()=>{
 assert.equal(data.newModelCalls,0);assert.equal(data.newNativeRuns,6);assert.equal(data.priorRequalificationNativeRuns,4);assert.equal(data.failedQualificationNativeRuns,12);assert.equal(data.totalNewNativeRuns,22);assert.equal(data.newCostMicros,0);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.nativeReceipts,6);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
});
