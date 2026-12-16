import {runVerifiedWorkflow,runDirectReviewWorkflow} from './fusion-verified-workflow.mjs';

const validModel=value=>typeof value==='string'&&value.trim()&&value.length<=256;
const passed=result=>result.verification.compilerPassed&&result.verification.runtimePassed&&result.verification.advisoryPassed!==false;
async function bounded(signal,fn){
  signal.throwIfAborted();
  let abort;
  const stopped=new Promise((_,reject)=>{abort=()=>reject(signal.reason);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
  try{return await Promise.race([Promise.resolve().then(()=>{signal.throwIfAborted();return fn();}),stopped]);}
  finally{signal.removeEventListener('abort',abort);}
}

export async function runDiagnosticRepairWorkflow({models,invoke,verify,shouldTryCheap,onStep=()=>{},deadlineMs=900000,signal:callerSignal}){
  if(!models||!validModel(models.strong)||!validModel(models.cheap)||[invoke,verify,shouldTryCheap,onStep].some(fn=>typeof fn!=='function')||!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>1800000)throw Error('invalid_diagnostic_workflow');
  const strong=models.strong,cheap=models.cheap,deadline=AbortSignal.timeout(deadlineMs),signal=callerSignal?AbortSignal.any([callerSignal,deadline]):deadline,started=performance.now(),steps=[];
  let costMicros=0,cheapAttempted=false;
  const record=role=>async step=>{const row={...structuredClone(step),role};steps.push(row);await onStep(structuredClone(row));};
  function charge(result){if(!Number.isSafeInteger(costMicros+result.costMicros))throw Error('invalid_generation_receipt');costMicros+=result.costMicros;}
  const prefix=await runVerifiedWorkflow({models:{draft:strong,repair:strong},strategy:'cascade',maxAttempts:1,deadlineMs,signal,invoke:request=>invoke({...request,role:'draft'}),verify:request=>verify({...request,role:'draft'}),onStep:record('draft')});
  charge(prefix);
  const finish=(result,selectedRole)=>({artifact:structuredClone(result.artifact),verification:structuredClone(result.verification),passed:passed(result),selectedRole,cheapAttempted,costMicros,steps:structuredClone(steps),elapsedMs:performance.now()-started});
  if(passed(prefix))return finish(prefix,'draft');
  async function review(model,role){
    let result;
    if(prefix.artifact===null)result=await runVerifiedWorkflow({models:{draft:model,repair:model},strategy:'cascade',maxAttempts:1,deadlineMs,signal,invoke:request=>invoke({...request,stage:'admission-retry',role,feedback:structuredClone(prefix.verification)}),verify:request=>verify({...request,role}),onStep:step=>record(role)({...step,stage:'admission-retry'})});
    else result=await runDirectReviewWorkflow({model,artifact:prefix.artifact,initialCostMicros:0,maxRepairAttempts:0,deadlineMs,signal,invoke:request=>invoke({...request,role}),verify:request=>request.stage==='initial'?Promise.resolve(structuredClone(prefix.verification)):verify({...request,role})});
    if(prefix.artifact!==null){for(const step of result.steps)await bounded(signal,()=>record(role)(step));}
    charge(result);return result;
  }
  if(prefix.artifact!==null){
    const eligible=await bounded(signal,()=>shouldTryCheap({artifact:structuredClone(prefix.artifact),verification:structuredClone(prefix.verification),signal}));
    if(typeof eligible!=='boolean')throw Error('invalid_diagnostic_decision');
    if(eligible){cheapAttempted=true;const candidate=await review(cheap,'cheap-repair');if(passed(candidate))return finish(candidate,'cheap-repair');}
  }
  return finish(await review(strong,'strong-repair'),'strong-repair');
}

export function isWhitespaceOutputFailure(verification) {
  if (verification?.compilerPassed !== true || verification?.runtimePassed !== false) return false;
  const text = verification.feedback?.diagnostics;
  if (typeof text !== 'string' || text.length > 6000) return false;
  const failures = [...text.matchAll(/^--- FAIL: /gm)];
  const expected = [...text.matchAll(/^\s*expected:\s*\n/gm)];
  const actual = [...text.matchAll(/^\s*actual:\s*\n/gm)];
  if (failures.length !== 1 || expected.length !== 1 || actual.length !== 1) return false;
  const wantStart = expected[0].index + expected[0][0].length;
  const gotStart = actual[0].index + actual[0][0].length;
  if (wantStart >= actual[0].index || gotStart >= failures[0].index) return false;
  const want = text.slice(wantStart, actual[0].index), got = text.slice(gotStart, failures[0].index);
  return want !== got && want.replace(/\s/g, '').length > 0 && want.replace(/\s/g, '') === got.replace(/\s/g, '');
}
