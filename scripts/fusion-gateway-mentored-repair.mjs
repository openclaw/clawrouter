import assert from 'node:assert/strict';
import {isAbsolute} from 'node:path';
import {anchoredSourceLines, anchoredSources, applyAnchoredEdits, completeAnchoredIndentation, createAnchoredEditSchema} from './fusion-anchored-edits.mjs';
import {createLineEditSchema, resolveLineEdits} from './fusion-line-edits.mjs';
import {boundedCandidateReviewContext, MAX_REVIEW_CONTEXT_BYTES} from './fusion-candidate-context.mjs';
import {verificationOutcome} from './fusion-gateway-scoped-repair.mjs';
import {createGatewayWorkerInvoker, drainGatewayWorkers} from './fusion-gateway-workers.mjs';
import {hasNativeSafetyNotice} from './fusion-native-provider.mjs';
import {runMentoredWorkflow} from './fusion-verified-workflow.mjs';
import {hash, validateEdits} from './fusion-workloads.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const findingsSchema = paths => ({type: 'object', additionalProperties: false, required: ['findings'], properties: {
  findings: {type: 'array', maxItems: 4, items: {type: 'object', additionalProperties: false,
    required: ['path', 'startLine', 'quote', 'reason'], properties: {
      path: {type: 'string', enum: paths}, startLine: {type: 'integer', minimum: 1},
      quote: {type: 'string', maxLength: 8192},
      reason: {type: 'string', minLength: 1, maxLength: 4096},
    }}},
}});

const fullFileSchema = paths => ({type: 'object', additionalProperties: false, required: ['files'], properties: {
  files: {type: 'array', minItems: paths.length, maxItems: paths.length, items: {
    type: 'object', additionalProperties: false, required: ['path', 'content'], properties: {
      path: {type: 'string', enum: paths}, content: {type: 'string', maxLength: 65536},
    },
  }},
}});

function uniqueVisibleQuoteStart(content, quote, window) {
  if (!quote) return null;
  const offset = content.indexOf(quote), end = offset + quote.length;
  if (offset < 0 || content.indexOf(quote, offset + 1) >= 0
    || offset > 0 && content[offset - 1] !== '\n'
    || end < content.length && content[end] !== '\n') return null;
  const startLine = content.slice(0, offset).split('\n').length;
  const endLine = startLine + quote.split('\n').length - 1;
  return startLine >= window.startLine && endLine <= window.endLine ? startLine : null;
}

function groundedFindings(value, files, context, normalizeIndentation, relocateQuotes = false) {
  const reject = (code, findingIndex) => ({findings: null, error: {code, ...(findingIndex === undefined ? {} : {findingIndex})}});
  if (!object(value) || Object.keys(value).join(',') !== 'findings' || !Array.isArray(value.findings)
    || value.findings.length > 4) return reject('invalid_review_shape');
  const seen = new Set(), grounded = [];
  for (const [index, finding] of value.findings.entries()) {
    if (!object(finding) || Object.keys(finding).sort().join(',') !== 'path,quote,reason,startLine'
      || !Number.isSafeInteger(finding.startLine) || finding.startLine < 1
      || typeof finding.quote !== 'string' || Buffer.byteLength(finding.quote) > 8192
      || typeof finding.reason !== 'string' || !finding.reason.trim() || Buffer.byteLength(finding.reason) > 4096) return reject('invalid_finding_shape', index);
    let startLine = finding.startLine, endLine = startLine + finding.quote.split('\n').length - 1;
    if (!Number.isSafeInteger(endLine)) return reject('invalid_line_range', index);
    const file = files.find(file => file.path === finding.path);
    const window = context.files.find(file => file.path === finding.path)?.after;
    if (!file || !window) return reject('path_not_reviewed', index);
    if (!finding.quote.trim() && file.content !== '') return reject('empty_quote', index);
    const lines = file.content.split('\n');
    const visible = startLine >= window.startLine && endLine <= window.endLine && endLine <= lines.length;
    const sourceLines = visible ? lines.slice(startLine - 1, endLine) : [];
    let quote = visible ? sourceLines.join('\n') : null;
    if (quote !== finding.quote) {
      const quotedLines = finding.quote.split('\n');
      const normalized = visible && normalizeIndentation && Buffer.byteLength(quote) <= 8192
        && sourceLines.every((line, index) => line.replace(/^[ \t]*/, '') === quotedLines[index].replace(/^[ \t]*/, ''));
      if (!normalized) {
        const relocated = relocateQuotes ? uniqueVisibleQuoteStart(file.content, finding.quote, window) : null;
        if (relocated === null) return reject(visible ? 'quote_mismatch' : 'range_not_visible', index);
        startLine = relocated;
        endLine = startLine + quotedLines.length - 1;
        quote = finding.quote;
      }
    }
    const key = JSON.stringify([finding.path, startLine, endLine]);
    if (seen.has(key)) return reject('duplicate_range', index);
    seen.add(key);
    grounded.push({...structuredClone(finding), startLine, quote, endLine});
  }
  return {findings: grounded};
}

