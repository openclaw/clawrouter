import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverTrain } from '../scripts/deploy-train.mjs';
import { deploymentMessage, splitVersions } from '../scripts/deploy-train-policy.mjs';

test('successful recovery preserves its rollback return value', async () => {
  const blue='11111111-1111-1111-1111-111111111111',green='22222222-2222-2222-2222-222222222222';
  const state={blue,green,run:'123',sha:'a'.repeat(40),status:'rolling',unsafe:false,exposed:true,deploymentId:'before'};
  const calls=[];
  const result=await recoverTrain({state,api:{latest:async()=>({id:'live',versions:splitVersions(blue,green,50),annotations:{'workers/message':deploymentMessage(state)}}),deploy:async(...args)=>{calls.push(args);return{id:'restored'};}}});
  assert.equal(result,'rollback');assert.equal(calls.length,1);assert.deepEqual(calls[0][0],[{version_id:blue,percentage:100}]);
  assert.equal(state.status,'rolled-back');assert.equal(state.deploymentId,'restored');
});
