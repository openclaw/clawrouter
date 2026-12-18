import assert from 'node:assert/strict';
import { anchoredSources, applyAnchoredEdits, createAnchoredEditSchema, completeAnchoredIndentation, recoverAnchoredSearchLabels } from './fusion-anchored-edits.mjs';
import { createLineEditSchema, resolveLineEdits } from './fusion-line-edits.mjs';
import { rebaseRepairedSource } from './fusion-repair-rebase.mjs';
import { hash } from './fusion-workloads.mjs';
import { recoverGoImportBlankLines } from './fusion-go-import-anchors.mjs';
import { composeScopedEdits } from './fusion-verified-edit-union.mjs';
import { runNativeCascade } from './fusion-native-cascade.mjs';
import { hasNativeSafetyNotice } from './fusion-native-provider.mjs';
import { createGatewayWorkerInvoker, drainGatewayWorkers } from './fusion-gateway-workers.mjs';

const relativePath = value => typeof value === 'string' && value.length > 0 && value.length <= 512
  && !/^[A-Za-z]:/.test(value) && !/[\\\0\r\n]/.test(value) && value.split('/').every(part => part && part !== '.' && part !== '..');
const knownEditError = error => error?.code === 'ERR_ASSERTION'
  || ['invalid_edits', 'invalid_edit_path_or_size'].includes(error?.message);

const editRejectionReasons = new Set(['invalid_edits', 'invalid_edit_path_or_size', 'invalid_line_edit',
  'invalid_line_edit_keys', 'invalid_line_range', 'invalid_line_replacement', 'invalid_anchored_edit',
  'invalid_anchored_edit_keys', 'invalid_anchored_edit_text', 'invalid_source_anchor', 'source_anchor_mismatch',
  'source_anchor_not_unique', 'overlapping_anchored_edits', 'edit_payload_too_large']);
const responseRejectionReasons = new Map(['truncated', 'paused', 'empty', 'context_limit', 'unknown_stop',
  'invalid_schema', 'unknown_content'].map(reason => [reason, 'response_' + reason]));
const editRejectionReason = error => {
  const reason = typeof error?.message === 'string' ? error.message.split('\n', 1)[0] : '';
  return editRejectionReasons.has(reason) ? reason : 'invalid_edits';
};

export const isGatewayEditRejection = reason => editRejectionReasons.has(reason);

export class IncompleteGatewayVerificationError extends Error {
  constructor() { super('gateway_verification_incomplete'); }
}

export function verificationOutcome(value, expectedTests, { requireCompilerVerification = false } = {}) {
  const compilerPassed = value?.compilerPassed;
  if (typeof requireCompilerVerification !== 'boolean'
    || compilerPassed !== undefined && typeof compilerPassed !== 'boolean') {
    throw new IncompleteGatewayVerificationError();
  }
  if (value?.valid !== true || typeof value.passed !== 'boolean'
    || ['skipped', 'cancelled', 'todo'].some(key => value[key] !== undefined && value[key] !== 0)) {
    throw new IncompleteGatewayVerificationError();
  }
  // The verifier must explicitly attest a conclusive compiler rejection. No
  // complete suite passed, so this can reject an artifact but never accept one.
  if (value.kind === 'compile-failed') {
    if (value.passed !== false || value.assertions !== 0 || compilerPassed === true) throw new IncompleteGatewayVerificationError();
    return { kind: 'compile-failed', valid: true, assertions: 0, passed: false,
      ...(requireCompilerVerification || compilerPassed !== undefined ? { compilerPassed: false } : {}) };
  }
  if (value.kind === 'runtime-failed') {
    if (value.passed !== false || value.assertions !== 0 || compilerPassed !== true) throw new IncompleteGatewayVerificationError();
    return { kind: 'runtime-failed', valid: true, assertions: 0, passed: false, compilerPassed: true };
  }
  if (value.assertions !== expectedTests) {
    throw new IncompleteGatewayVerificationError();
  }
  if (requireCompilerVerification && compilerPassed === undefined || value.passed && compilerPassed === false) {
    throw new IncompleteGatewayVerificationError();
  }
  return { valid: true, assertions: expectedTests, passed: value.passed,
    ...(compilerPassed !== undefined ? { compilerPassed } : {}) };
}

export async function preflightGatewayScopedRepair(options) {
  return runScopedRepair(options, true);
}

export async function runGatewayScopedRepair(options) {
  return runScopedRepair(options, false);
}

