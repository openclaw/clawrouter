import assert from 'node:assert/strict';
import test from 'node:test';
import {hash} from '../scripts/fusion-workloads.mjs';
import {runGatewayCandidateLocalization} from '../scripts/fusion-gateway-candidate-localization.mjs';
import {runGatewayScopedRepair} from '../scripts/fusion-gateway-scoped-repair.mjs';
import {createGatewayTransport} from '../scripts/fusion-gateway-transport.mjs';
import {SpendLedger} from '../scripts/fusion-agent-benchmark.mjs';

const select = {action:'select',editPaths:['src/main.js'],readOnlyPaths:['src/helper.js'],
  selectors:['src/main.js:2-2','src/helper.js']};
const response = content => Response.json({model:'upstream',choices:[{message:{role:'assistant',content:JSON.stringify(content)},finish_reason:'stop'}],
  usage:{prompt_tokens:2,completion_tokens:3,total_tokens:5}});
function setup(actions = [select], persist = async()=>{}) {
  const requests=[];
  const ledger=new SpendLedger({trialBudgetMicros:1000,campaignBudgetMicros:1000,priorCostMicros:0},persist);
  const transport=createGatewayTransport({baseUrl:'https://router.example',apiKey:'fixture',fetcher:async(_url,options)=>{
    const body=JSON.parse(options.body);requests.push(body);
    const action=actions[requests.length-1];return typeof action==='function'?action(body):response(action);
  }});
  const files=[{path:'src/main.js',content:'before\nbad\nafter\n'}];
  const config={transport,ledger,pricing:{costBasis:'gateway_client_estimate',pins:[{model:'example/planner'},{model:'example/worker'},{model:'example/strong'}],quote:()=>20,estimate:()=>5},
    trialId:'localize',model:'example/planner',task:{editPaths:['src/main.js']},files,
    expectedDigests:{'src/main.js':hash(files[0].content)},contextFiles:[{path:'src/helper.js',content:'helper\n'}],
    modelInput:{instanceId:'example-1',repository:'example/repo',baseCommit:'a'.repeat(40),
      issues:[{number:1,title:'Fix the result',body:'Return the expected value.',hidden:'private-evaluator'}],hints:'private-hint',evaluation:'private-reference'},
    publicFeedback:'The public value assertion failed.'};
  return {config,requests,ledger};
}

test('returns source-bound repair targets and accounts every discovery turn', async()=>{
  const state=setup([{action:'list'},{action:'read',selectors:['src/main.js']},select]);
  const result=await runGatewayCandidateLocalization(state.config);
  assert.deepEqual(result.targets,[{path:'src/main.js',sourceWindows:[{startLine:2,endLine:2}]}]);
  assert.equal(result.binding.baseRevision,'a'.repeat(40));
  assert.equal(result.binding.candidateDigests['src/main.js'],hash(state.config.files[0].content));
  assert.equal(result.costMicros,15);assert.equal(state.ledger.total(),15);
  assert.ok(Object.isFrozen(result.targets[0].sourceWindows));
  assert.match(JSON.stringify(state.requests),/current candidate/);
  assert.doesNotMatch(JSON.stringify(state.requests),/private-evaluator|private-reference|private-hint/);
  assert.doesNotMatch(JSON.stringify(result),/before|public value assertion/);
});

test('rejects stale hashes, missing files, collisions and invalid feedback before dispatch', async()=>{
  for(const change of [s=>{s.expectedDigests['src/main.js']='0'.repeat(64);},
    s=>{s.expectedDigests.extra=hash('x');},s=>{s.files=[];},
    s=>{s.contextFiles=[{path:'src/main.js',content:'collision'}];},
    s=>{s.publicFeedback='';},s=>{s.publicFeedback='x'.repeat(2049);},
    s=>{s.modelInput.baseCommit='not-a-revision';}]) {
    const state=setup();change(state.config);
    await assert.rejects(runGatewayCandidateLocalization(state.config));
    assert.equal(state.requests.length,0);assert.equal(state.ledger.total(),0);
  }
});

test('context files cannot become editable repair targets', async()=>{
  const state=setup([{action:'select',editPaths:['src/helper.js'],readOnlyPaths:[],selectors:['src/helper.js']}]);
  await assert.rejects(runGatewayCandidateLocalization({...state.config,maxTurns:1}),error=>{
    assert.equal(error.message,'discovery_turn_limit');
    assert.equal(error.discovery.toolErrors[0].code,'discovery_readonly_path');
    assert.equal(error.localization.binding.candidateDigests['src/main.js'],hash(state.config.files[0].content));return true;
  });
  assert.equal(state.ledger.total(),5);assert.equal(state.requests.length,1);
});

test('snapshots candidate, context and feedback before asynchronous work', async()=>{
  const state=setup([()=>{
    state.config.files[0].content='caller-mutated-private';state.config.contextFiles[0].content='caller-mutated-private';
    state.config.publicFeedback='caller-mutated-private';return response(select);
  }]);
  const result=await runGatewayCandidateLocalization(state.config);
  assert.equal(result.binding.candidateDigests['src/main.js'],hash('before\nbad\nafter\n'));
  assert.equal(result.selection.sourceHashes['src/helper.js'],hash('helper\n'));
  assert.doesNotMatch(JSON.stringify(state.requests),/caller-mutated-private/);
});

