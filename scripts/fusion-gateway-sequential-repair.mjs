import { verificationOutcome } from './fusion-gateway-verification.mjs';
import assert from 'node:assert/strict';
import { preflightGatewayScopedRepair, runGatewayScopedRepair } from './fusion-gateway-scoped-repair.mjs';
import { drainGatewayWorkers } from './fusion-gateway-workers.mjs';
import { runSequentialWorkflow } from './fusion-verified-workflow.mjs';
import { composeScopedEdits } from './fusion-verified-edit-union.mjs';
import { hash } from './fusion-workloads.mjs';

const optionKeys = new Set(['transport', 'pricing', 'ledger', 'trialId', 'task', 'originals', 'expectedDigests',
  'contextFiles', 'stages', 'verify', 'onStep', 'deadlineMs', 'signal', 'maxCompletionTokens', 'reasoningEffort',
  'editFormat', 'relocateUniqueSearch', 'preserveLineBoundaries', 'completeLineIndentation',
  'recoverSearchLabels', 'completePartialLineIndentation', 'goImportInspections']);
const stageKeys = new Set(['id', 'path', 'model', 'instruction', 'expectedTests', 'reasoningEffort',
  'maxCompletionTokens', 'sourceWindows']);
const artifactHash = files => hash(JSON.stringify(files.map(({path, content}) => ({path, content}))));

export async function runGatewaySequentialRepair(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)
    || Object.keys(options).some(key => !optionKeys.has(key))) throw new Error('invalid_gateway_sequence');
  const { transport, pricing, ledger, trialId, verify, onStep = () => {}, deadlineMs = 900000, signal,
    maxCompletionTokens = 8192, reasoningEffort = 'medium', editFormat = 'anchored',
    relocateUniqueSearch = false, preserveLineBoundaries = false, completeLineIndentation = false,
    recoverSearchLabels = false, completePartialLineIndentation = false } = options;
  const { task, originals, expectedDigests, contextFiles = [], stages, goImportInspections = [] } = structuredClone({
    task: options.task, originals: options.originals, expectedDigests: options.expectedDigests,
    contextFiles: options.contextFiles, stages: options.stages, goImportInspections: options.goImportInspections });
  if (typeof trialId !== 'string' || !/^[A-Za-z0-9_.:/-]{1,128}$/.test(trialId)
    || typeof verify !== 'function' || typeof onStep !== 'function'
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000
    || signal !== undefined && !(signal instanceof AbortSignal)
    || !Array.isArray(goImportInspections) || goImportInspections.some(item => !item || !task?.editPaths?.includes(item.path))
    || !Array.isArray(stages) || stages.length < 1 || stages.length > 8
    || stages.some(stage => !stage || typeof stage !== 'object' || Array.isArray(stage)
      || Object.keys(stage).some(key => !stageKeys.has(key))
      || typeof stage.id !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(stage.id)
      || !Number.isSafeInteger(stage.expectedTests) || stage.expectedTests < 1)
    || new Set(stages.map(stage => stage.id)).size !== stages.length) throw new Error('invalid_gateway_sequence');
  await composeScopedEdits({ task, originals, expectedDigests,
    workers: stages.map(stage => ({ id: stage.id, path: stage.path, edits: null })),
    verify: () => assert.fail('sequence_preflight_must_not_verify') });
  const controller = new AbortController();
  const stopped = signal ? AbortSignal.any([signal, controller.signal, AbortSignal.timeout(deadlineMs)])
    : AbortSignal.any([controller.signal, AbortSignal.timeout(deadlineMs)]);
  const pending = new Set(), workerResults = [], receipts = new Map();
  const track = promise => {
    pending.add(promise);
    promise.then(() => pending.delete(promise), () => pending.delete(promise));
    return promise;
  };
  const scopedOptions = (stage, artifact, callSignal, check) => {
    const source = artifact.filter(file => file.path === stage.path);
    return { transport, pricing, ledger, trialId: `${trialId}-${stage.id}`,
      task: { ...task, editPaths: [stage.path] }, originals: source,
      expectedDigests: Object.fromEntries(source.map(file => [file.path, hash(file.content)])),
      contextFiles: [...artifact.filter(file => file.path !== stage.path), ...contextFiles],
      workers: [{ id: stage.id, path: stage.path, model: stage.model,
        ...(stage.reasoningEffort === undefined ? {} : {reasoningEffort: stage.reasoningEffort}),
        ...(stage.sourceWindows === undefined ? {} : {sourceWindows: stage.sourceWindows}) }],
      fallbackModel: stage.model, instruction: stage.instruction, expectedTests: stage.expectedTests,
      maxCompletionTokens: stage.maxCompletionTokens === undefined ? maxCompletionTokens : stage.maxCompletionTokens, reasoningEffort,
      deadlineMs, signal: callSignal, initialOnly: true, requireCompilerVerification: true,
      editFormat, relocateUniqueSearch, preserveLineBoundaries, completeLineIndentation,
      recoverSearchLabels, completePartialLineIndentation,
      goImportInspections: goImportInspections.filter(item => item.path === stage.path), verify: check };
  };
  const merge = (artifact, files, path) => {
    assert.ok(Array.isArray(files) && files.length === 1 && files[0]?.path === path
      && typeof files[0].content === 'string', 'invalid_sequence_worker_artifact');
    return artifact.map(file => file.path === path ? {path, content: files[0].content} : {...file});
  };
  try {
    const preflights = [];
    for (const stage of stages) {
      stopped.throwIfAborted();
      preflights.push({stage: stage.id, ...await preflightGatewayScopedRepair(scopedOptions(stage, originals, stopped, verify))});
    }
    const result = await runSequentialWorkflow({ stages: stages.map(({id, model}) => ({id, model})),
      artifact: originals, signal: stopped, deadlineMs, onStep,
      invoke: async ({stage: id, artifact, signal: callSignal, index, final}) => {
        const stage = stages[index];
        const generated = await track(runGatewayScopedRepair(scopedOptions(stage, artifact, callSignal,
          async (files, context) => {
            const full = merge(artifact, files, stage.path);
            const outcome = structuredClone(await track(Promise.resolve().then(() => verify(structuredClone(full),
              {...context, stage: id, index, final}))));
            const checked = verificationOutcome(outcome, stage.expectedTests, {requireCompilerVerification: true});
            receipts.set(id, {digest: artifactHash(full), checked});
            return checked;
          })));
        workerResults.push({stage: id, result: generated});
        return {artifact: generated.passed ? merge(artifact, generated.files, stage.path) : null,
          costMicros: generated.costMicros};
      },
      verify: ({stage, artifact}) => {
        const receipt = receipts.get(stage);
        assert.ok(receipt && receipt.digest === artifactHash(artifact), 'sequence_verification_artifact_mismatch');
        return {runtimePassed: receipt.checked.passed, compilerPassed: receipt.checked.compilerPassed};
      } });
    return {...result, preflights, workerResults};
  } catch (error) {
    controller.abort(error);
    throw error;
  } finally {
    while (pending.size) await Promise.allSettled([...pending]);
    await drainGatewayWorkers(ledger);
  }
}
