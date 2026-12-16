import assert from 'node:assert/strict';
import test from 'node:test';
import {shellCases,semverCases,batchContract,batchContractMetrics} from '../scripts/fusion-go-transfer-contracts.mjs';
test('batch contract inputs are disjoint and cover independent Unicode and wide-number failures',()=>{
 const shell=shellCases(),sh=shellCases(true);assert.ok(sh.every(c=>!shell.some(p=>p.Input===c.Input)));assert.ok(sh.some(c=>c.Input.includes('变量')));
 const semver=semverCases(),sv=semverCases(true);assert.ok(sv.every(c=>!semver.some(p=>p.A===c.A&&p.B===c.B)));assert.equal(semver[0].Want,-1);assert.equal(semver[1].Want,-1);assert.ok(sv.some(c=>c.A.length>100));
 for(const label of ['shellwords','semver'])for(const h of [false,true])assert.ok(batchContract(label,h).count>0);
});
test('contract receipts reject mismatched splits, missing cases and inconsistent pass claims',()=>{
 const fixture=batchContract('semver',true);
 const metrics={label:'semver',split:'hidden',cases:fixture.count,mismatches:0,actualSha256:fixture.expectedSha256,expectedSha256:fixture.expectedSha256};
 const receipt=row=>({valid:true,passed:true,events:[{Action:'output',Output:'FUSION_BATCH_CONTRACT '+JSON.stringify(row)+'\n'}]});
 assert.deepEqual(batchContractMetrics(receipt(metrics),'semver',true),metrics);
 for(const change of [{split:'public'},{cases:3},{mismatches:1},{actualSha256:'0'.repeat(64)}])assert.throws(()=>batchContractMetrics(receipt({...metrics,...change}),'semver',true));
 assert.throws(()=>batchContractMetrics({...receipt(metrics),events:[]},'semver',true));
 assert.throws(()=>batchContractMetrics({...receipt(metrics),passed:false},'semver',true));
});
