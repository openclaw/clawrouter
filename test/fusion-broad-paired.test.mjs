import {readPublishedModule} from './helpers/fusion-published-modules.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizeSharedPrefixEvidence} from '../scripts/fusion-shared-prefix-summary.mjs';
const read=p=>readFile(new URL('./fixtures/fusion/'+p,import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const data=JSON.parse(await read('fusion-broad-paired-results.json'));
const labels=data.sources.map(s=>s.task);
const match=(a,b)=>a.task===b.task&&a.repeat===b.repeat;
test('six-source panel retains every paired outcome and its qualified provenance',()=>{
 assert.equal(data.sources.length,6);assert.equal(new Set(data.sources.map(s=>s.sourceId)).size,6);assert.equal(data.records.length,72);assert.equal(data.comparisons.length,18);
 for(const task of labels)for(const repeat of [1,2,3])assert.deepEqual(data.records.filter(r=>r.task===task&&r.repeat===repeat).map(r=>r.arm).sort(),['cheap-only','direct-strong','repair-first','strong-fallback']);
 assert.equal(data.comparisons.filter(c=>c.directFirst).length,9);assert.equal(data.comparisons.filter(c=>c.order[0]==='repair-first').length,9);
 assert.equal(data.qualification.sourceCount,6);assert.equal(data.qualification.nativeRuns,18);assert.equal(data.qualification.referencePublicPasses,6);assert.equal(data.qualification.referenceFullPasses,6);assert.equal(data.qualification.originalPublicFailures,6);assert.equal(data.qualification.projectionsUnchanged,true);
 for(const row of data.records){assert.equal(row.passed,row.publicPassed&&row.hidden?.passed===true);if(row.artifactId===null){assert.equal(row.hidden,null);assert.equal(row.publicPassed,false);}else assert.ok(data.calls.some(c=>c.id===row.artifactId));}
});
test('development criterion reproduces quality, actual repairs and all efficiency limits',()=>{
 assert.deepEqual(summarizeSharedPrefixEvidence(data.records,data.comparisons,{taskIds:labels,repeats:[1,2,3]}),data.summary);
});
test('shared prefix accounting separates physical spend from branch attribution',()=>{
 assert.equal(data.modelCalls,data.calls.length);assert.equal(new Set(data.calls.map(c=>c.responseIdentitySha256)).size,data.modelCalls);assert.ok(data.modelCalls<=90);
 assert.equal(data.newCostMicros,data.calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
 for(const c of data.comparisons){const rows=data.records.filter(r=>match(r,c)),calls=data.calls.filter(x=>x.id.startsWith(c.task+'-'+c.repeat+'-')),prefix=calls.find(x=>x.branch==='prefix');assert.equal(c.physicalCostMicros,calls.filter(x=>x.branch!=='direct-strong').reduce((n,x)=>n+x.costMicros,0));
  for(const row of rows){const chosen=calls.filter(x=>row.arm==='direct-strong'?x.branch===row.arm:row.arm==='cheap-only'?x.branch==='prefix':x.branch==='prefix'||x.branch===row.arm);assert.equal(row.costMicros,chosen.reduce((n,x)=>n+x.costMicros,0));assert.equal(row.normalizedMicros,chosen.reduce((n,x)=>n+x.normalizedMicros,0));}
  for(const arm of ['repair-first','strong-fallback']){const row=rows.find(r=>r.arm===arm),b=c.branches[arm];assert.equal(b.attributedCostMicros,prefix.costMicros+b.tailCostMicros);assert.equal(b.attributedElapsedMs,c.prefixElapsedMs+b.tailElapsedMs);assert.equal(row.elapsedMs,b.attributedElapsedMs);}
 }
});
test('patches and frozen public runtime match their identities',async()=>{
 for(const c of data.calls){assert.equal(c.model,c.branch==='direct-strong'||c.stage==='strong-fallback'?'openai/gpt-6.1-sol':'openai/gpt-6-luna');if(c.patch)assert.equal(hash(await read(c.patch)),c.patchSha256);else assert.equal(c.filesSha256,null);}
 for(const[name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readPublishedModule(name,sha)),sha);
});
test('receipt replay covers each operation without claiming independent shared draws',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.generationReceipts,data.modelCalls);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.selectionCount,72);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 const uniqueHidden=new Set(data.records.filter(r=>r.hidden).map(r=>r.hidden.receiptId));assert.equal(data.nativeRuns,6+data.calls.filter(c=>c.visible).length+uniqueHidden.size);assert.ok(data.nativeRuns<=168);
 assert.equal(data.productionQualified,false);assert.equal(data.summary.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