async function runScopedRepair({ transport, pricing, ledger, trialId, task, originals,
  expectedDigests, instruction, workers, fallbackModel, verify, contextFiles = [], expectedTests,
  maxCompletionTokens = 8192, reasoningEffort = 'medium', deadlineMs = 300000,
  relocateUniqueSearch = false, goImportInspections = [], editFormat = 'anchored', preserveLineBoundaries = false, completeLineIndentation = false,
  recoverSearchLabels = false, completePartialLineIndentation = false,
  repairWorkerOnCompileFailure = false, repairWorkerOnTestFailure = false,
  verifyCompletedWorkersOnTruncation = false,
  requireCompilerVerification = false, initialOnly = false, initialStrategy = 'scoped',
  repairWorkerOnAdmissionFailure = false, repairFallbackOnFailure = false, workerRepairModel, workerRepairReasoningEffort, maxWorkerRepairs = 1, maxWorkerRepairRounds = 1, workerRepairSource: requestedRepairSource, workerRepairOriginalContext = false, resumeInitialCandidate, signal }, preflightOnly) {
  const workerRepairSource = requestedRepairSource === undefined ? 'original' : requestedRepairSource;
  if (typeof verify !== 'function' || !Number.isSafeInteger(expectedTests) || expectedTests < 1
    || typeof instruction !== 'string' || !instruction.trim() || Buffer.byteLength(instruction) > 32768
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 1800000
    || signal !== undefined && !(signal instanceof AbortSignal)
    || typeof relocateUniqueSearch !== 'boolean' || pricing?.costBasis !== 'gateway_client_estimate'
    || !Array.isArray(pricing.pins) || !['anchored', 'line-range', 'full-file'].includes(editFormat)
    || editFormat === 'full-file' && (relocateUniqueSearch || Array.isArray(goImportInspections) && goImportInspections.length > 0)
    || typeof completeLineIndentation !== 'boolean' || completeLineIndentation && editFormat !== 'anchored'
    || typeof completePartialLineIndentation !== 'boolean' || completePartialLineIndentation && editFormat !== 'anchored'
    || typeof recoverSearchLabels !== 'boolean' || recoverSearchLabels && editFormat !== 'anchored'
    || typeof preserveLineBoundaries !== 'boolean' || preserveLineBoundaries && editFormat !== 'line-range'
    || typeof repairWorkerOnCompileFailure !== 'boolean' || typeof repairWorkerOnTestFailure !== 'boolean' || typeof repairWorkerOnAdmissionFailure !== 'boolean'
    || typeof verifyCompletedWorkersOnTruncation !== 'boolean'
    || typeof requireCompilerVerification !== 'boolean' || typeof initialOnly !== 'boolean'
    || !['scoped', 'joint'].includes(initialStrategy)
    || typeof repairFallbackOnFailure !== 'boolean'
    || !['original', 'candidate'].includes(workerRepairSource)
    || typeof workerRepairOriginalContext !== 'boolean' || workerRepairOriginalContext && workerRepairSource !== 'candidate'
    || !Number.isSafeInteger(maxWorkerRepairs) || maxWorkerRepairs < 1 || maxWorkerRepairs > 8
    || !Number.isSafeInteger(maxWorkerRepairRounds) || maxWorkerRepairRounds < 1 || maxWorkerRepairRounds > 3
    || workerRepairReasoningEffort !== undefined && workerRepairReasoningEffort !== null && !['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(workerRepairReasoningEffort)) {
    throw new Error('invalid_gateway_repair');
  }
  const snapshot = structuredClone({ task, originals, expectedDigests, workers, contextFiles, goImportInspections, resumeInitialCandidate });
  const { task: frozenTask, originals: source, expectedDigests: digests, workers: roster,
    contextFiles: context, goImportInspections: inspections, resumeInitialCandidate: resumed } = snapshot;
  if (!Array.isArray(source) || !source.length || !Array.isArray(context) || context.length > 32
    || !Array.isArray(frozenTask?.editPaths) || !frozenTask.editPaths.every(relativePath)
    || [...source, ...context].some(file => !relativePath(file?.path) || typeof file.content !== 'string')
    || new Set([...source, ...context].map(file => file.path)).size !== source.length + context.length
    || [...source, ...context].reduce((bytes, file) => bytes + Buffer.byteLength(file.content), 0) > 524288
    || !Array.isArray(roster) || !Array.isArray(inspections)) throw new Error('invalid_gateway_repair_sources');
  if (editFormat === 'full-file' && (source.some(file => !file.content.length || file.content.length > 16000)
    || roster.some(worker => worker?.sourceWindows !== undefined))) throw new Error('invalid_gateway_full_file_sources');
  const pinned = new Set(pricing.pins.map(pin => pin.model));
  if (!pinned.has(fallbackModel) || roster.some(worker => !pinned.has(worker?.model))
    || workerRepairModel !== undefined && !pinned.has(workerRepairModel)) {
    throw new Error('gateway_repair_model_unpinned');
  }
  // Reuse the composition contract to validate ownership and original digests
  // before any provider work. Null edits perform no verification.
  await composeScopedEdits({ task: frozenTask, originals: source, expectedDigests: digests,
    workers: roster.map(worker => ({ id: worker.id, path: worker.path, edits: null })),
    verify: () => assert.fail('preflight_must_not_verify') });
  const joint = initialStrategy === 'joint';
  const jointModel = roster[0].model;
  const jointEffort = roster[0].reasoningEffort === undefined ? reasoningEffort : roster[0].reasoningEffort;
  if (joint && (roster.some(worker => worker.model !== jointModel
    || (worker.reasoningEffort === undefined ? reasoningEffort : worker.reasoningEffort) !== jointEffort
    || worker.readOnlyPaths !== undefined || worker.sourceWindows !== undefined || worker.maxCompletionTokens !== undefined)
    || repairWorkerOnCompileFailure || repairWorkerOnTestFailure || repairWorkerOnAdmissionFailure
    || workerRepairModel !== undefined || workerRepairReasoningEffort !== undefined
    || workerRepairSource !== 'original' || resumed !== undefined)) {
    throw new Error('invalid_gateway_joint_config');
  }
  let resumedBatches;
  if (resumed !== undefined) {
    assert.ok(requestedRepairSource !== undefined && resumed && typeof resumed === 'object' && !Array.isArray(resumed)
      && Object.keys(resumed).sort().join(',') === 'expectedDigests,files'
      && Array.isArray(resumed.files) && resumed.files.length === source.length
      && resumed.expectedDigests && typeof resumed.expectedDigests === 'object' && !Array.isArray(resumed.expectedDigests),
    'invalid_gateway_resume_candidate');
    assert.deepEqual(Object.keys(resumed.expectedDigests).sort(), [...frozenTask.editPaths].sort(), 'resume_digest_inventory');
    assert.deepEqual(resumed.files.map(file => file?.path).sort(), [...frozenTask.editPaths].sort(), 'resume_file_inventory');
    const byPath = new Map();
    for (const file of resumed.files) {
      assert.ok(file && Object.keys(file).sort().join(',') === 'content,path' && typeof file.content === 'string', 'invalid_gateway_resume_candidate');
      assert.equal(hash(file.content), resumed.expectedDigests[file.path], 'resume_digest_mismatch');
      byPath.set(file.path, file);
    }
    resumedBatches = roster.map(worker => ({id: worker.id, path: worker.path,
      edits: rebaseRepairedSource({path: worker.path,
        original: source.find(file => file.path === worker.path).content, repaired: byPath.get(worker.path).content})}));
    const edits = resumedBatches.flatMap(batch => batch.edits);
    const materialized = edits.length ? applyAnchoredEdits(frozenTask, source, digests, edits) : source;
    assert.deepEqual(materialized.map(file => ({path: file.path, sha256: hash(file.content)})),
      source.map(file => ({path: file.path, sha256: resumed.expectedDigests[file.path]})), 'resume_candidate_mismatch');
  }
  const availablePaths = new Set([...source, ...context].map(file => file.path));
  for (const worker of roster) {
    if (worker.maxCompletionTokens !== undefined && (!Number.isSafeInteger(worker.maxCompletionTokens)
      || worker.maxCompletionTokens < 1 || !Number.isSafeInteger(maxCompletionTokens)
      || worker.maxCompletionTokens > maxCompletionTokens)) throw new Error('invalid_gateway_worker_token_limit');
    const paths = worker.readOnlyPaths;
    if (paths !== undefined && (!Array.isArray(paths) || paths.length > availablePaths.size - 1
      || new Set(paths).size !== paths.length
      || paths.some(path => !relativePath(path) || path === worker.path || !availablePaths.has(path)))) {
      throw new Error('invalid_gateway_worker_context');
    }
  }
  if (inspections.length) {
    if (inspections.some(item => !item?.path?.endsWith('.go'))) throw new Error('invalid_gateway_import_inspections');
    const sample = source.find(file => file.content.length);
    if (!sample) throw new Error('invalid_gateway_import_inspections');
    const first = [...sample.content][0];
    recoverGoImportBlankLines({ files: source, expectedDigests: digests, inspections,
      edits: [{ path: sample.path, startLine: 1, search: first, replace: first }] });
  }
  const workerEditLimits = roster.map((_, index) => Math.floor(8 / roster.length) + Number(index < 8 % roster.length));
  const buildRequest = (id, model, path, effort = reasoningEffort, readOnlyPaths, sourceWindows, maxEdits = 8, requestSources = source) => {
    const editPaths = path ? [path] : frozenTask.editPaths;
    const outputLimit = roster.find(worker => worker.path === path)?.maxCompletionTokens ?? maxCompletionTokens;
    const editTask = { ...frozenTask, editPaths };
    const editable = requestSources.filter(file => editPaths.includes(file.path));
    const schema = editFormat === 'full-file'
      ? {type: 'object', additionalProperties: false, required: ['files'], properties: {
        files: {type: 'array', minItems: editPaths.length, maxItems: editPaths.length, items: {
          type: 'object', additionalProperties: false, required: ['path', 'content'], properties: {
            path: {type: 'string', enum: editPaths}, content: {type: 'string', maxLength: 16000},
          },
        }},
      }} : editFormat === 'line-range' ? createLineEditSchema(editTask) : createAnchoredEditSchema(editTask);
    if (editFormat !== 'full-file') {
      schema.properties.edits.minItems = 0;
      schema.properties.edits.maxItems = maxEdits;
    }
    return { id, body: { model, max_completion_tokens: outputLimit, ...(effort === null ? {} : {reasoning_effort: effort}),
      response_format: { type: 'json_schema', json_schema: { name: 'scoped_repair', strict: true, schema } },
      messages: [
        { role: 'system', content: (editFormat === 'full-file'
          ? 'Return only JSON with a files array containing every editable path and its complete literal source content. Preserve unrelated behavior, whitespace and line endings. Do not include line-number labels or Markdown fences. Read-only files must not be edited. Return unchanged content when no change is needed.'
          : editFormat === 'line-range'
          ? 'Return only JSON with line-range edits for the editable files. startLine and endLine are inclusive, 1-based line numbers in the frozen original. Each replacement replaces those entire lines, including their line endings. Preserve indentation and include a trailing newline when the following original line must remain separate. All ranges use original coordinates and must not overlap. Source is displayed as lineNumber|content; that prefix is only a display label. Never include the line number or | prefix in replacement text. Read-only files must not be edited. Return an empty edits array if no change is needed.'
          : 'Return only JSON with anchored edits for the editable files. Use the frozen line numbers and exact search text. Copy search text verbatim after the N| prefix, including every leading tab and space: startLine begins at column 1. Return literal source in both search and replace; never include the displayed line number or | prefix in either string. Preserve indentation in replacement text. Read-only files must not be edited. Return an empty edits array if no change is needed.')
          + (sourceWindows === undefined ? '' : ' Only the listed source windows are shown. Line numbers refer to the complete frozen original, not the concatenated view.') },
        { role: 'user', content: JSON.stringify({ instruction, editableFiles: editFormat === 'full-file' ? editable.map(file => ({...file, sha256: hash(file.content)}))
          : anchoredSources(editTask, editable, sourceWindows === undefined ? undefined : { windows: { [path]: sourceWindows } }),
          readOnlyFiles: [...requestSources.filter(file => !editPaths.includes(file.path)), ...context]
            .filter(file => readOnlyPaths === undefined || readOnlyPaths.includes(file.path)) }) },
      ] } };
  };
  const initialRequests = joint ? [buildRequest('fusion-joint', jointModel, undefined, jointEffort)]
    : roster.map((worker, index) => buildRequest(worker.id, worker.model, worker.path, worker.reasoningEffort, worker.readOnlyPaths, worker.sourceWindows, workerEditLimits[index]));
  const fallbackRequests = initialOnly ? [] : [buildRequest('fusion-fallback', fallbackModel)];
  const repairBody = body => {
    const repaired = { ...structuredClone(body), ...(workerRepairModel === undefined ? {} : { model: workerRepairModel }) };
    if (workerRepairReasoningEffort === null) delete repaired.reasoning_effort;
    else if (workerRepairReasoningEffort !== undefined) repaired.reasoning_effort = workerRepairReasoningEffort;
    return repaired;
  };
  const repairRequests = workerRepairModel === undefined && workerRepairReasoningEffort === undefined ? []
    : initialRequests.map(request => ({ ...request, body: repairBody(request.body) }));
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId, quote: pricing.quote, estimate: pricing.estimate });
  // Check the fallback too: a malformed fallback must not waste draft calls.
  const plans = [];
  for (const [phase, requests] of [['initial', initialRequests], ['fallback', fallbackRequests], ['repair', repairRequests]]) {
    let reservationMicros = 0;
    for (const request of requests) {
      const prepared = transport.prepare(request.body);
      const amount = pricing.quote(prepared);
      if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('gateway_repair_quote_invalid');
      if (preflightOnly) {
        reservationMicros += amount;
        if (!Number.isSafeInteger(reservationMicros)) throw new Error('gateway_group_preflight_failed');
        plans.push({ phase, id: request.id, model: prepared.model,
          requestSha256: prepared.requestSha256, reservationMicros: amount });
      }
    }
  }
  if (preflightOnly) {
    signal?.throwIfAborted();
    if (plans.some(plan => !/^[A-Za-z0-9_.:/-]{1,128}$/.test(plan.id))) throw new Error('gateway_group_preflight_failed');
    return { costBasis: 'gateway_client_estimate', requests: plans };
  }
  const attempts = [], admissions = [], verifications = [];
  let workerRepairHints = [], latestCandidateSources, latestVerifiedCandidate, repairRound = 0, fallbackRepairFeedback;
  const admit = (row, scope, phase, maxEdits = 8, candidateSources) => {
    const receipt = row.receipt;
    if (receipt.disposition === 'refused' || hasNativeSafetyNotice(receipt.content)) throw new Error('provider_refused');
    const record = { id: row.id, phase, path: scope, status: 'rejected', recoveredEdits: 0 };
    admissions.push(record);
    const reject = reason => { record.reason = reason; return null; };
    if (receipt.disposition !== 'complete') return reject(responseRejectionReasons.get(receipt.disposition) ?? 'response_incomplete');
    let body;
    try { body = JSON.parse(receipt.content); } catch { return reject('invalid_json'); }
    if (editFormat === 'full-file') {
      const paths = scope ? [scope] : frozenTask.editPaths;
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).join(',') !== 'files'
        || !Array.isArray(body.files) || body.files.length !== paths.length
        || body.files.some(file => !file || typeof file !== 'object' || Array.isArray(file)
          || Object.keys(file).sort().join(',') !== 'content,path' || !paths.includes(file.path)
          || typeof file.content !== 'string' || file.content.length > 16000)
        || new Set(body.files.map(file => file.path)).size !== paths.length) return reject('invalid_edit_payload');
      try {
        const edits = body.files.flatMap(file => rebaseRepairedSource({path: file.path,
          original: source.find(input => input.path === file.path).content, repaired: file.content}));
        if (edits.length > maxEdits) return reject('too_many_edits');
        if (edits.length) applyAnchoredEdits({...frozenTask, editPaths: paths}, source.filter(file => paths.includes(file.path)),
          Object.fromEntries(paths.map(path => [path, digests[path]])), edits);
        if (candidateSources) {
          record.repairSource = 'candidate';
          record.sourceSha256 = hash(candidateSources.find(file => file.path === scope).content);
        }
        record.status = 'admitted';
        return edits;
      } catch (error) { if (!knownEditError(error)) throw error; return reject(editRejectionReason(error)); }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).join(',') !== 'edits'
      || !Array.isArray(body.edits)) return reject('invalid_edit_payload');
    if (body.edits.length > maxEdits) return reject('too_many_edits');
    const editTask = scope ? { ...frozenTask, editPaths: [scope] } : frozenTask;
    const inputs = candidateSources ?? source;
    const files = scope ? inputs.filter(file => file.path === scope) : inputs;
    const expected = Object.fromEntries(files.map(file => [file.path, candidateSources ? hash(file.content) : digests[file.path]]));
    let edits = body.edits;
    if (edits.length && recoverSearchLabels) {
      try {
        const recovered = recoverAnchoredSearchLabels({ task: editTask, originals: files, expectedDigests: expected, edits, relocateUniqueSearch });
        edits = recovered.edits; record.recoveredSearchLabels = recovered.recoveredSearchLabels.length;
      } catch (error) { if (!knownEditError(error)) throw error; return reject(editRejectionReason(error)); }
    }
    if (editFormat === 'line-range') {
      try {
        const resolved = resolveLineEdits({ task: editTask, originals: files, expectedDigests: expected, edits, preserveLineBoundaries });
        edits = resolved.edits;
        record.completedLineEndings = resolved.completedLineEndings.length;
      }
      catch (error) { if (!knownEditError(error)) throw error; return reject(editRejectionReason(error)); }
    }
    if (edits.length && (completeLineIndentation || completePartialLineIndentation)) {
      try {
        const resolved = completeAnchoredIndentation({ task: editTask, originals: files, expectedDigests: expected, edits,
          relocateUniqueSearch, allowPartialIndentation: completePartialLineIndentation });
        edits = resolved.edits; record.completedLineIndentations = resolved.completedLineIndentations.length;
      } catch (error) { if (!knownEditError(error)) throw error; return reject(editRejectionReason(error)); }
    }
    if (edits.length) {
      try { applyAnchoredEdits(editTask, files, expected, edits, { relocateUniqueSearch }); }
      catch (error) {
        if (!knownEditError(error)) throw error;
        const code = error.message.split('\n')[0];
        if (candidateSources || !['source_anchor_mismatch', 'source_anchor_not_unique'].includes(code) || !inspections.length) return reject(editRejectionReason(error));
        try {
          const recovered = recoverGoImportBlankLines({ files, expectedDigests: expected, edits,
            inspections: inspections.filter(item => files.some(file => file.path === item.path)) });
          applyAnchoredEdits(editTask, files, expected, recovered.edits, { relocateUniqueSearch });
          edits = recovered.edits; record.recoveredEdits = recovered.changedIndexes.length;
        } catch (recoveryError) { if (!knownEditError(recoveryError)) throw recoveryError; return reject('import_recovery_failed'); }
      }
    }
    if (candidateSources) {
      try {
        const repaired = edits.length ? applyAnchoredEdits(editTask, files, expected, edits, {relocateUniqueSearch}) : files;
        edits = rebaseRepairedSource({path: scope, original: source.find(file => file.path === scope).content, repaired: repaired[0].content});
        record.repairSource = 'candidate'; record.sourceSha256 = expected[scope];
      } catch (error) { if (!knownEditError(error)) throw error; return reject(editRejectionReason(error)); }
    }
    record.status = 'admitted';
    return edits;
  };
  const check = async (files, phase, callSignal, omittedWorkerIds = []) => {
    let result;
    try { result = await verify(structuredClone(files), { phase, signal: callSignal }); }
    catch { throw new Error('gateway_verification_failed'); }
    const tests = verificationOutcome(result, expectedTests, { requireCompilerVerification });
    const hint = phase === 'fallback' && repairFallbackOnFailure ? result.fallbackRepair : undefined;
    if (hint !== undefined) {
      const feedback = hint?.feedback;
      if (tests.passed || !hint || typeof hint !== 'object' || Array.isArray(hint)
        || Object.keys(hint).join(',') !== 'feedback' || typeof feedback !== 'string'
        || !feedback.trim() || Buffer.byteLength(feedback) > 12000) {
        throw new Error('invalid_gateway_fallback_repair');
      }
      fallbackRepairFeedback = feedback;
    }
    const canRepair = phase === 'initial' || phase.startsWith('worker-repair') && repairRound < maxWorkerRepairRounds;
    if (canRepair) latestCandidateSources = structuredClone(files);
    if (canRepair && (repairWorkerOnCompileFailure || repairWorkerOnTestFailure)
      && (result.workerRepair !== undefined || result.workerRepairs !== undefined)) {
      let hints;
      try { hints = structuredClone(result.workerRepair !== undefined ? [result.workerRepair] : result.workerRepairs); }
      catch { throw new Error('invalid_gateway_worker_repair'); }
      const allowed = tests.kind === 'compile-failed' ? repairWorkerOnCompileFailure
        : repairWorkerOnTestFailure && tests.passed === false;
      if (!allowed || result.workerRepair !== undefined && result.workerRepairs !== undefined
        || !Array.isArray(hints) || !hints.length || hints.length > maxWorkerRepairs
        || hints.some(hint => !hint || typeof hint !== 'object' || Array.isArray(hint)
          || !['feedback,path', 'feedback,path,sourceWindows'].includes(Object.keys(hint).sort().join(','))
          || !roster.some(worker => worker.path === hint.path)
          || typeof hint.feedback !== 'string' || !hint.feedback.trim())
        || new Set(hints.map(hint => hint.path)).size !== hints.length
        || hints.reduce((bytes, hint) => bytes + Buffer.byteLength(hint.feedback), 0) > 12000) {
        throw new Error('invalid_gateway_worker_repair');
      }
      for (const hint of hints) {
        if (hint.sourceWindows === undefined) continue;
        if (editFormat === 'full-file' || workerRepairSource !== 'candidate' || !Array.isArray(hint.sourceWindows)
          || hint.sourceWindows.length > 32) throw new Error('invalid_gateway_worker_repair');
        try {
          anchoredSources({...frozenTask, editPaths: [hint.path]}, files.filter(file => file.path === hint.path),
            {windows: {[hint.path]: hint.sourceWindows}});
        } catch { throw new Error('invalid_gateway_worker_repair'); }
      }
      workerRepairHints = hints.map(hint => ({path: hint.path, feedback: hint.feedback, kind: tests.kind ?? 'test-failed',
        ...(hint.sourceWindows === undefined ? {} : {sourceWindows: hint.sourceWindows})}));
    }
    verifications.push({ phase, ...tests,
      ...(omittedWorkerIds.length ? {omittedWorkerIds} : {}),
      ...(canRepair && workerRepairHints.length === 1 ? { repairPath: workerRepairHints[0].path } : {}),
      ...(canRepair && workerRepairHints.length > 1 ? { repairPaths: workerRepairHints.map(hint => hint.path) } : {}) });
    if (initialOnly) latestVerifiedCandidate = {files: structuredClone(files), verification: structuredClone(verifications.at(-1))};
    return tests;
  };
  try {
    const result = await runNativeCascade({ draftModel: joint ? jointModel : 'scoped-workers', fallbackModel, expectedTests,
      requireCompilerVerification,
      deadlineMs, signal, fallbackMode: 'fresh', draftAttempts: 1, fallbackAttempts: 1,
      ...(initialOnly ? {maxAttempts: 1} : {}),
      invokeAndVerify: async ({ phase, signal: callSignal }) => {
        const group = phase === 'initial' && resumedBatches
          ? {attempts: [], receipts: [], costMicros: 0}
          : await invoke(phase === 'initial' ? initialRequests : fallbackRequests, { signal: callSignal });
        attempts.push(...group.attempts.map(attempt => ({ phase, ...attempt })));
        if (phase === 'initial' && !joint) {
          let costMicros = group.costMicros;
          const latestReceipts = [...group.receipts];
          const batches = resumedBatches ?? group.receipts.map((row, i) => ({ id: row.id, path: roster[i].path,
            edits: admit(row, roster[i].path, phase, workerEditLimits[i]) }));
          if (resumedBatches) admissions.push(...resumedBatches.map(batch => ({id: batch.id, phase: 'resumed-initial',
            path: batch.path, status: 'admitted', recoveredEdits: 0})));
          let combinedCandidate = null;
          const combine = async checkPhase => {
            combinedCandidate = null;
            try {
              const incomplete = batches.flatMap((batch, index) => batch.edits === null ? [index] : []);
              const verifyCompleted = verifyCompletedWorkersOnTruncation && incomplete.length > 0
                && incomplete.every(index => latestReceipts[index].receipt.disposition === 'truncated')
                && batches.some(batch => batch.edits?.some(edit => edit.search !== edit.replace));
              const omittedWorkerIds = verifyCompleted ? incomplete.map(index => batches[index].id) : [];
              return await composeScopedEdits({ task: frozenTask, originals: source, expectedDigests: digests,
                relocateUniqueSearch, workers: verifyCompleted
                  ? batches.map(batch => batch.edits === null ? {...batch, edits: []} : batch) : batches,
                verify: async files => {
                  const tests = await check(files, checkPhase, callSignal, omittedWorkerIds);
                  combinedCandidate = {files: structuredClone(files), tests};
                  return tests.passed;
                } });
            } catch (error) {
              // Shared payload overflow rejects the batch, not its paid accounting.
              if (error?.code !== 'ERR_ASSERTION' || error.message.split('\n')[0] !== 'edit_payload_too_large') throw error;
              return { files: null };
            }
          };
          const rejected = batches.flatMap((batch, index) => batch.edits === null ? [index] : []);
          if (repairWorkerOnAdmissionFailure && rejected.length > 0 && rejected.length <= maxWorkerRepairs
            && rejected.every(index => group.receipts[index].receipt.disposition === 'complete')) {
            workerRepairHints = rejected.map(index => ({ path: roster[index].path, kind: 'admission',
              feedback: editFormat === 'full-file'
                ? `File admission rejected the response: ${admissions[index].reason}. Return exactly your assigned path and its complete source content.`
                : `Edit admission rejected the batch: ${admissions[index].reason}. Use exact original text and line coordinates. For ambiguous anchors, include enough surrounding original lines to identify the intended occurrence.` }));
          }
          let combined = await combine(phase);
          for (repairRound = 1; repairRound <= maxWorkerRepairRounds && !combined.files && workerRepairHints.length; repairRound++) {
            const repairPhase = repairRound === 1 ? 'worker-repair' : `worker-repair-${repairRound}`;
            const hints = workerRepairHints;
            workerRepairHints = [];
            const repairs = hints.map(hint => {
              const index = roster.findIndex(worker => worker.path === hint.path);
              const candidateSources = workerRepairSource === 'candidate' && hint.kind !== 'admission' ? latestCandidateSources : undefined;
              const body = repairBody(candidateSources
                ? buildRequest(roster[index].id, roster[index].model, roster[index].path, roster[index].reasoningEffort, roster[index].readOnlyPaths, hint.sourceWindows, workerEditLimits[index], candidateSources).body
                : initialRequests[index].body);
              const feedbackKind = hint.kind === 'admission' ? 'edit admission'
                : hint.kind === 'compile-failed' ? 'compiler' : hint.kind === 'runtime-failed' ? 'runtime' : 'test';
              if (candidateSources) {
                body.messages[0].content = body.messages[0].content.replaceAll('original', 'candidate');
                if (workerRepairOriginalContext) {
                  const original = source.find(file => file.path === hint.path);
                  const windows = roster[index].sourceWindows;
                  const originalFiles = anchoredSources({editPaths: [hint.path]}, [original],
                    windows === undefined ? undefined : {windows: {[hint.path]: windows}});
                  if (Buffer.byteLength(JSON.stringify(originalFiles)) > 32768) throw new Error('gateway_worker_original_context_too_large');
                  body.messages.push({role: 'user', content: JSON.stringify({
                    instruction: 'Read-only frozen original source for preserving existing behavior. These line numbers refer to the original, independently of the candidate. Apply edits only to editableFiles in the current candidate.',
                    readOnlyOriginalFiles: originalFiles,
                  })});
                }
                body.messages.push({role: 'user', content: (editFormat === 'full-file'
                  ? `Correct this rejected candidate using public ${feedbackKind} feedback. Return complete source content only for your assigned file.\n`
                  : `Correct this rejected candidate using public ${feedbackKind} feedback. Return edits only for your assigned file. All coordinates refer to the candidate source shown above.\n`) + hint.feedback});
              } else if (!latestReceipts[index]) {
                // A retained candidate has source and verifier feedback, but no worker response to replay.
                body.messages.push({role: 'user', content:
                  `Repair your assigned file from the frozen original. Public ${feedbackKind} feedback from the last verified candidate:\n` + hint.feedback});
              } else body.messages.push({ role: 'assistant', content: latestReceipts[index].receipt.content },
                { role: 'user', content: (editFormat === 'full-file'
                  ? `Correct your previous file response using this public ${feedbackKind} feedback. Return complete source content only for your assigned file.\n`
                  : `Correct your previous edit batch using this public ${feedbackKind} feedback. Return a complete replacement edit batch for your assigned file. All edit coordinates still refer to the frozen original; the diagnostic refers to the rejected candidate.\n`) + hint.feedback });
              const id = repairRound === 1
                ? hints.length === 1 ? 'fusion-worker-repair' : `fusion-worker-repair-${index}`
                : `fusion-worker-repair-round-${repairRound}-${index}`;
              return {index, candidateSources, id, body};
            });
            const repaired = await invoke(repairs.map(({id, body}) => ({id, body})), { signal: callSignal });
            attempts.push(...repaired.attempts.map(attempt => ({ phase: repairPhase, ...attempt })));
            costMicros += repaired.costMicros;
            for (const [i, repair] of repairs.entries()) {
              latestReceipts[repair.index] = repaired.receipts[i];
              batches[repair.index].edits = admit(repaired.receipts[i], roster[repair.index].path, repairPhase, workerEditLimits[repair.index], repair.candidateSources);
            }
            combined = await combine(repairPhase);
          }
          const evaluated = combinedCandidate?.tests.kind !== 'compile-failed' ? combinedCandidate : null;
          return { artifact: evaluated ? { files: evaluated.files } : null,
            tests: evaluated?.tests ?? null, costMicros };
        }
        let edits = admit(group.receipts[0], null, phase);
        if (edits === null) return { artifact: null, tests: null, costMicros: group.costMicros };
        let files = edits.length ? applyAnchoredEdits(frozenTask, source, digests, edits, { relocateUniqueSearch }) : source;
        let tests = await check(files, phase, callSignal), costMicros = group.costMicros;
        if (repairFallbackOnFailure && !tests.passed && fallbackRepairFeedback !== undefined) {
          const request = structuredClone(fallbackRequests[0]);
          request.id = 'fusion-fallback-repair';
          request.body.messages.push({ role: 'assistant', content: group.receipts[0].receipt.content },
            { role: 'user', content: (editFormat === 'full-file'
              ? 'Correct your previous file response using this public verification feedback. Return complete source content for every editable file.\n'
              : 'Correct your previous edit batch using this public verification feedback. Return a complete replacement edit batch for the editable files. All coordinates still refer to the frozen original; the diagnostic refers to the rejected candidate.\n') + fallbackRepairFeedback });
          const repaired = await invoke([request], { signal: callSignal });
          attempts.push(...repaired.attempts.map(attempt => ({ phase: 'fallback-repair', ...attempt })));
          costMicros += repaired.costMicros;
          edits = admit(repaired.receipts[0], null, 'fallback-repair');
          if (edits === null) return { artifact: null, tests: null, costMicros };
          files = edits.length ? applyAnchoredEdits(frozenTask, source, digests, edits, { relocateUniqueSearch }) : source;
          tests = await check(files, 'fallback-repair', callSignal);
        }
        return tests.kind === 'compile-failed' ? { artifact: null, tests: null, costMicros }
          : { artifact: { files }, tests, costMicros };
      } });
    return { passed: result.passed, files: result.passed ? result.artifact.files : null,
      costMicros: result.costMicros, costBasis: 'gateway_client_estimate', steps: result.steps,
      ...(initialOnly && !result.passed && latestVerifiedCandidate?.verification.passed === false
        ? {failedCandidate: structuredClone(latestVerifiedCandidate)} : {}),
      attempts, admissions, verifications, pricingPins: structuredClone(pricing.pins),
      ...(resumedBatches ? {resumedInitialCandidate: {expectedDigests: structuredClone(resumed.expectedDigests)}} : {}) };
  } finally { await drainGatewayWorkers(ledger); }
}