test('unknown HTTP charges remain held and retain candidate identity', async()=>{
  const state=setup([()=>new Response('private provider response',{status:400})]);
  await assert.rejects(runGatewayCandidateLocalization(state.config),error=>{
    assert.equal(error.message,'gateway_group_accounting_failed');
    assert.equal(error.attempts[0].costMicros,null);assert.ok(error.localization.binding.candidateManifestSha256);
    assert.doesNotMatch(JSON.stringify(error),/private provider/);return true;
  });
  assert.equal(state.ledger.total(),20);assert.equal(state.ledger.blocked,true);
});

test('cancellation after settlement retains paid discovery evidence and returns no targets', async()=>{
  const controller=new AbortController();let state;
  state=setup([select],async()=>{
    if(state?.ledger.attempts.some(row=>row.costMicros===5))controller.abort();
  });
  await assert.rejects(runGatewayCandidateLocalization({...state.config,signal:controller.signal}),error=>{
    assert.equal(error.discovery.usageReceipts[0].costMicros,5);
    assert.ok(error.localization.binding.candidateManifestSha256);return true;
  });
  assert.equal(state.ledger.total(),5);assert.equal(state.requests.length,1);
});

test('automatic targets drive candidate repair while planner and editor costs stay separate', async()=>{
  const state=setup([select,body=>{
    const prompt=JSON.parse(body.messages[1].content);
    assert.equal(prompt.editableFiles[0].content,'2|bad\n');
    return response({edits:[{path:'src/main.js',startLine:2,search:'bad\n',replace:'fixed\n'}]});
  }]);
  const original=[{path:'src/main.js',content:'before\nbroken\nafter\n'}];let localization;
  const repaired=await runGatewayScopedRepair({transport:state.config.transport,pricing:state.config.pricing,ledger:state.ledger,
    trialId:'repair',task:state.config.task,originals:original,expectedDigests:{'src/main.js':hash(original[0].content)},
    instruction:'Fix the result',workers:[{id:'worker',path:'src/main.js',model:'example/worker'}],fallbackModel:'example/strong',
    workerRepairSource:'candidate',repairWorkerOnTestFailure:true,expectedTests:1,
    resumeInitialCandidate:{files:state.config.files,expectedDigests:state.config.expectedDigests},
    verify:async(files,{phase})=>{
      if(phase==='initial'){
        localization=await runGatewayCandidateLocalization({...state.config,files,expectedDigests:{'src/main.js':hash(files[0].content)}});
        return{valid:true,passed:false,assertions:1,workerRepairs:localization.targets.map(target=>({...target,feedback:state.config.publicFeedback}))};
      }
      return{valid:true,passed:files[0].content==='before\nfixed\nafter\n',assertions:1};
    }});
  assert.equal(repaired.passed,true);assert.equal(localization.costMicros,5);assert.equal(repaired.costMicros,5);
  assert.equal(state.ledger.total(),localization.costMicros+repaired.costMicros);
  assert.equal(state.requests.length,2);
});

test('candidate localization fits source pages without spending a turn on an output-limit error', async()=>{
  const state=setup([{action:'read',selectors:['src/main.js']},body=>{
    const result=JSON.parse(body.messages.at(-2).content);
    assert.equal(result.error,undefined);assert.equal(result.views[0].truncated,true);
    assert.ok(result.views[0].nextLine>1);assert.ok(result.views[0].endLine<60);
    return response({...select,readOnlyPaths:[],selectors:['src/main.js:1-2']});
  }]);
  state.config.files[0].content=('x'.repeat(180)+'\n').repeat(60);
  state.config.expectedDigests['src/main.js']=hash(state.config.files[0].content);
  const result=await runGatewayCandidateLocalization({...state.config,maxTurns:2,maxResultBytes:1024});
  assert.equal(result.costMicros,10);assert.deepEqual(result.toolErrors,[]);
  assert.equal(result.discovery.fitReadResults,true);
});

test('candidate callers may retain strict read rejection and invalid fitting fails before calls', async()=>{
  const state=setup([{action:'read',selectors:['src/main.js']}]);
  state.config.files[0].content=('x'.repeat(180)+'\n').repeat(60);
  state.config.expectedDigests['src/main.js']=hash(state.config.files[0].content);
  await assert.rejects(runGatewayCandidateLocalization({...state.config,maxTurns:1,maxResultBytes:1024,fitReadResults:false}),error=>{
    assert.equal(error.discovery.toolErrors[0].code,'discovery_output_limit');return true;
  });
  const invalid=setup();await assert.rejects(runGatewayCandidateLocalization({...invalid.config,fitReadResults:'yes'}));
  assert.equal(invalid.requests.length,0);
});


test('candidate localization supplies the current call budget by default and can opt out', async()=>{
  for(const includeCallBudget of [undefined,false]) {
    const state=setup();
    if(includeCallBudget!==undefined)state.config.includeCallBudget=includeCallBudget;
    const result=await runGatewayCandidateLocalization(state.config);
    assert.equal(result.includeCallBudget,includeCallBudget===false?undefined:true);
    const budget=JSON.parse(state.requests[0].messages.at(-1).content).discoveryBudget;
    assert.deepEqual(budget,includeCallBudget===false?undefined:{remainingModelCalls:3,finalCall:false,maxSelectedBytes:16384,maxWindowsPerFile:3});
  }
});
