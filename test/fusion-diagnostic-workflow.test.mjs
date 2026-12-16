import assert from 'node:assert/strict';
import test from 'node:test';
import {runDiagnosticRepairWorkflow} from '../scripts/fusion-diagnostic-workflow.mjs';
const artifact=(id,ok)=>({id,ok}),models={strong:'strong',cheap:'cheap'};
const verify=async({artifact})=>({runtimePassed:artifact.ok,compilerPassed:true,feedback:'public result'});
async function run(outputs,eligible=true){let i=0;const calls=[],steps=[];const result=await runDiagnosticRepairWorkflow({models,verify,shouldTryCheap:()=>eligible,onStep:s=>steps.push(s),invoke:async r=>{calls.push(r);return{artifact:outputs[i++],costMicros:10};}});return{result,calls,steps};}
test('a passing strong prefix stops after one charged call',async()=>{const{result:r,calls}=await run([artifact('prefix',true)]);assert.equal(calls.length,1);assert.equal(r.selectedRole,'draft');assert.equal(r.costMicros,10);assert.equal(r.cheapAttempted,false);});
test('eligible public failure can finish with one cheap repair',async()=>{const{result:r,calls}=await run([artifact('prefix',false),artifact('cheap',true)]);assert.deepEqual(calls.map(c=>c.role),['draft','cheap-repair']);assert.equal(r.artifact.id,'cheap');assert.equal(r.costMicros,20);assert.equal(r.passed,true);});
test('strong fallback uses original prefix after a failed cheap attempt',async()=>{const{result:r,calls,steps}=await run([artifact('prefix',false),artifact('cheap',false),artifact('strong',true)]);assert.equal(calls.length,3);assert.equal(calls[2].artifact.id,'prefix');assert.equal(calls[2].feedback.feedback,'public result');assert.equal(r.costMicros,30);assert.equal(r.selectedRole,'strong-repair');assert.deepEqual(steps.map(s=>s.role),['draft','cheap-repair','strong-repair']);});
test('ineligible and missing prefixes bypass cheap work',async()=>{const x=await run([artifact('prefix',false),artifact('strong',true)],false);assert.deepEqual(x.calls.map(c=>c.role),['draft','strong-repair']);const y=await run([null,artifact('strong',true)]);assert.equal(y.calls[1].stage,'admission-retry');assert.equal(y.steps[1].stage,'admission-retry');assert.equal(y.result.cheapAttempted,false);});
test('provider failures and invalid predicate results stop without another call',async()=>{let calls=0;await assert.rejects(runDiagnosticRepairWorkflow({models,verify,shouldTryCheap:()=>true,invoke:async()=>{calls++;throw Error('unavailable');}}),/unavailable/);assert.equal(calls,1);calls=0;await assert.rejects(runDiagnosticRepairWorkflow({models,verify,shouldTryCheap:()=>null,invoke:async()=>{calls++;return{artifact:artifact('prefix',false),costMicros:10};}}),/invalid_diagnostic_decision/);assert.equal(calls,1);});
test('predicate mutation cannot change the original fallback input',async()=>{const calls=[];await runDiagnosticRepairWorkflow({models,verify,shouldTryCheap:({artifact,verification})=>{artifact.id='mutated';verification.feedback='mutated';return false;},invoke:async r=>{calls.push(r);return{artifact:artifact(calls.length===1?'original':'fixed',calls.length>1),costMicros:10};}});assert.equal(calls[1].artifact.id,'original');assert.equal(calls[1].feedback.feedback,'public result');});

test('the optional whitespace hint is conservative and never accepts a patch',async()=>{
 const {isWhitespaceOutputFailure}=await import('../scripts/fusion-diagnostic-workflow.mjs');
 const diagnostic=(want,got)=>({compilerPassed:true,runtimePassed:false,feedback:{diagnostics:`expected:\n${want}\nactual:\n${got}\n--- FAIL: TestOutput (0.00s)\n`}});
 assert.equal(isWhitespaceOutputFailure(diagnostic('  # text','#   text')),true);
 assert.equal(isWhitespaceOutputFailure(diagnostic('value = 1','value = 2')),false);
 const success=diagnostic(' x','x ');success.runtimePassed=true;assert.equal(isWhitespaceOutputFailure(success),false);
 const ambiguous=diagnostic(' x','x ');ambiguous.feedback.diagnostics+='--- FAIL: Other (0.00s)\n';assert.equal(isWhitespaceOutputFailure(ambiguous),false);
});

test('the public workflow replays every measured candidate while skipping comparison-only calls',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {isWhitespaceOutputFailure}=await import('../scripts/fusion-diagnostic-workflow.mjs');
 const data=JSON.parse(await readFile(new URL('./fixtures/fusion/diagnostic-budget-results.json',import.meta.url),'utf8'));
 for(const {task,comparison,prefixDiagnostic}of data.comparisons){
  const calls=data.calls.filter(c=>c.task===task),used=new Set(),model=calls.find(c=>c.branch==='strong-draft').model;
  const result=await runDiagnosticRepairWorkflow({models:{strong:model,cheap:data.calls.find(c=>c.branch==='cheap-repair')?.model??'unused-cheap'},shouldTryCheap:({verification})=>isWhitespaceOutputFailure(verification),invoke:async request=>{const branch={'draft':'strong-draft','cheap-repair':'cheap-repair','strong-repair':'strong-review'}[request.role],c=calls.find(c=>c.branch===branch);assert.ok(c);assert.equal(used.has(c.id),false);used.add(c.id);assert.equal(request.model,c.model);assert.equal(request.stage,c.stage);if(request.artifact)assert.equal(request.artifact.id,comparison.prefix.artifactId);return{artifact:c.patch?{id:c.id}:null,costMicros:c.costMicros,feedback:c.artifactRejection};},verify:async({artifact})=>{const c=calls.find(c=>c.id===artifact.id);return{compilerPassed:c.visible.valid,runtimePassed:c.visible.valid&&c.visible.passed,feedback:{diagnostics:c.branch==='strong-draft'?prefixDiagnostic.diagnostics:'public repair feedback'}};}});
  const expected=data.records.find(r=>r.task===task&&r.arm==='reverse-cascade');assert.equal(result.artifact?.id??null,expected.artifactId);assert.equal(result.passed,expected.publicPassed);assert.equal(result.costMicros,expected.costMicros);assert.equal(result.cheapAttempted,Boolean(comparison.cheapRepair));assert.equal(result.costMicros,result.steps.reduce((n,s)=>n+s.costMicros,0));assert.equal(used.size,result.steps.length);
 }
});

test('three valid failures return a failed result without an unbounded retry',async()=>{const{result,calls}=await run([artifact('prefix',false),artifact('cheap',false),artifact('strong',false)]);assert.equal(calls.length,3);assert.equal(result.passed,false);assert.equal(result.costMicros,30);});
test('an already aborted caller or invalid models cannot launch work',async()=>{let calls=0;const invoke=async()=>{calls++;return{artifact:null,costMicros:0};};await assert.rejects(runDiagnosticRepairWorkflow({models,invoke,verify,shouldTryCheap:()=>true,signal:AbortSignal.abort(Error('cancelled'))}),/cancelled/);await assert.rejects(runDiagnosticRepairWorkflow({models:{strong:'',cheap:'cheap'},invoke,verify,shouldTryCheap:()=>true}),/invalid_diagnostic_workflow/);assert.equal(calls,0);});
