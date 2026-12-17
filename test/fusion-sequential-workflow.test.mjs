import assert from 'node:assert/strict';
import test from 'node:test';
import {runSequentialWorkflow} from '../scripts/fusion-verified-workflow.mjs';

const stages = [{id: 'library', model: 'small/library'}, {id: 'caller', model: 'small/caller'}];
const passed = {runtimePassed: true, compilerPassed: true};

test('ordered workers receive the verified artifact and only the final check accepts the task', async () => {
  const events = [], observed = [];
  const result = await runSequentialWorkflow({stages, artifact: {library: false, caller: false}, initialCostMicros: 2,
    invoke: async ({stage, artifact, model, index, final}) => {
      events.push('invoke:' + stage);
      assert.equal(model, stages[index].model);
      assert.equal(final, stage === 'caller');
      if (stage === 'caller') assert.equal(artifact.library, true);
      return {artifact: {...artifact, [stage]: true}, costMicros: stage === 'library' ? 3 : 5};
    }, verify: ({stage, artifact, final}) => {
      events.push('verify:' + stage);
      assert.equal(artifact.library, true);
      if (final) assert.equal(artifact.caller, true);
      return passed;
    }, onStep: step => observed.push(step)});
  assert.deepEqual(events, ['invoke:library', 'verify:library', 'invoke:caller', 'verify:caller']);
  assert.deepEqual(observed.map(s => s.publicPassed), [false, true]);
  assert.equal(result.publicPassed, true);
  assert.equal(result.completedStages, 2);
  assert.equal(result.costMicros, 10);
  assert.deepEqual(result.artifact, {library: true, caller: true});
});

for (const verification of [{runtimePassed: false, compilerPassed: true},
  {runtimePassed: true, compilerPassed: false}, {...passed, advisoryPassed: false}]) {
  test('failed intermediate verification stops the next worker and retains its cost: ' + JSON.stringify(verification), async () => {
    let calls = 0;
    const result = await runSequentialWorkflow({stages, artifact: 'original', invoke: () => {
      calls++; return {artifact: 'rejected', costMicros: 7};
    }, verify: () => verification});
    assert.equal(calls, 1);
    assert.equal(result.publicPassed, false);
    assert.equal(result.completedStages, 0);
    assert.equal(result.costMicros, 7);
    assert.equal(result.artifact, 'rejected');
  });
}

test('a failed final check never promotes a successful intermediate stage', async () => {
  const result = await runSequentialWorkflow({stages, artifact: 0,
    invoke: ({index}) => ({artifact: index + 1, costMicros: 3}),
    verify: ({final}) => ({runtimePassed: !final, compilerPassed: true})});
  assert.equal(result.publicPassed, false);
  assert.equal(result.completedStages, 1);
  assert.equal(result.costMicros, 6);
  assert.deepEqual(result.steps.map(s => s.publicPassed), [false, false]);
});

test('stage plans and artifacts are isolated from callers and callbacks', async () => {
  const plan = structuredClone(stages), original = {value: 1};
  const result = await runSequentialWorkflow({stages: plan, artifact: original,
    invoke: ({artifact, index, model}) => {
      assert.equal(model, stages[index].model);
      assert.equal(artifact.value, index + 1);
      plan[1].model = 'mutated'; original.value = 99;
      artifact.value++;
      return {artifact, costMicros: 1};
    }, verify: ({artifact}) => {artifact.value = 99; return passed;},
    onStep: step => {step.publicPassed = false; step.costMicros = 99;}});
  assert.deepEqual(result.artifact, {value: 3});
  assert.equal(result.publicPassed, true);
  assert.equal(result.costMicros, 2);
  assert.equal(result.steps.at(-1).publicPassed, true);
});

test('all stage configurations reject before the first provider call', async () => {
  for (const plan of [[], [...stages, stages[0]], [stages[0], {id: 'caller', model: ''}],
    [stages[0], {id: 'caller', model: 'x', extra: true}], [stages[0], ,],
    [Object.assign([], stages[0])], Array.from({length: 9}, (_, i) => ({id: 'stage' + i, model: 'x'}))]) {
    await assert.rejects(runSequentialWorkflow({stages: plan, artifact: {},
      invoke: () => assert.fail('unexpected invocation'), verify: () => passed}), /invalid_sequential_workflow/);
  }
});

