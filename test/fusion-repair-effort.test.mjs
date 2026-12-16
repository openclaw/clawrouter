import {readPublishedModule} from './helpers/fusion-published-modules.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
const read=path=>readFile(new URL('./fixtures/fusion/'+path,import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const data=JSON.parse(await read('repair-effort-results.json'));
const labels=['v526','v527','v528'],arms=['cheap-low','strong-low','cheap-medium','strong-medium'];
const row=(task,arm)=>data.records.find(r=>r.task===task&&r.arm===arm);
test('three distinct parent artifacts represent one exposed source and twelve fixed repairs',()=>{
 assert.deepEqual(data.sources.map(s=>s.label),labels);assert.equal(new Set(data.sources.map(s=>s.sourceId)).size,1);assert.equal(new Set(data.sources.map(s=>s.parentArtifactSha256)).size,3);assert.equal(data.records.length,12);assert.equal(data.calls.length,12);assert.equal(data.modelCalls,12);assert.equal(new Set(data.calls.map(c=>c.responseIdentitySha256)).size,12);
 for(const task of labels)assert.deepEqual(data.records.filter(r=>r.task===task).map(r=>r.arm).sort(),[...arms].sort());
});
test('six pairs settle shared-prior deltas once and preserve fixed effort ordering',()=>{
 let prior=data.priorSpentOrReservedMicros;assert.equal(data.groups.length,6);
 const schedule=[['v526','low'],['v526','medium'],['v527','medium'],['v527','low'],['v528','low'],['v528','medium']];
 for(const [i,group]of data.groups.entries()){const calls=data.calls.filter(c=>c.groupId===group.id);assert.deepEqual(calls.map(c=>c.id),group.workerIds);assert.equal(calls.length,2);assert.deepEqual(calls.map(c=>[c.task,c.branch]),[[''+schedule[i][0],'cheap-'+schedule[i][1]],[''+schedule[i][0],'strong-'+schedule[i][1]]]);assert.equal(group.account.complete,true);prior+=calls.reduce((n,c)=>n+c.costMicros,0);assert.equal(group.account.spentOrReservedMicros,prior);}
 assert.equal(prior,data.spentOrReservedMicros);assert.equal(data.newCostMicros,data.calls.reduce((n,c)=>n+c.costMicros,0));assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);assert.ok(data.newCostMicros<=data.maximumReservationMicros);
});
test('each outcome charges only its repair and includes its own measured verification',()=>{
 for(const r of data.records){const c=data.calls.find(c=>c.task===r.task&&c.branch===r.arm);assert.equal(r.costMicros,c.costMicros);assert.equal(r.normalizedMicros,c.normalizedMicros);assert.equal(r.artifactId,c.patch?c.id:null);assert.equal(r.publicPassed,Boolean(c.visible?.valid&&c.visible.passed));assert.equal(r.passed,r.publicPassed&&r.hidden?.passed===true);assert.equal(r.timingKind,'incremental-repair');assert.ok(r.elapsedMs>=c.elapsedMs);assert.deepEqual(r.transport,c.transport);}
});
test('the gate requires full correctness and lower cost and time against both controls',()=>{
 const totals=Object.fromEntries(arms.map(arm=>{const rs=labels.map(t=>row(t,arm));return[arm,{passed:rs.filter(r=>r.passed).length,costMicros:rs.reduce((n,r)=>n+r.costMicros,0),normalizedMicros:rs.reduce((n,r)=>n+r.normalizedMicros,0),elapsedMs:rs.reduce((n,r)=>n+r.elapsedMs,0)}];}));assert.deepEqual(data.summary.totals,totals);const candidate=totals['cheap-low'];
 for(const c of data.summary.comparisons){const control=totals[c.arm];assert.ok(['strong-low','cheap-medium'].includes(c.arm));assert.equal(c.costRatio,candidate.costMicros/control.costMicros);assert.equal(c.normalizedCostRatio,candidate.normalizedMicros/control.normalizedMicros);assert.equal(c.elapsedRatio,candidate.elapsedMs/control.elapsedMs);}
 assert.deepEqual(data.summary.comparisons.map(c=>c.arm),['strong-low','cheap-medium']);assert.equal(data.summary.lead,candidate.passed===3&&data.summary.comparisons.every(c=>c.costRatio<=1&&c.normalizedCostRatio<=1&&c.elapsedRatio<=1));assert.equal(data.summary.sourceCount,1);assert.equal(data.summary.artifactCount,3);
});
test('published patches, prior studies and runtime remain hash-bound',async()=>{
 for(const c of data.calls)if(c.patch)assert.equal(hash(await read(c.patch)),c.patchSha256);for(const key of ['qualification','baseQualification','previousStudy'])assert.equal(hash(await read(data[key].file)),data[key].sha256);for(const [name,sha]of Object.entries(data.publishedModules))assert.equal(hash(await readPublishedModule(name,sha)),sha);
 for(const [i,study]of data.parentStudies.entries()){const bytes=await read(study.file);assert.equal(hash(bytes),study.sha256);const parent=JSON.parse(bytes);assert.ok(parent.calls.some(c=>c.id===data.sources[i].parentArtifactId));}
});
test('reference and failed-prefix checks precede the bounded diagnostic without production claims',()=>{
 assert.equal(data.referenceWarmup.valid,true);assert.equal(data.referenceWarmup.passed,true);assert.deepEqual(data.prefixQualifications.map(p=>p.task),labels);for(const p of data.prefixQualifications){assert.equal(p.valid,true);assert.equal(p.passed,false);assert.match(p.receiptSha256,/^[a-f0-9]{64}$/);}
 const a=data.receiptReplay;assert.equal(a.status,'audited');assert.equal(a.resultSha256,data.privateResultSha256);assert.equal(a.generationReceipts,12);assert.equal(a.nativeReceipts,data.nativeRuns);assert.equal(a.groups,6);assert.equal(a.sourceCount,1);assert.equal(a.artifactCount,3);assert.equal(a.selectionCount,12);assert.equal(a.newModelCalls,0);assert.equal(a.newNativeRuns,0);assert.equal(data.nativeRuns,4+data.calls.filter(c=>c.visible).length+new Set(data.records.filter(r=>r.hidden).map(r=>r.hidden.receiptId)).size);assert.ok(data.nativeRuns<=28);assert.equal(data.prospective,true);assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
});
