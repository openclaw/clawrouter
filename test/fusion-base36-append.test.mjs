import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {appendDecodeFixture,appendDecodeMetrics} from '../scripts/fusion-base36-append.mjs';
test('fixture visibility and native syntax remain separate',()=>{
 const publicFixture=appendDecodeFixture(false),hiddenFixture=appendDecodeFixture(true);
 for(const f of [publicFixture,hiddenFixture])execFileSync('gofmt',{input:f.content});
 assert.ok(!publicFixture.content.includes('oracle_grid'));assert.ok(!publicFixture.content.includes('fusionAppendOracle'));assert.ok(hiddenFixture.content.includes('oracle_grid'));
});
test('metric validation rejects inconsistent outcomes and unknown failures',()=>{
 const f=appendDecodeFixture(false),row={split:'public',cases:f.count,failures:[],mismatches:0,actualSha256:f.expectedSha256,expectedSha256:f.expectedSha256};
 const receipt=r=>({valid:true,passed:true,events:[{Action:'output',Output:'FUSION_APPEND_DECODE '+JSON.stringify(r)+'\n'}]});
 assert.deepEqual(appendDecodeMetrics(receipt(row)),row);
 assert.throws(()=>appendDecodeMetrics(receipt({...row,mismatches:1})));
 assert.throws(()=>appendDecodeMetrics(receipt({...row,mismatches:1,failures:['unknown']})));
 assert.throws(()=>appendDecodeMetrics({...receipt(row),passed:false}));
});

test('public and hidden fixture files compile together',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fusion-base36-fixtures-'));
 try{
  writeFileSync(join(dir,'go.mod'),'module fixture\n\ngo 1.18\n');
  writeFileSync(join(dir,'base36.go'),'package base36\nfunc AppendDecode(dst []byte,s string)([]byte,error){return nil,nil}\nfunc DecodeString(s string)([]byte,error){return nil,nil}\n');
  for(const hidden of [false,true]){const f=appendDecodeFixture(hidden);writeFileSync(join(dir,f.path),f.content);}
  execFileSync('go',['test','-run','^$','.'],{cwd:dir,env:{...process.env,GOWORK:'off',GOPROXY:'off',GOSUMDB:'off',GOTOOLCHAIN:'local'}});
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('metrics select the requested fixture from a combined Go stream',()=>{
 const events=[false,true].map(hidden=>{const f=appendDecodeFixture(hidden);return{Action:'output',Test:f.name,Output:'FUSION_APPEND_DECODE '+JSON.stringify({split:hidden?'hidden':'public',cases:f.count,failures:[],mismatches:0,actualSha256:f.expectedSha256,expectedSha256:f.expectedSha256})+'\n'};});
 const receipt={valid:true,passed:true,events};
 assert.equal(appendDecodeMetrics(receipt,false).cases,9);
 assert.equal(appendDecodeMetrics(receipt,true).cases,10);
});
