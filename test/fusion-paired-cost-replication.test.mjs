import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizePairedCostReplications} from '../scripts/fusion-repeatability-summary.mjs';
const design={taskIds:['codec'],repeats:[1,2,3,4,5]};
const rows=()=>design.repeats.flatMap(repeat=>[
 {caseId:'codec',repeat,arm:'cheap-policy',passed:true,publicPassed:true,costMicros:2,normalizedMicros:2},
 {caseId:'codec',repeat,arm:'direct-strong',passed:true,publicPassed:true,costMicros:10,normalizedMicros:10},
]);
test('paired repetitions count one task and include charged failures',()=>{
 const records=rows(),a=summarizePairedCostReplications(records,design);
 assert.equal(a.uniqueTasks,1);assert.equal(a.pairedSamples,5);assert.equal(a.localCostGain,true);
 records[0].passed=false;
 const b=summarizePairedCostReplications(records,design);
 assert.equal(b.falseAccepts,1);assert.equal(b.controlWins,1);assert.equal(b.arms['cheap-policy'].costMicros,10);assert.equal(b.localCostGain,false);
});
test('declared complete pairs reject omissions and duplicates',()=>{
 assert.throws(()=>summarizePairedCostReplications(rows().slice(1),design));
 const sparse=[1,2,3,4,5];delete sparse[2];assert.throws(()=>summarizePairedCostReplications(rows(),{...design,repeats:sparse}));
 const duplicate=rows();duplicate[0]=duplicate[2];assert.throws(()=>summarizePairedCostReplications(duplicate,design));
 assert.throws(()=>summarizePairedCostReplications(rows(),{...design,repeats:[1,1,2,3,4]}));
});
test('cost comparison validates denominators, precision and both price bases',()=>{
 const invalid=rows();invalid[0].costMicros=Infinity;assert.throws(()=>summarizePairedCostReplications(invalid,design));
 const expensive=rows();for(const row of expensive.filter(r=>r.arm==='cheap-policy'))row.normalizedMicros=8;
 assert.equal(summarizePairedCostReplications(expensive,design).localCostGain,false);
 const zero=rows();for(const row of zero.filter(r=>r.arm==='direct-strong'))row.costMicros=0;
 assert.throws(()=>summarizePairedCostReplications(zero,design));
});
