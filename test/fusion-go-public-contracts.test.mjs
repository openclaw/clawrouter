import assert from 'node:assert/strict';
import test from 'node:test';
import {assessGoPublicContracts} from '../scripts/fusion-go-public-contracts.mjs';

const pkg='example/project';
function run(states, changes={}) {
 const failed=Object.values(states).includes('fail');
 const events=[{Action:'start',Package:pkg}];
 for(const name of Object.keys(states))events.push({Action:'run',Package:pkg,Test:name});
 events.push({Action:'output',Package:pkg,Test:Object.keys(states)[0],Output:'private-source-marker\n'});
 for(const [name,state] of Object.entries(states))if(state)events.push({Action:state,Package:pkg,Test:name});
 events.push({Action:failed?'fail':'pass',Package:pkg});
 return {stdout:events.map(e=>JSON.stringify(e)).join('\n'),exitCode:failed?1:0,...changes};
}
function setup() {
 const baseline=run({TestOriginal:'pass',TestOther:'pass',TestOptional:'skip'});
 const reference=run({TestFeature:'pass','TestFeature/exists':'pass','TestFeature/compatible':'pass'});
 const negative=run({TestFeature:'fail','TestFeature/exists':'fail','TestFeature/compatible':'pass'});
 return {baseline,candidate:baseline,contracts:[{id:'feature',requiredTests:['exists','compatible'].map(name=>({package:pkg,test:'TestFeature/'+name})),reference,negative,candidate:reference}]};
}

test('requires issue contracts in addition to unchanged original tests',()=>{
 const args=setup();args.contracts[0].candidate=args.contracts[0].negative;
 const failed=assessGoPublicContracts(args);assert.equal(failed.valid,true);assert.equal(failed.passed,false);assert.equal(failed.originalPassed,true);assert.equal(failed.assertions,4);assert.equal(failed.baselineSkipped,1);
 assert.deepEqual(failed.contracts[0].failedTests,[{package:pkg,test:'TestFeature/exists'}]);
 args.contracts[0].candidate=args.contracts[0].reference;const passed=assessGoPublicContracts(args);assert.equal(passed.passed,true);
 assert.doesNotMatch(JSON.stringify(passed),/private-source-marker/);
});

test('requires passing original baseline and a meaningful isolated negative contract',()=>{
 const badBase=setup();badBase.baseline=run({TestOriginal:'fail'});assert.throws(()=>assessGoPublicContracts(badBase),/public_baseline_not_passing/);
 const noRegression=setup();noRegression.contracts[0].negative=noRegression.contracts[0].reference;assert.throws(()=>assessGoPublicContracts(noRegression),/public_contract_negative_not_isolated/);
 const skipped=setup();skipped.contracts[0].negative=run({TestFeature:'fail','TestFeature/exists':'fail','TestFeature/compatible':'skip'});assert.throws(()=>assessGoPublicContracts(skipped),/public_contract_negative_not_isolated/);
});

test('rejects missing, failed or unrelated reference tests',()=>{
 for(const reference of [run({TestFeature:'pass','TestFeature/exists':'pass'}),run({TestFeature:'fail','TestFeature/exists':'fail','TestFeature/compatible':'pass'}),run({TestFeature:'pass','TestFeature/exists':'pass','TestFeature/compatible':'pass',TestUnrelated:'pass'})]){
  const args=setup();args.contracts[0].reference=reference;assert.throws(()=>assessGoPublicContracts(args),/public_contract_reference_not_passing/);
 }
});

test('refuses duplicate contract IDs and required identities',()=>{
 const ids=setup();ids.contracts.push({...ids.contracts[0]});assert.throws(()=>assessGoPublicContracts(ids),/invalid_public_contract_id/);
 const tests=setup();tests.contracts[0].requiredTests.push(tests.contracts[0].requiredTests[0]);assert.throws(()=>assessGoPublicContracts(tests),/duplicate_public_contract_test/);
});

test('new or missing original test identities and skips invalidate the whole verdict',()=>{
 for(const candidate of [run({TestOriginal:'pass',TestOptional:'skip'}),run({TestOriginal:'pass',TestOther:'pass'}),run({TestOriginal:'pass',TestOther:'pass',TestOptional:'skip',TestNew:'skip'}),run({TestOriginal:'pass',TestOther:'pass',TestOptional:'skip',TestNew:'pass'})]){
  const args=setup();args.candidate=candidate;const verdict=assessGoPublicContracts(args);assert.equal(verdict.valid,false);assert.equal(verdict.passed,false);
 }
});

