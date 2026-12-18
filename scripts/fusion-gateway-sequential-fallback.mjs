import assert from 'node:assert/strict';
import { runGatewaySequentialRepair } from './fusion-gateway-sequential-repair.mjs';
import { isGatewayEditRejection, preflightGatewayScopedRepair, runGatewayScopedRepair } from './fusion-gateway-scoped-repair.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fallbackKeys = new Set(['model', 'instruction', 'maxCompletionTokens', 'reasoningEffort', 'verify']);
const sourceOptions = ['task', 'originals', 'expectedDigests', 'contextFiles', 'stages', 'goImportInspections'];
const editOptions = ['editFormat', 'relocateUniqueSearch', 'preserveLineBoundaries', 'completeLineIndentation',
  'recoverSearchLabels', 'completePartialLineIndentation', 'goImportInspections'];

function rejection(sequence) {
  const worker = sequence.workerResults.at(-1)?.result;
  if (!worker || worker.passed) return null;
  const verification = worker.verifications.at(-1);
  if (verification?.valid === true && verification.passed === false) return 'verification';
  if (worker.admissions.length > 0 && worker.admissions.every(row =>
    row.status === 'rejected' && isGatewayEditRejection(row.reason))) return 'edit-admission';
  return null;
}

/** One fresh whole-task fallback after a conclusive sequential rejection. */
export async function runGatewaySequentialFallback(options) {
  assert.ok(object(options) && Object.keys(options).every(key => ['sequence', 'fallback'].includes(key)),
    'invalid_gateway_sequence_fallback');
  const { sequence, fallback } = options;
  assert.ok(object(sequence) && object(fallback)
    && Object.keys(fallback).every(key => fallbackKeys.has(key)), 'invalid_gateway_sequence_fallback');
  const captured = {...sequence, ...structuredClone(Object.fromEntries(sourceOptions.map(key => [key, sequence[key]])))};
  const choice = {...fallback};
  const { ledger, signal, transport, pricing, trialId, verify, deadlineMs = 900000 } = captured;
  assert.ok(Number.isSafeInteger(deadlineMs) && deadlineMs >= 1 && deadlineMs <= 1800000
    && (signal === undefined || signal instanceof AbortSignal), 'invalid_gateway_sequence_fallback');
  const expectedTests = Array.isArray(captured.stages) ? captured.stages.at(-1)?.expectedTests : undefined;
  assert.ok(Number.isSafeInteger(expectedTests) && expectedTests > 0 && typeof verify === 'function'
    && (choice.verify === undefined || typeof choice.verify === 'function'), 'invalid_gateway_sequence_fallback');
  const controller = new AbortController();
  const stopped = AbortSignal.any([controller.signal, AbortSignal.timeout(deadlineMs), ...(signal ? [signal] : [])]);
  const fallbackOptions = {
    transport, pricing, ledger, trialId: `${trialId}-fallback`, signal: stopped, deadlineMs,
    task: captured.task, originals: captured.originals, expectedDigests: captured.expectedDigests,
    contextFiles: captured.contextFiles,
    ...Object.fromEntries(editOptions.filter(key => captured[key] !== undefined).map(key => [key, captured[key]])),
    instruction: choice.instruction, fallbackModel: choice.model,
    workers: captured.originals?.map((file, index) => ({id: `fallback-${index}`, path: file.path, model: choice.model,
      ...(choice.reasoningEffort === undefined ? {} : {reasoningEffort: choice.reasoningEffort})})),
    initialStrategy: 'joint', initialOnly: true, requireCompilerVerification: true, expectedTests,
    maxCompletionTokens: choice.maxCompletionTokens === undefined
      ? captured.maxCompletionTokens === undefined ? 8192 : captured.maxCompletionTokens : choice.maxCompletionTokens,
    reasoningEffort: choice.reasoningEffort === undefined
      ? captured.reasoningEffort === undefined ? 'medium' : captured.reasoningEffort : choice.reasoningEffort,
    verify: choice.verify ?? ((files, context) => verify(files,
      {...context, stage: 'fallback', index: captured.stages.length, final: true})),
  };
  try {
    stopped.throwIfAborted();
    await preflightGatewayScopedRepair(fallbackOptions);
    const result = await runGatewaySequentialRepair({...captured, signal: stopped});
    stopped.throwIfAborted();
    assert.ok(!ledger.blocked && ledger.attempts.every(attempt => attempt.costMicros !== null),
      'gateway_sequence_fallback_accounting_blocked');
    if (result.publicPassed) return {publicPassed: true, artifact: result.artifact, costMicros: result.costMicros,
      selected: 'sequence', sequence: result, fallback: null, fallbackReason: null};
    const reason = rejection(result);
    if (!reason) return {publicPassed: false, artifact: null, costMicros: result.costMicros,
      selected: null, sequence: result, fallback: null, fallbackReason: null};
    const fresh = await runGatewayScopedRepair(fallbackOptions);
    stopped.throwIfAborted();
    assert.ok(!ledger.blocked && ledger.attempts.every(attempt => attempt.costMicros !== null),
      'gateway_sequence_fallback_accounting_blocked');
    const costMicros = result.costMicros + fresh.costMicros;
    assert.ok(Number.isSafeInteger(costMicros), 'gateway_sequence_fallback_cost_overflow');
    return {publicPassed: fresh.passed, artifact: fresh.files, costMicros,
      selected: fresh.passed ? 'fallback' : null, sequence: result, fallback: fresh, fallbackReason: reason};
  } catch (error) {
    controller.abort(error);
    throw error;
  }
}