test('null output stops without verifying or dispatching another worker', async () => {
  const result = await runSequentialWorkflow({stages, artifact: {},
    invoke: () => ({artifact: null, costMicros: 4}), verify: () => assert.fail('unexpected verification')});
  assert.equal(result.publicPassed, false);
  assert.equal(result.costMicros, 4);
  assert.equal(result.steps.length, 1);
});

test('malformed generation and verification receipts cannot advance the workflow', async () => {
  for (const generation of [{artifact: {}, costMicros: -1}, {costMicros: 1}, {artifact: {}, costMicros: 1.5}]) {
    await assert.rejects(runSequentialWorkflow({stages, artifact: {}, invoke: () => generation,
      verify: () => passed}), /invalid_generation_receipt/);
  }
  let calls = 0;
  await assert.rejects(runSequentialWorkflow({stages, artifact: {},
    invoke: () => {calls++; return {artifact: {}, costMicros: 1};}, verify: () => ({runtimePassed: true})}), /invalid_verification_receipt/);
  assert.equal(calls, 1);
});

test('abort after intermediate verification does not dispatch the dependent worker', async () => {
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(runSequentialWorkflow({stages, artifact: {}, signal: controller.signal,
    invoke: () => {calls++; return {artifact: {}, costMicros: 1};}, verify: () => passed,
    onStep: () => controller.abort(new Error('stopped'))}), /stopped/);
  assert.equal(calls, 1);
});

test('cost overflow stops before a second provider call', async () => {
  let calls = 0;
  await assert.rejects(runSequentialWorkflow({stages, artifact: {}, initialCostMicros: Number.MAX_SAFE_INTEGER,
    invoke: () => {calls++; return {artifact: {}, costMicros: 1};}, verify: () => passed}), /invalid_generation_receipt/);
  assert.equal(calls, 1);
});

test('stage descriptor accessors are captured before validation and invocation', async () => {
  let reads = 0;
  const result = await runSequentialWorkflow({stages: [{get id() {return reads++ ? 'changed' : 'library';}, model: 'small/library'}],
    artifact: {}, invoke: ({stage}) => {
      assert.equal(stage, 'library'); return {artifact: {}, costMicros: 1};
    }, verify: () => passed});
  assert.equal(reads, 1);
  assert.equal(result.publicPassed, true);
});

test('a changing cost accessor cannot turn a negative receipt into a valid charge', async () => {
  let reads = 0, calls = 0;
  await assert.rejects(runSequentialWorkflow({stages, artifact: {}, invoke: () => {
    calls++; return {artifact: {}, get costMicros() {return reads++ ? 1 : -1;}};
  }, verify: () => assert.fail('invalid charge must not be verified')}), /invalid_generation_receipt/);
  assert.equal(reads, 1);
  assert.equal(calls, 1);
});

test('a changing artifact accessor cannot replace a rejected null output', async () => {
  let reads = 0, calls = 0;
  const result = await runSequentialWorkflow({stages, artifact: {}, invoke: () => {
    calls++; return {get artifact() {return reads++ ? {unsafe: true} : null;}, costMicros: 1};
  }, verify: () => assert.fail('null output must not be verified')});
  assert.equal(reads, 1);
  assert.equal(calls, 1);
  assert.equal(result.artifact, null);
  assert.equal(result.publicPassed, false);
});

test('a changing verification accessor cannot advance a failed stage', async () => {
  let reads = 0, calls = 0;
  const result = await runSequentialWorkflow({stages, artifact: {}, invoke: () => {
    calls++; return {artifact: {}, costMicros: 1};
  }, verify: () => ({get runtimePassed() {return reads++ > 0;}, compilerPassed: true})});
  assert.equal(reads, 1);
  assert.equal(calls, 1);
  assert.equal(result.completedStages, 0);
  assert.equal(result.publicPassed, false);
});
