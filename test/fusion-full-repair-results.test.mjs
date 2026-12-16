import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {summarizeLiveRouting} from '../scripts/fusion-live-routing-summary.mjs';
const read=p=>readFile(new URL('../docs/'+p,import.meta.url));
const hash=x=>createHash('sha256').update(x).digest('hex');
const data=JSON.parse(await read('fusion-full-repair-results.json'));
const arms=['candidate','current','strong'];
function summarize(control){const labels={candidate:'routed',[control]:'direct-strong',[control==='strong'?'current':'strong']:'cascade'};const{mixtures,...value}=summarizeLiveRouting(data.records.map(r=>({...r,arm:labels[r.arm]})),{taskIds:['structtag','varint','backoff'],repeats:[1,2,3]});return value;}
test('complete full-workflow grid recomputes both frozen comparisons',()=>{
 assert.equal(data.records.length,27);assert.deepEqual(summarize('strong'),data.summary.strong);assert.deepEqual(summarize('current'),data.summary.current);assert.equal(data.summary.gate,data.summary.strong.routedGain&&data.summary.current.routedGain);
 assert.equal(data.productionQualified,false);assert.equal(data.heldOutEligible,false);assert.equal(data.rawReceiptsPublished,false);
 for(const task of ['structtag','varint','backoff'])for(const repeat of [1,2,3])assert.deepEqual(data.records.filter(r=>r.task===task&&r.repeat===repeat).map(r=>r.arm).sort(),arms);
});
test('frozen recipes and all charged calls stay attached to their workflows',()=>{
 const ids=data.records.flatMap(r=>r.callIds);assert.equal(ids.length,data.modelCalls);assert.equal(new Set(ids).size,ids.length);assert.equal(data.artifacts.length,data.modelCalls);
 for(const r of data.records){assert.equal(r.passed,r.publicPassed&&r.hidden?.passed===true);assert.ok(r.callIds.length<=r.recipe.options.maxAttempts);assert.equal(r.callIds.length,r.steps.length);
  const cheap=r.arm==='candidate'?r.task!=='varint':r.arm==='current'&&r.task==='structtag';assert.equal(r.recipe.draftModel,cheap?'openai/gpt-6-luna':'openai/gpt-6.1-sol');assert.equal(r.recipe.options.maxAttempts,cheap?(r.arm==='candidate'?3:2):1);
  assert.equal(r.recipe.options.fallbackMode,'fresh');assert.equal(r.recipe.options.repairMissingDraft,false);
  for(const [i,s]of r.steps.entries()){const c=data.artifacts.find(c=>c.id===r.callIds[i]);assert.equal(s.costMicros,c.costMicros);assert.equal(s.model,c.model);if(s.stage==='draft-repair')assert.equal(r.arm,'candidate');}
  for(const field of ['costMicros','normalizedMicros'])assert.equal(r[field],data.artifacts.filter(c=>r.callIds.includes(c.id)).reduce((n,c)=>n+c[field],0));
 }
});
test('actual spending and path counts do not omit failed generations',()=>{
 assert.equal(data.artifacts.reduce((n,c)=>n+c.costMicros,0),data.newCostMicros);assert.equal(data.priorSpentOrReservedMicros+data.newCostMicros,data.spentOrReservedMicros);assert.equal(data.spentOrReservedMicros+data.remainingMicros,400000000);
 assert.ok(data.newCostMicros<=data.maximumReservationMicros);assert.ok(data.modelCalls<=42);assert.ok(data.nativeRuns<=72);
 assert.equal(data.nativeRuns,data.warmups.length+data.artifacts.filter(a=>a.visible).length+data.records.filter(r=>r.hidden).length);
 for(const arm of arms){assert.equal(data.paths[arm].workflows,9);const steps=data.records.filter(r=>r.arm===arm).flatMap(r=>r.steps);assert.equal(data.paths[arm].repairCalls,steps.filter(s=>s.stage==='draft-repair').length);assert.equal(data.paths[arm].fallbackCalls,steps.filter(s=>s.stage==='strong-fallback').length);}
});
test('patches, source reference and model response identities remain bound',async()=>{
 assert.equal(hash(await read(data.conditionalStudy.file)),data.conditionalStudy.sha256);const responses=new Set();
 for(const a of data.artifacts){assert.match(a.responseIdentitySha256,/^[a-f0-9]{64}$/);assert.ok(!responses.has(a.responseIdentitySha256));responses.add(a.responseIdentitySha256);if(a.patch)assert.equal(hash(await read(a.patch)),a.patchSha256);for(const f of a.files)for(const k of ['beforeSha256','afterSha256'])assert.match(f[k],/^[a-f0-9]{64}$/);}
 for(const r of data.records)assert.match(r.timingSha256,/^[a-f0-9]{64}$/);
});
test('controller replay and initial context parity cover the full study',()=>{
 assert.equal(data.receiptReplay.status,'audited');assert.equal(data.receiptReplay.resultSha256,data.privateResultSha256);assert.equal(data.receiptReplay.workflowReplays,27);assert.equal(data.receiptReplay.generationReceipts,data.modelCalls);assert.equal(data.receiptReplay.nativeReceipts,data.nativeRuns);assert.equal(data.receiptReplay.newModelCalls,0);assert.equal(data.receiptReplay.newNativeRuns,0);
 assert.equal(data.initialContextParity.length,9);assert.ok(data.initialContextParity.every(p=>p.sameExceptModel));
 assert.equal(data.summary.gate,false);assert.ok(data.summary.current.perTask.structtag.ratios.routed.totalTimeRatio>1.1);
});
