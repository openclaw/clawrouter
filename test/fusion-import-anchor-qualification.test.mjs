import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {readPublishedModule} from './helpers/fusion-published-modules.mjs';
import {recoverGoImportBlankLines} from '../scripts/fusion-go-import-anchors.mjs';
import {applyAnchoredEdits} from '../scripts/fusion-anchored-edits.mjs';
const read=name=>readFile(new URL('./fixtures/fusion/'+name,import.meta.url));
const hash=value=>createHash('sha256').update(value).digest('hex');
const data=JSON.parse(await read('import-anchor-recovery-qualification.json'));
test('all four previously rejected outputs are retained and qualified',async()=>{
 const previousBytes=await read(data.previousStudy.file),previous=JSON.parse(previousBytes);assert.equal(hash(previousBytes),data.previousStudy.sha256);assert.equal(hash(await read(data.contractQualification.file)),data.contractQualification.sha256);
 assert.equal(data.rows.length,4);assert.equal(new Set(data.rows.map(row=>row.id)).size,4);
 for(const row of data.rows){const old=previous.calls.find(call=>call.id===row.id);assert.equal(old.patch,null);assert.equal(old.model,'openai/gpt-6.1-sol');assert.equal(row.lineageCostMicros,old.costMicros);assert.equal(row.public.valid,true);assert.equal(row.public.passed,true);assert.equal(row.full.valid,true);assert.equal(row.full.passed,true);assert.equal(row.public.topLevelTests,9);assert.equal(row.full.topLevelTests,11);assert.equal(row.otherEditsPreserved,true);}
 assert.equal(data.accepted,4);assert.equal(data.qualified,true);
});
test('published import fragments reproduce the normalization without changing replacements',()=>{
 const content='package p\n'+'\n'.repeat(data.importRegion.startLine-2)+data.importRegion.content+'\n';
 const start=Buffer.byteLength(content.slice(0,content.indexOf('import ('))),end=start+Buffer.byteLength(data.importRegion.content);
 for(const row of data.rows){const path=row.originalFirstEdit.path,files=[{path,content}],expectedDigests={[path]:hash(content)},inspections=[{path,sha256:hash(content),declarations:[{start,end}]}];
  assert.throws(()=>applyAnchoredEdits({editPaths:[path]},files,expectedDigests,[row.originalFirstEdit],{relocateUniqueSearch:true}));
  const result=recoverGoImportBlankLines({files,expectedDigests,inspections,edits:[row.originalFirstEdit]});assert.deepEqual(result.changedIndexes,[0]);assert.deepEqual(row.changedIndexes,[0]);assert.deepEqual(result.edits[0],row.normalizedFirstEdit);assert.equal(row.originalFirstEdit.replace,row.normalizedFirstEdit.replace);
 }
});
test('patches and every frozen public runtime module match their recorded identities',async()=>{
 for(const row of data.rows)assert.equal(hash(await read(row.patch)),row.patchSha256);
 for(const[name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readPublishedModule(name,sha)),sha);
});
test('receipt reuse and accounting remain explicit',()=>{
 const receipts=new Set();for(const row of [...data.rows,data.reference])for(const view of ['public','full']){assert.equal(row[view].valid,true);assert.equal(row[view].passed,true);if(!row[view].reused)receipts.add(row[view].receiptId);}
 assert.equal(receipts.size,data.nativeRuns);assert.ok(data.nativeRuns<=10);assert.equal(data.newModelCalls,0);assert.equal(data.newCostMicros,0);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.recoveredArtifacts,4);assert.equal(data.receiptReplay.replacementTextPreserved,true);assert.equal(data.receiptReplay.otherEditsPreserved,true);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
test('closing-newline fix preserves every previously qualified output',()=>{
 const replay=data.helperEquivalence;assert.equal(replay.status,'audited');assert.equal(replay.resultSha256,data.privateResultSha256);assert.equal(replay.oldHelperSha256,data.qualificationModules['fusion-go-import-anchors.mjs']);assert.equal(replay.newHelperSha256,data.publishedModules['fusion-go-import-anchors.mjs']);assert.deepEqual(replay.cases.map(row=>row.id),data.rows.map(row=>row.id));assert.equal(replay.outputsUnchanged,true);assert.equal(replay.newModelCalls,0);assert.equal(replay.newNativeRuns,0);
});
