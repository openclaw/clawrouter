import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {graphCopyCases,graphCopyFixture,graphCopyMetrics} from '../scripts/fusion-graph-copy-contract.mjs';

test('public and hidden graph checks have disjoint bodies and valid Go syntax',()=>{
 const pub=graphCopyFixture(),hidden=graphCopyFixture(true);
 for(const name of graphCopyCases(true))assert.ok(!pub.content.includes('case "'+name+'"'),name);
 for(const name of graphCopyCases())assert.ok(!hidden.content.includes('case "'+name+'"'),name);
 for(const [f,h] of [[pub,false],[hidden,true]]){
  assert.equal((f.content.match(/^ case "/gm)??[]).length,graphCopyCases(h).length);
  execFileSync('gofmt',{input:f.content});
 }
 assert.equal(pub.count,4);assert.equal(hidden.count,14);
});
test('graph metrics reject a fabricated passing result or duplicated failure names',()=>{
 const f=graphCopyFixture();const row={split:'public',cases:f.count,mismatches:0,failures:[],actualSha256:f.expectedSha256,expectedSha256:f.expectedSha256};
 const receipt=r=>({valid:true,passed:true,events:[{Action:'output',Output:'FUSION_GRAPH_CONTRACT '+JSON.stringify(r)+'\n'}]});
 assert.deepEqual(graphCopyMetrics(receipt(row)),row);
 assert.throws(()=>graphCopyMetrics(receipt({...row,mismatches:1,failures:['pointer_diamond']})));
 assert.throws(()=>graphCopyMetrics(receipt({...row,failures:['pointer_diamond','pointer_diamond']})));
});
