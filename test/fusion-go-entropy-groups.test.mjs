import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {normalizeGoEntropyGroups} from '../scripts/fusion-go-entropy-groups.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function setup({labels=['Abcd1234','Efgh5678'],states=['pass','pass'],completion=[1,0],parent='pass'}={}){
 const pkg='example/tests',p='TestTable',events=[{Action:'start',Package:pkg},{Action:'run',Package:pkg,Test:p},...labels.map(label=>({Action:'run',Package:pkg,Test:p+'/'+label})),...completion.map(i=>({Action:states[i],Package:pkg,Test:p+'/'+labels[i]})),{Action:parent,Package:pkg,Test:p},{Action:states.includes('fail')||parent==='fail'?'fail':'pass',Package:pkg}];
 const files={'table_test.go':'source audited separately\n'.repeat(45),'random.go':'entropy helper audited separately'};
 const contract={schema:'fusion.go-entropy-source-contract.v1',sources:Object.entries(files).map(([path,content])=>({path,sha256:hash(content)})),groups:[{package:pkg,parent:p,sites:[{file:'table_test.go',line:20,count:1,kind:'Rand'},{file:'table_test.go',line:40,count:1,kind:'RandId'}]}]};contract.sha256=hash(JSON.stringify(contract));
 return {files,contract,run:{stdout:events.map(JSON.stringify).join('\n'),exitCode:states.includes('fail')||parent==='fail'?1:0}};
}
test('maps by child start order across source sites despite reversed completions',()=>{const input=setup();const r=normalizeGoEntropyGroups(input);assert.equal(r.children,2);assert.match(r.run.stdout,/@entropy_20_1/);assert.match(r.run.stdout,/@entropy_40_1/);assert.doesNotMatch(r.run.stdout,/Abcd1234|Efgh5678/);assert.equal(r.run.exitCode,0);});
test('independent entropy strings produce the same normalized identities',()=>{const a=normalizeGoEntropyGroups(setup()),b=normalizeGoEntropyGroups(setup({labels:['Zyxw9999','abcd1234abcd1234']}));assert.equal(a.normalizedSha256,b.normalizedSha256);});
test('source and contract modifications are rejected',()=>{let input=setup();input.files['random.go']='changed';assert.throws(()=>normalizeGoEntropyGroups(input),/entropy_source_hash_mismatch/);input=setup();input.contract.groups[0].sites[0].count++;assert.throws(()=>normalizeGoEntropyGroups(input),/entropy_contract_hash_mismatch/);});
test('failed skipped or missing children and failed parent cannot normalize',()=>{for(const states of [['fail','pass'],['skip','pass']])assert.throws(()=>normalizeGoEntropyGroups(setup({states})),/entropy_child_not_passing/);assert.throws(()=>normalizeGoEntropyGroups(setup({parent:'fail'})),/entropy_parent_not_passing/);const input=setup();input.run.stdout=input.run.stdout.split('\n').filter(line=>!line.includes('Efgh5678')).join('\n');assert.throws(()=>normalizeGoEntropyGroups(input),/entropy_child_count_mismatch/);});
test('nested labels or names outside the proven entropy shapes reject',()=>{assert.throws(()=>normalizeGoEntropyGroups(setup({labels:['Abcd1234/nested','Efgh5678']})),/entropy_child_not_passing/);assert.throws(()=>normalizeGoEntropyGroups(setup({labels:['static','Efgh5678']})),/unproven_entropy_label/);});
test('random-ID fallback and duplicate-name suffix remain supported',()=>{assert.equal(normalizeGoEntropyGroups(setup({labels:['Abcd1234#01','ZyXw5678#02']})).children,2);});
test('wrong package and truncated children reject',()=>{const a=setup();a.run.stdout=a.run.stdout.replaceAll('example/tests','example/other');assert.throws(()=>normalizeGoEntropyGroups(a),/entropy_parent_not_passing/);const b=setup();b.run.stdout=b.run.stdout.split('\n').filter(line=>!line.includes('"Action":"pass"')).join('\n');assert.throws(()=>normalizeGoEntropyGroups(b),/incomplete_entropy_run/);});


function reseal(input) {
 const {sha256,...payload}=input.contract;
 input.contract={...payload,sha256:hash(JSON.stringify(payload))};
 return input;
}

test('rejects duplicate groups, sources and source sites outside their file',()=>{
 let input=setup();input.contract.groups.push(structuredClone(input.contract.groups[0]));
 assert.throws(()=>normalizeGoEntropyGroups(reseal(input)),/invalid_entropy_group/);
 input=setup();input.contract.sources.push(structuredClone(input.contract.sources[0]));
 assert.throws(()=>normalizeGoEntropyGroups(reseal(input)),/invalid_entropy_source/);
 input=setup();input.contract.groups[0].sites[0].line=1000;
 assert.throws(()=>normalizeGoEntropyGroups(reseal(input)),/invalid_entropy_site/);
 input=setup();input.contract.groups[0].sites[1].line=20;
 assert.throws(()=>normalizeGoEntropyGroups(reseal(input)),/invalid_entropy_site/);
});

test('preserves unrelated failed tests and raw output text',()=>{
 const input=setup();const rows=input.run.stdout.split('\n').map(JSON.parse);
 rows.splice(2,0,{Action:'output',Package:'example/tests',Test:'TestTable',Output:'Abcd1234 raw diagnostic'});
 rows.splice(-1,0,{Action:'run',Package:'example/tests',Test:'TestOther'},{Action:'fail',Package:'example/tests',Test:'TestOther'});
 rows.at(-1).Action='fail';input.run={stdout:rows.map(JSON.stringify).join('\n'),exitCode:1};
 const result=normalizeGoEntropyGroups(input);
 assert.equal(result.run.exitCode,1);
 assert.match(result.run.stdout,/Abcd1234 raw diagnostic/);
 assert.match(result.run.stdout,/"Action":"fail","Package":"example\/tests","Test":"TestOther"/);
});

test('rejects timeout status even when every recorded group passed',()=>{
 const input=setup();input.run.exitCode=124;
 assert.throws(()=>normalizeGoEntropyGroups(input),/incomplete_entropy_run/);
});