test('complete original failures reject an artifact without pretending coverage is missing',()=>{
 const args=setup();args.candidate=run({TestOriginal:'fail',TestOther:'pass',TestOptional:'skip'});const result=assessGoPublicContracts(args);assert.equal(result.valid,true);assert.equal(result.passed,false);assert.equal(result.originalPassed,false);
});

test('missing or interrupted contract tests are incomplete, not a repairable conclusive failure',()=>{
 for(const candidate of [run({TestFeature:'pass','TestFeature/compatible':'pass'}),run({TestFeature:'fail','TestFeature/exists':null,'TestFeature/compatible':'pass'})]){
  const args=setup();args.contracts[0].candidate=candidate;const result=assessGoPublicContracts(args);assert.equal(result.valid,false);assert.equal(result.passed,false);
 }
});

test('recognizes a conclusive known-package compile failure without inventing contract runs',()=>{
 const args=setup();args.candidate={stdout:'FAIL\texample/project [build failed]\n',exitCode:1};args.contracts[0].candidate=null;
 const result=assessGoPublicContracts(args);assert.equal(result.valid,true);assert.equal(result.kind,'compile-failed');assert.equal(result.assertions,0);assert.equal(result.passed,false);
});


test('a contract negative cannot hide an unrelated package failure without test events',()=>{
 const args=setup(), extra=(action)=>[JSON.stringify({Action:'start',Package:'example/empty'}),JSON.stringify({Action:action,Package:'example/empty'})].join('\n');
 args.contracts[0].reference.stdout+='\n'+extra('pass');
 args.contracts[0].negative.stdout+='\n'+extra('fail');
 assert.throws(()=>assessGoPublicContracts(args),/public_contract_negative_not_isolated/);
});

test('compile rejection requires every unaffected package and test to finish',()=>{
 const args=setup();
 const other=run({TestUnaffected:'pass'}).stdout.replaceAll('example/project','example/other');
 args.baseline.stdout+='\n'+other;
 args.candidate={stdout:'FAIL\texample/project [build failed]\n',exitCode:1};args.contracts[0].candidate=null;
 assert.equal(assessGoPublicContracts(args).valid,false);
 args.candidate.stdout+=other;
 assert.equal(assessGoPublicContracts(args).kind,'compile-failed');
 args.candidate.stdout=args.candidate.stdout.replace('"Action":"pass","Package":"example/other","Test":"TestUnaffected"','"Action":"output","Package":"example/other","Test":"TestUnaffected"');
 assert.equal(assessGoPublicContracts(args).valid,false);
});


test('compiler rejection can omit baseline packages with no test identities',()=>{
 const args=setup();
 const emptyPackage=[{Action:'start',Package:'example/command'}, {Action:'pass',Package:'example/command'}].map(JSON.stringify).join('\n');
 args.baseline.stdout+='\n'+emptyPackage;
 args.candidate={stdout:'FAIL\texample/project [build failed]\n',exitCode:1};args.contracts[0].candidate=null;
 const verdict=assessGoPublicContracts(args);
 assert.equal(verdict.valid,true);assert.equal(verdict.passed,false);assert.equal(verdict.kind,'compile-failed');
 assert.deepEqual(verdict.unobservedTestlessPackages,['example/command']);
 const extra=[{Action:'start',Package:'example/unknown'}, {Action:'pass',Package:'example/unknown'}].map(JSON.stringify).join('\n');
 args.candidate.stdout+=extra;assert.equal(assessGoPublicContracts(args).valid,false);
});

test('compiler rejection cannot omit packages with only skipped tests',()=>{
 const args=setup();args.baseline.stdout+='\n'+run({TestOptionalOnly:'skip'}).stdout.replaceAll('example/project','example/optional');
 args.candidate={stdout:'FAIL\texample/project [build failed]\n',exitCode:1};args.contracts[0].candidate=null;
 assert.equal(assessGoPublicContracts(args).valid,false);
});

test('passing acceptance still requires testless packages to be present',()=>{
 const args=setup();
 args.baseline={...args.baseline,stdout:args.baseline.stdout+'\n'+[{Action:'start',Package:'example/command'}, {Action:'pass',Package:'example/command'}].map(JSON.stringify).join('\n')};
 assert.equal(assessGoPublicContracts(args).valid,false);
});