/** Metered candidate review; conclusive initial failures require explicit opt-in. No provider error authorizes a retry. */
export async function runGatewayMentoredRepair({transport, pricing, ledger, trialId, task, originals, files, contextFiles = [],
  initialCostMicros = 0, instruction, models, expectedTests, verify, maxContextBytes = 32768, contextMode = 'changed-regions',
  maxCompletionTokens = 8192, maxMentorCompletionTokens = null,
  mentorReasoningEffort = 'low', workerReasoningEffort = 'medium',
  maxRepairAttempts = 1, retainVerifiedOnCreditError = false, relocateUniqueSearch = false, completeLineIndentation = false, reviewFailedCandidate = false,
  editFormat = 'anchored', preserveLineBoundaries = false, normalizeFindingIndentation = false, relocateUniqueFindingQuotes = false, revisionContextLines = null,
  maxRevisionContextBytes = null,
  deadlineMs = 300000, signal}) {
  const source = structuredClone(originals), candidate = structuredClone(files), scope = structuredClone(task);
  const context = structuredClone(contextFiles);
  if (typeof instruction !== 'string' || !instruction.trim() || Buffer.byteLength(instruction) > 32768
    || !object(models) || typeof verify !== 'function' || !Number.isSafeInteger(expectedTests) || expectedTests < 1
    || !Number.isSafeInteger(maxCompletionTokens) || maxCompletionTokens < 1 || maxCompletionTokens > 32768
    || maxMentorCompletionTokens !== null && (!Number.isSafeInteger(maxMentorCompletionTokens)
      || maxMentorCompletionTokens < 1 || maxMentorCompletionTokens > 32768)
    || ![mentorReasoningEffort, workerReasoningEffort].every(value => value === null || ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(value))
    || typeof retainVerifiedOnCreditError !== 'boolean'
    || typeof normalizeFindingIndentation !== 'boolean' || typeof relocateUniqueFindingQuotes !== 'boolean'
    || maxRevisionContextBytes !== null && (!Number.isSafeInteger(maxRevisionContextBytes)
      || maxRevisionContextBytes < 512 || maxRevisionContextBytes > MAX_REVIEW_CONTEXT_BYTES)
    || revisionContextLines !== null && (!Number.isSafeInteger(revisionContextLines) || revisionContextLines < 0
      || revisionContextLines > 20 || relocateUniqueSearch)
    || !['anchored', 'line-range', 'full-file'].includes(editFormat) || typeof preserveLineBoundaries !== 'boolean'
    || preserveLineBoundaries && editFormat !== 'line-range' || completeLineIndentation && editFormat !== 'anchored'
    || editFormat === 'full-file' && (relocateUniqueSearch || revisionContextLines !== null)
    || typeof relocateUniqueSearch !== 'boolean' || typeof completeLineIndentation !== 'boolean' || typeof reviewFailedCandidate !== 'boolean'
    || pricing?.costBasis !== 'gateway_client_estimate' || !Array.isArray(pricing.pins)) {
    throw new Error('invalid_gateway_mentor');
  }
  // Reuse the artifact contract before reserving or sending any request.
  if (!Array.isArray(scope?.editPaths) || !scope.editPaths.length || scope.editPaths.length > 8
    || new Set(scope.editPaths).size !== scope.editPaths.length
    || scope.editPaths.some(path => typeof path !== 'string' || !path || isAbsolute(path)
      || /^[A-Za-z]:|[\\\0\r\n]/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..'))
    || ![source, candidate].every(files => Array.isArray(files) && files.length === scope.editPaths.length)) {
    throw new Error('invalid_gateway_mentor');
  }
  anchoredSources(scope, source);
  anchoredSources(scope, candidate);
  if (!Array.isArray(context) || context.length > 32
    || context.some(file => !object(file) || Object.keys(file).sort().join(',') !== 'content,path'
      || typeof file.path !== 'string' || !file.path || file.path.length > 512 || isAbsolute(file.path)
      || /^[A-Za-z]:|[\\\0\r\n]/.test(file.path) || file.path.split('/').some(part => !part || part === '.' || part === '..')
      || scope.editPaths.includes(file.path) || typeof file.content !== 'string')
    || new Set(context.map(file => file.path)).size !== context.length
    || context.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0) > 524288) {
    throw new Error('invalid_gateway_mentor_context');
  }
  const contextDigests = Object.fromEntries(context.map(file => [file.path, hash(file.content)]));
  const contextFields = context.length ? {contextFiles: context} : {};
  const contextInstruction = context.length
    ? ' Reference contextFiles are read-only evidence; they do not expand the editable or finding scope.' : '';
  const pinned = new Set(pricing.pins.map(pin => pin.model));
  if (!pinned.has(models.mentor) || !pinned.has(models.worker)) throw new Error('gateway_mentor_model_unpinned');
  let view = boundedCandidateReviewContext(source, candidate, {maxBytes: maxContextBytes, contextMode});
  const candidateDigests = Object.fromEntries(candidate.map(file => [file.path, hash(file.content)]));
  const attempts = [], admissions = [], verifications = [], pending = new Set();
  let contextStatus = view.status, findingCount = 0, requestBytes, wireBytes, preparedHandle, revisionContext;
  const invoke = createGatewayWorkerInvoker({transport: {
    prepare(body) {
      const handle = preparedHandle;
      preparedHandle = undefined;
      return handle ?? transport.prepare(body);
    },
    send: (handle, options) => transport.send(handle, options),
  }, ledger, trialId, quote: pricing.quote, estimate: pricing.estimate});
  const decode = (receipt, name) => {
    if (receipt.disposition === 'refused' || hasNativeSafetyNotice(receipt.content)) throw new Error('gateway_provider_refused');
    if (receipt.disposition !== 'complete') {
      admissions.push({stage: name, status: 'rejected', reason: 'response_' + receipt.disposition});
      return null;
    }
    try { return JSON.parse(receipt.content); }
    catch { admissions.push({stage: name, status: 'rejected', reason: 'invalid_json'}); return null; }
  };
  const call = async (stage, body, callSignal) => {
    const group = await invoke([{id: stage, body}], {signal: callSignal});
    attempts.push(...group.attempts.map(attempt => ({phase: stage, ...attempt})));
    return {receipt: group.receipts[0].receipt, costMicros: group.costMicros};
  };
  const ledgerStart = ledger.attempts.length, startingCostMicros = ledger.total(), started = performance.now();
  try {
    const result = await runMentoredWorkflow({models, artifact: candidate, initialCostMicros, maxRepairAttempts,
      deadlineMs, signal,
      verify: async ({artifact, stage, signal: callSignal}) => {
        const running = Promise.resolve().then(() => verify(artifact, {phase: 'mentor-' + stage, signal: callSignal}));
        pending.add(running);
        let raw;
        try { raw = await running; } finally { pending.delete(running); }
        const checked = verificationOutcome(raw, expectedTests, {requireCompilerVerification: true});
        if (stage === 'initial' && !reviewFailedCandidate && (!checked.passed || !checked.compilerPassed)) {
          throw new Error('gateway_mentor_initial_failed');
        }
        const feedback = raw.feedback;
        if (feedback !== undefined && (typeof feedback !== 'string' || Buffer.byteLength(feedback) > 12000)) {
          throw new Error('invalid_gateway_mentor_feedback');
        }
        verifications.push({phase: 'mentor-' + stage, ...checked});
        return {compilerPassed: checked.compilerPassed, runtimePassed: checked.passed,
          feedback: feedback ?? {kind: checked.kind ?? 'tests', passed: checked.passed, assertions: checked.assertions}};
      },
      invoke: async ({stage, model, artifact, feedback, findings, signal: callSignal}) => {
        if (stage === 'mentor-review') {
          if (view.status !== 'ready') {
            admissions.push({stage, status: 'rejected', reason: 'context_too_large'});
            return {findings: null, costMicros: 0};
          }
          let body, handle;
          const fallback = reason => {
            if (view.selection?.selectedMode !== 'full-after') return false;
            view = {...boundedCandidateReviewContext(source, candidate, {maxBytes: maxContextBytes}),
              selection: {requestedMode: contextMode, selectedMode: 'changed-regions', fallbackReason: reason}};
            wireBytes = undefined;
            return true;
          };
          while (true) {
            if (view.status !== 'ready') {
              contextStatus = 'too-large';
              admissions.push({stage, status: 'rejected', reason: 'context_too_large'});
              return {findings: null, costMicros: 0};
            }
            body = {model, max_completion_tokens: maxMentorCompletionTokens ?? maxCompletionTokens,
              ...(mentorReasoningEffort === null ? {} : {reasoning_effort: mentorReasoningEffort}),
              response_format: {type: 'json_schema', json_schema: {name: 'grounded_review', strict: true,
                schema: findingsSchema(view.context.files.map(file => file.path))}},
              messages: [{role: 'system', content: 'Review the candidate against the task. Return only grounded findings for candidate lines shown in the review windows. Empty findings means no defect found in this visible scope; do not infer coverage of omitted files. Each source line is shown as lineNumber|content. Use those line numbers for startLine and quote complete candidate lines exactly, excluding the lineNumber| prefixes.' + contextInstruction},
                {role: 'user', content: JSON.stringify({instruction, candidateDigests, context: view.context,
                  ...contextFields,
                  ...(reviewFailedCandidate ? {verification: feedback} : {})})}]};
            // This includes schema and instructions, not just the source projection.
            requestBytes = bytes(body);
            if (requestBytes > maxContextBytes) {
              if (fallback('request-too-large')) continue;
              contextStatus = 'too-large';
              admissions.push({stage, status: 'rejected', reason: 'context_too_large'});
              return {findings: null, costMicros: 0};
            }
            handle = transport.prepare(body);
            wireBytes = handle.requestBytes;
            if (!Number.isSafeInteger(wireBytes) || wireBytes < 1) throw new Error('invalid_gateway_mentor_request');
            if (wireBytes > maxContextBytes) {
              if (fallback('wire-too-large')) continue;
              contextStatus = 'too-large';
              admissions.push({stage, status: 'rejected', reason: 'context_too_large'});
              return {findings: null, costMicros: 0};
            }
            break;
          }
          // Reuse this exact wire request after checking its size; do not prepare it twice.
          preparedHandle = handle;
          const called = await call(stage, body, callSignal), parsed = decode(called.receipt, stage);
          const {findings: grounded, error} = groundedFindings(parsed, artifact, view.context, normalizeFindingIndentation, relocateUniqueFindingQuotes);
          admissions.push({stage, status: grounded === null ? 'rejected' : 'admitted',
            ...(grounded === null ? {reason: 'ungrounded_findings', findingError: error} : {findings: grounded.length,
              ...(relocateUniqueFindingQuotes ? {relocatedQuotes: grounded.filter((finding, index) =>
                finding.startLine !== parsed.findings[index].startLine).length} : {}),
              ...(normalizeFindingIndentation ? {normalizedQuotes: grounded.filter((finding, index) =>
                finding.quote !== parsed.findings[index].quote).length} : {})})});
          findingCount = grounded?.length ?? 0;
          return {findings: grounded, costMicros: called.costMicros};
        }
        const feedbackRepair = editFormat === 'full-file' && stage === 'worker-repair';
        const currentDigests = Object.fromEntries(artifact.map(file => [file.path, hash(file.content)]));
        let revisionScope = scope, revisionFiles = artifact, windows;
        if (revisionContextLines !== null || editFormat === 'full-file') {
          const currentFindings = feedbackRepair ? findings.map(({path, reason}) => ({path, reason}))
            : groundedFindings({findings: findings.map(({endLine, ...finding}) => finding)}, artifact, view.context, false).findings;
          if (currentFindings === null) {
            admissions.push({stage, status: 'rejected', reason: 'stale_revision_findings'});
            return {artifact: null, costMicros: 0};
          }
          findings = currentFindings;
          if (editFormat === 'full-file') {
            const paths = new Set(findings.map(finding => finding.path));
            revisionFiles = artifact.filter(file => paths.has(file.path));
          } else {
            windows = Object.create(null);
            for (const finding of [...findings].sort((a, b) => a.startLine - b.startLine)) {
              const length = anchoredSourceLines(artifact.find(file => file.path === finding.path).content).length;
              const range = {startLine: Math.max(1, finding.startLine - revisionContextLines),
                endLine: Math.min(length, finding.endLine + revisionContextLines)};
              const selected = windows[finding.path] ??= [], previous = selected.at(-1);
              if (previous && range.startLine <= previous.endLine + 1) previous.endLine = Math.max(previous.endLine, range.endLine);
              else selected.push(range);
            }
            revisionFiles = artifact.filter(file => Object.hasOwn(windows, file.path));
          }
          revisionScope = {...scope, editPaths: revisionFiles.map(file => file.path)};
        }
        const body = {model, max_completion_tokens: maxCompletionTokens,
          ...(workerReasoningEffort === null ? {} : {reasoning_effort: workerReasoningEffort}),
          response_format: {type: 'json_schema', json_schema: {name: 'mentor_revision', strict: true,
            schema: editFormat === 'full-file' ? fullFileSchema(revisionScope.editPaths)
              : editFormat === 'line-range' ? createLineEditSchema(revisionScope) : createAnchoredEditSchema(revisionScope)}},
          messages: [{role: 'system', content: editFormat === 'full-file'
            ? (feedbackRepair ? 'Repair the current files using public verification feedback. Earlier findings are background, not current source locations. ' : 'Implement the grounded review findings and fix any public verification failures. ')
              + 'Return complete corrected contents for every supplied file in JSON. Preserve unrelated code and behavior. File contents are literal source, without line-number labels or Markdown fences.'
            : editFormat === 'line-range'
            ? 'Implement the grounded review findings and fix any public verification failures. Return only JSON line-range edits against the current candidate. startLine and endLine are inclusive current source line numbers. Replace complete lines, preserving unrelated behavior, whitespace and line endings. Source is displayed as lineNumber|content; that prefix is only a display label. Never include the line number or | prefix in replacement text.'
            : 'Implement the grounded review findings and fix any public verification failures. Return only JSON anchored edits against the current candidate. Preserve unrelated behavior and copy exact source whitespace.'},
            {role: 'user', content: JSON.stringify({instruction,
              editableFiles: editFormat === 'full-file'
                ? revisionFiles.map(file => ({...file, sha256: currentDigests[file.path]}))
                : anchoredSources(revisionScope, revisionFiles, windows ? {windows} : undefined), findings, feedback,
              ...contextFields,
              ...(windows ? {editBoundary: 'Replace only spans contained entirely in one listed window. Line numbers refer to the complete current candidate.'} : {})})}]};
        body.messages[0].content += contextInstruction;
        if (windows || editFormat === 'full-file' || maxRevisionContextBytes !== null || context.length) {
          const limit = maxRevisionContextBytes ?? maxContextBytes;
          revisionContext = {mode: windows ? 'finding-windows' : editFormat === 'full-file' ? 'full-file' : 'full', contextLines: revisionContextLines,
            ...(windows ? {windows} : {}), maxBytes: limit, requestBytes: bytes(body)};
          if (revisionContext.requestBytes <= limit) {
            preparedHandle = transport.prepare(body);
            revisionContext.wireBytes = preparedHandle.requestBytes;
            if (!Number.isSafeInteger(revisionContext.wireBytes) || revisionContext.wireBytes < 1) throw new Error('invalid_gateway_mentor_request');
          }
          if (revisionContext.requestBytes > limit || revisionContext.wireBytes > limit) {
            preparedHandle = undefined;
            admissions.push({stage, status: 'rejected', reason: 'revision_context_too_large'});
            return {artifact: null, costMicros: 0};
          }
        }
        const called = await call(stage, body, callSignal), parsed = decode(called.receipt, stage);
        try {
          if (editFormat === 'full-file') {
            assert.ok(object(parsed) && Object.keys(parsed).join(',') === 'files', 'invalid_edit_payload');
            const files = validateEdits(revisionScope, parsed.files);
            assert.deepEqual(files.map(file => file.path).sort(), [...revisionScope.editPaths].sort(), 'incomplete_revised_files');
            assert.ok(files.every(file => object(file) && Object.keys(file).sort().join(',') === 'content,path'
              && Buffer.byteLength(file.content) <= 65536), 'invalid_revised_file');
            const replacements = new Map(files.map(file => [file.path, file]));
            const revised = artifact.map(file => replacements.get(file.path) ?? file);
            admissions.push({stage, status: 'admitted'});
            return {artifact: revised, costMicros: called.costMicros};
          }
          assert.ok(object(parsed) && Object.keys(parsed).join(',') === 'edits', 'invalid_edit_payload');
          const edits = editFormat === 'line-range' ? resolveLineEdits({task: scope, originals: artifact, expectedDigests: currentDigests, edits: parsed.edits, preserveLineBoundaries}).edits
            : completeLineIndentation ? completeAnchoredIndentation({task: scope, originals: artifact,
            expectedDigests: currentDigests, edits: parsed.edits, relocateUniqueSearch}).edits : parsed.edits;
          if (windows) for (const edit of edits) {
            const endLine = edit.startLine + anchoredSourceLines(edit.search).length - 1;
            assert.ok(windows[edit.path]?.some(range => edit.startLine >= range.startLine && endLine <= range.endLine),
              'revision_outside_window');
          }
          const revised = applyAnchoredEdits(scope, artifact, currentDigests, edits, {relocateUniqueSearch});
          admissions.push({stage, status: 'admitted'});
          return {artifact: revised, costMicros: called.costMicros};
        } catch (error) {
          if (error?.code !== 'ERR_ASSERTION' && !['invalid_edits', 'invalid_edit_path_or_size'].includes(error?.message)) throw error;
          admissions.push({stage, status: 'rejected', reason: 'invalid_edits'});
          return {artifact: null, costMicros: called.costMicros};
        }
      }});
    return {passed: result.publicPassed, files: result.publicPassed ? result.artifact : null,
      reviewStatus: result.reviewStatus, findingCount, costMicros: result.costMicros, costBasis: 'gateway_client_estimate',
      candidateDigests, ...(context.length ? {contextDigests} : {}), context: {status: contextStatus, bytes: view.bytes, requestBytes, wireBytes, requiredBytes: view.requiredBytes,
        maxBytes: maxContextBytes, ...(view.selection ? {selection: view.selection} : {}), coverage: structuredClone(view.context?.coverage ?? view.coverage)},
      ...(revisionContext ? {revisionContext} : {}), steps: result.steps, attempts, admissions, verifications};
  } catch (error) {
    await drainGatewayWorkers(ledger);
    const [attempt, ...others] = ledger.attempts.slice(ledgerStart);
    const initial = verifications[0];
    const gateway = attempt?.gateway;
    if (!retainVerifiedOnCreditError || signal?.aborted || performance.now() - started >= deadlineMs
      || error?.message !== 'gateway_group_accounting_failed' || !ledger.blocked || others.length
      || attempt?.trialId !== trialId || attempt.model !== models.mentor || attempt.costMicros !== null
      || gateway?.workerId !== 'mentor-review' || gateway.httpStatus !== 400 || gateway.attempted !== true
      || gateway.providerErrorType !== 'invalid_request_error' || gateway.providerErrorHint !== 'insufficient-credit'
      || verifications.length !== 1 || initial.phase !== 'mentor-initial' || !initial.passed || !initial.compilerPassed
      || !Array.isArray(error.attempts) || error.attempts.length !== 1
      || error.attempts[0].metadata?.attemptId !== gateway.attemptId) throw error;
    const costMicros = initialCostMicros + ledger.total() - startingCostMicros;
    if (!Number.isSafeInteger(costMicros) || costMicros < 0) throw error;
    await ledger.persist();
    signal?.throwIfAborted();
    if (performance.now() - started >= deadlineMs) throw error;
    return {passed: true, files: candidate, reviewStatus: 'unavailable', reason: 'reviewer-insufficient-credit',
      findingCount: 0, costMicros, costBasis: 'gateway_client_estimate', budgetBlocked: true,
      unknownCostMicros: attempt.reservationMicros, candidateDigests, ...(context.length ? {contextDigests} : {}),
      context: {status: contextStatus, bytes: view.bytes, requestBytes, wireBytes, requiredBytes: view.requiredBytes,
        maxBytes: maxContextBytes, ...(view.selection ? {selection: view.selection} : {}),
        coverage: structuredClone(view.context?.coverage ?? view.coverage)},
      steps: [], attempts: [{phase: 'mentor-review', ...structuredClone(error.attempts[0])}],
      admissions: [...admissions, {stage: 'mentor-review', status: 'rejected', reason: 'reviewer-insufficient-credit'}],
      verifications};
  } finally {
    preparedHandle = undefined;
    await drainGatewayWorkers(ledger);
    await Promise.allSettled([...pending]);
  }
}
