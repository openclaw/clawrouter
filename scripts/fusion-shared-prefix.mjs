import {runVerifiedWorkflow} from './fusion-verified-workflow.mjs';

export async function compareSharedPrefix({models,invoke,verify,order=['repair-first','strong-fallback'],deadlineMs=900000,signal}){
 const branchOrder=Array.isArray(order)?[...order]:[];
 if(branchOrder.length!==2||new Set(branchOrder).size!==2||!branchOrder.every(x=>['repair-first','strong-fallback'].includes(x))||typeof invoke!=='function'||typeof verify!=='function'||!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>1800000)throw new Error('invalid_shared_prefix_comparison');
 const sharedSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(deadlineMs)]):AbortSignal.timeout(deadlineMs),physicalCalls=[];let physicalCostMicros=0;
 const dispatch=async(branch,request)=>{
  const value=await invoke({...request,branch}),costMicros=value?.costMicros,artifact=value?.artifact;
  if(!value||!Object.hasOwn(value,'artifact')||artifact===undefined||!Number.isSafeInteger(costMicros)||costMicros<0||!Number.isSafeInteger(physicalCostMicros+costMicros))throw new Error('invalid_shared_prefix_receipt');
  const result={artifact:structuredClone(artifact),costMicros,...(value.feedback===undefined?{}:{feedback:structuredClone(value.feedback)})};
  physicalCostMicros+=costMicros;physicalCalls.push({branch,stage:request.stage,model:request.model,costMicros});return result;
 };
 const common={models:structuredClone(models),strategy:'cascade',deadlineMs,signal:sharedSignal,repairMissingDraft:false,fallbackMode:'fresh'};
 const prefix=await runVerifiedWorkflow({...common,maxAttempts:1,invoke:request=>dispatch('prefix',request),verify:request=>verify({...request,branch:'prefix'})});
 const branches={};
 for(const branch of branchOrder){
  sharedSignal.throwIfAborted();
  if(prefix.passed){branches[branch]={result:structuredClone(prefix),tailCostMicros:0,tailElapsedMs:0,attributedCostMicros:prefix.costMicros,attributedElapsedMs:prefix.elapsedMs};continue;}
  const result=await runVerifiedWorkflow({...common,draftAttempts:branch==='repair-first'?2:1,maxAttempts:branch==='repair-first'?3:2,
   invoke:request=>request.stage==='draft'?Promise.resolve({artifact:structuredClone(prefix.artifact),costMicros:prefix.costMicros,feedback:structuredClone(prefix.verification.feedback)}):dispatch(branch,request),
   verify:request=>request.stage==='draft'?Promise.resolve(structuredClone(prefix.verification)):verify({...request,branch})});
  branches[branch]={result,tailCostMicros:result.costMicros-prefix.costMicros,tailElapsedMs:result.elapsedMs,attributedCostMicros:result.costMicros,attributedElapsedMs:prefix.elapsedMs+result.elapsedMs};
 }
 return{prefix,branches,order:branchOrder,physicalCalls,physicalCostMicros};
}
