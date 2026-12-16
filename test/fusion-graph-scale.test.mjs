import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {graphScaleFixture,graphScaleMetrics,graphScaleSizes,graphScaleGate,graphScaleInput,graphRepairGate} from '../scripts/fusion-graph-scale.mjs';
test('scale receipt validation preserves samples and rejects incorrect medians',()=>{
 execFileSync('gofmt',{input:graphScaleFixture.content});
 const value={samplesPerSize:3,copiesPerSize:4,topology:'distinct nodes, two references per node',rows:graphScaleSizes.map(size=>({size,samplesNs:[30,10,20],medianNs:20}))};
 const receipt=v=>({valid:true,passed:true,events:[{Action:'output',Output:'FUSION_GRAPH_SCALE '+JSON.stringify(v)+'\n'}]});
 assert.deepEqual(graphScaleMetrics(receipt(value)),value);
 assert.throws(()=>graphScaleMetrics(receipt({...value,rows:value.rows.slice(1)})));
 const wrong=structuredClone(value);wrong.rows[0].medianNs=10;assert.throws(()=>graphScaleMetrics(receipt(wrong)));
 assert.throws(()=>graphScaleMetrics({...receipt(value),passed:false}));
});
test('repair comparison enforces cost, latency, scaling and stable controls',()=>{
 const metrics=(multiplier=1)=>({rows:graphScaleSizes.map(size=>({size,medianNs:size*multiplier}))});
 const before=metrics(),after=metrics(2),candidate=metrics(2);
 assert.equal(graphRepairGate(before,candidate,after,50,100).qualified,true);
 assert.equal(graphRepairGate(before,candidate,after,51,100).qualified,false);
 assert.equal(graphRepairGate(before,metrics(3),after,50,100).qualified,false);
 assert.equal(graphRepairGate(before,candidate,metrics(3),50,100).qualified,false);
 const slowGrowth=metrics();slowGrowth.rows[2].medianNs=512;slowGrowth.rows.at(-1).medianNs=8192;
 assert.equal(graphRepairGate(before,slowGrowth,after,50,100).qualified,false);
 for(const cost of [-1,NaN,Infinity,1.5,'50'])assert.throws(()=>graphRepairGate(before,candidate,after,cost,100));
 assert.throws(()=>graphRepairGate(before,candidate,after,0,0));
});
test('scale qualification requires improvement, bounded growth and a stable bracket',()=>{
 const timings=fn=>({rows:graphScaleSizes.map(size=>({size,medianNs:fn(size)}))});
 const before=timings(n=>n*n),after=timings(n=>Math.round(n*n*1.2)),fast=timings(n=>n*4);
 assert.equal(graphScaleGate(before,fast,after).qualified,true);
 assert.equal(graphScaleGate(before,before,after).qualified,false);
 assert.equal(graphScaleGate(before,fast,timings(n=>n*n*3)).qualified,false);
 const exploding=timings(n=>n===4096?1000000:n*4);assert.equal(graphScaleGate(before,exploding,after).qualified,false);
});
test('comparison reads a complete Go JSON stream and rejects missing outcome evidence',()=>{
 const metrics={samplesPerSize:3,copiesPerSize:4,topology:'distinct nodes, two references per node',rows:graphScaleSizes.map(size=>({size,samplesNs:[10,30,20],medianNs:20}))};
 const events=[{Action:'run',Package:'copystructure',Test:graphScaleFixture.name},{Action:'output',Package:'copystructure',Test:graphScaleFixture.name,Output:'FUSION_GRAPH_SCALE '+JSON.stringify(metrics)+'\n'},{Action:'pass',Package:'copystructure',Test:graphScaleFixture.name},{Action:'pass',Package:'copystructure'}];
 const jsonl=rows=>rows.map(e=>JSON.stringify(e)).join('\n');assert.deepEqual(graphScaleInput(jsonl(events)),metrics);
 assert.throws(()=>graphScaleInput(jsonl(events.slice(0,-1))));
 assert.throws(()=>graphScaleInput(jsonl([...events,{Action:'fail',Package:'copystructure'}])));
 assert.throws(()=>graphScaleInput(jsonl(events.map(e=>({...e,Test:e.Test?'DifferentTest':undefined})))));
});
