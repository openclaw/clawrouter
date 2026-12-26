import { hash } from './fusion-workloads.mjs';
import { fileDigests } from './fusion-file-digests.mjs';
import assert from 'node:assert/strict';
import { anchoredSources, applyAnchoredEdits, createAnchoredEditSchema, completeAnchoredIndentation } from './fusion-anchored-edits.mjs';
import { admitFileCreations } from './fusion-file-creations.mjs';
import { composeFileOperations } from './fusion-file-operations.mjs';
import { verificationOutcome } from './fusion-gateway-scoped-repair.mjs';
import { createGatewayWorkerInvoker, drainGatewayWorkers } from './fusion-gateway-workers.mjs';
import { runNativeCascade } from './fusion-native-cascade.mjs';
import { hasNativeSafetyNotice } from './fusion-native-provider.mjs';
import { createLineEditSchema, resolveLineEdits } from './fusion-line-edits.mjs';
import { rebaseRepairedSource } from './fusion-repair-rebase.mjs';

function operationSchema(editPaths, createPaths, limit, editFormat) {
  assert.ok(createPaths.length <= limit, 'invalid_gateway_operation_budget');
  const editTask = { editPaths: editPaths.length ? editPaths : createPaths };
  const schema = editFormat === 'line-range' ? createLineEditSchema(editTask) : createAnchoredEditSchema(editTask);
  schema.required = ['edits', 'creations'];
  schema.properties.edits.minItems = 0;
  schema.properties.edits.maxItems = editPaths.length ? limit - createPaths.length : 0;
  schema.properties.creations = { type: 'array', minItems: createPaths.length, maxItems: createPaths.length,
    items: { type: 'object', required: ['path', 'content'], additionalProperties: false,
      properties: { path: { type: 'string', enum: createPaths.length ? createPaths : editPaths },
        content: { type: 'string', maxLength: 16000 } } } };
  return schema;
}

export async function runGatewayFileRepair({ transport, pricing, ledger, trialId, task, originals, expectedDigests,
  sourceRevision, inventory, creationContract, instruction, workers, fallbackModel, verify, expectedTests,
  contextFiles = [], maxCompletionTokens = 8192, reasoningEffort = 'medium', deadlineMs = 300000,
  requireCompilerVerification = false,
  repairWorkerOnFailure = false, maxWorkerRepairs = 1, maxWorkerRepairRounds = 1, repairPeerContext = false, repairFallbackOnFailure = false,
  strategy = 'scoped', resumeInitialOperations, jointCheckpoint, editFormat = 'anchored', preserveLineBoundaries = false, completeLineIndentation = false,
  fallbackRepairSource = 'original', signal }) {
  assert.ok(typeof verify === 'function' && Number.isSafeInteger(expectedTests) && expectedTests > 0
    && typeof instruction === 'string' && instruction.trim() && Buffer.byteLength(instruction) <= 32768
    && Number.isSafeInteger(deadlineMs) && deadlineMs > 0 && deadlineMs <= 1800000
    && typeof repairWorkerOnFailure === 'boolean' && typeof repairFallbackOnFailure === 'boolean'
    && typeof requireCompilerVerification === 'boolean'
    && Number.isSafeInteger(maxWorkerRepairs) && maxWorkerRepairs >= 1 && maxWorkerRepairs <= 8
    && Number.isSafeInteger(maxWorkerRepairRounds) && maxWorkerRepairRounds >= 1 && maxWorkerRepairRounds <= 3
    && typeof repairPeerContext === 'boolean'
    && ['scoped', 'joint'].includes(strategy) && ['anchored', 'line-range'].includes(editFormat)
    && ['original', 'candidate'].includes(fallbackRepairSource)
    && typeof completeLineIndentation === 'boolean' && (!completeLineIndentation || editFormat === 'anchored')
    && typeof preserveLineBoundaries === 'boolean' && (!preserveLineBoundaries || editFormat === 'line-range')
    && (signal === undefined || signal instanceof AbortSignal), 'invalid_gateway_file_repair');
  const frozen = structuredClone({ task, originals, expectedDigests, sourceRevision, inventory, creationContract, workers, contextFiles, resumeInitialOperations, jointCheckpoint });
  const { task: scope, originals: source, expectedDigests: digests, workers: roster, contextFiles: context } = frozen;
  assert.ok(pricing?.costBasis === 'gateway_client_estimate' && Array.isArray(pricing.pins), 'invalid_gateway_file_pricing');
  const pinned = new Set(pricing.pins.map(pin => pin.model));
  assert.ok(pinned.has(fallbackModel) && Array.isArray(roster) && roster.every(worker => pinned.has(worker?.model)), 'gateway_repair_model_unpinned');
  await composeFileOperations({ ...frozen, workers: roster.map(worker => ({ id: worker.id, path: worker.path, operations: null })),
    verify: () => assert.fail('preflight_must_not_verify') });
  let resumed;
  if (frozen.resumeInitialOperations !== undefined) {
    const value = frozen.resumeInitialOperations;
    assert.ok(strategy === 'scoped' && value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).sort().join(',') === 'creationContractSha256,expectedDigests,sourceRevision,workers', 'invalid_gateway_file_resume');
    assert.equal(value.sourceRevision, frozen.sourceRevision, 'resume_revision_mismatch');
    assert.equal(value.creationContractSha256, frozen.creationContract.sha256, 'resume_contract_mismatch');
    assert.deepEqual(value.expectedDigests, digests, 'resume_digest_mismatch');
    assert.ok(Array.isArray(value.workers) && value.workers.length === roster.length
      && value.workers.every(worker => worker && Object.keys(worker).sort().join(',') === 'id,operations,path'
        && worker.operations !== null && roster.some(owner => owner.id === worker.id && owner.path === worker.path)), 'invalid_gateway_file_resume');
    const admission = await composeFileOperations({ ...frozen, workers: value.workers, verify: () => false });
    assert.equal(admission.reason, 'verification-failed', 'incomplete_gateway_file_resume');
    resumed = roster.map(worker => value.workers.find(saved => saved.id === worker.id));
  }
  let checkpoint;
  if (frozen.jointCheckpoint !== undefined) {
    const value = frozen.jointCheckpoint;
    assert.ok(strategy === 'joint' && value && typeof value === 'object' && !Array.isArray(value)
      && Object.keys(value).sort().join(',') === 'creationContractSha256,expectedDigests,operations,sourceRevision', 'invalid_gateway_joint_checkpoint');
    assert.equal(value.sourceRevision, frozen.sourceRevision, 'checkpoint_revision_mismatch');
    assert.equal(value.creationContractSha256, frozen.creationContract.sha256, 'checkpoint_contract_mismatch');
    assert.deepEqual(value.expectedDigests, digests, 'checkpoint_digest_mismatch');
    assert.ok(value.operations && typeof value.operations === 'object' && !Array.isArray(value.operations)
      && Object.keys(value.operations).sort().join(',') === 'creations,edits', 'invalid_checkpoint_operations');
    const admitted = admitFileCreations({ contract: frozen.creationContract, sourceRevision: frozen.sourceRevision,
      inventory: frozen.inventory, ...value.operations });
    assert.equal(admitted.creations.length, scope.createPaths.length, 'incomplete_joint_checkpoint');
    const files = [...(value.operations.edits.length ? applyAnchoredEdits(scope, source, digests, value.operations.edits) : source), ...admitted.creations]
      .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    const manifest = { sourceRevision: frozen.sourceRevision, creationContractSha256: frozen.creationContract.sha256,
      files: files.map(file => ({ path: file.path, sha256: hash(file.content) })) };
    checkpoint = { files, metadata: { sha256: hash(JSON.stringify(manifest)), manifest } };
  }
  assert.ok(Array.isArray(context) && context.length <= 32 && context.every(file => file && typeof file.path === 'string'
    && file.path && typeof file.content === 'string') && new Set([...source, ...context].map(file => file.path)).size === source.length + context.length
    && !context.some(file => scope.createPaths.includes(file.path))
    && [...source, ...context].reduce((bytes, file) => bytes + Buffer.byteLength(file.content), 0) <= 524288,
  'invalid_gateway_file_context');
  const paths = [...scope.editPaths, ...scope.createPaths];
  const limits = roster.map(worker => Math.floor(8 / roster.length) + Number(paths.indexOf(worker.path) < 8 % roster.length));
  const request = (id, model, ownedPath, limit = 8, sourceFiles = source) => {
    const editPaths = ownedPath ? scope.editPaths.filter(path => path === ownedPath) : scope.editPaths;
    const createPaths = ownedPath ? scope.createPaths.filter(path => path === ownedPath) : scope.createPaths;
    const schema = operationSchema(editPaths, createPaths, limit, editFormat);
    return { id, body: { model, max_completion_tokens: maxCompletionTokens, reasoning_effort: reasoningEffort,
      response_format: { type: 'json_schema', json_schema: { name: 'file_repair', strict: true, schema } },
      messages: [{ role: 'system', content: (editFormat === 'line-range'
          ? 'Return only JSON with edits and creations arrays. Existing files use inclusive, 1-based startLine and endLine ranges from the frozen original. Each replacement replaces whole selected lines, including their line endings. Preserve indentation and a trailing newline when untouched source follows. All ranges use original coordinates and must not overlap.'
          : 'Return only JSON with edits and creations arrays. Existing files use anchored edits: startLine is the 1-based original line, and search must match verbatim at column 1. All coordinates refer to the frozen original.')
          + ` For every declared absent path, return exactly one creation with its complete UTF-8 content. Return at most ${limit} operations across edits and creations combined; ${createPaths.length} slots are reserved for creations. Do not create other paths, invent empty originals, or edit read-only files. Return empty edits when no existing-file change is needed.` },
        { role: 'user', content: JSON.stringify({ instruction,
          editableFiles: editPaths.length ? anchoredSources({ editPaths }, sourceFiles.filter(file => editPaths.includes(file.path))) : [],
          createPaths, creationContract: frozen.creationContract,
          readOnlyFiles: [...sourceFiles.filter(file => !editPaths.includes(file.path)), ...context] }) }] } };
  };
  const initial = roster.map((worker, index) => request(worker.id, worker.model, worker.path, limits[index]));
  const fallback = request('fusion-fallback', fallbackModel);
  const checkpointIndex = fallback.body.messages.length;
  let checkpointCorrectionContext;
  const checkpointMessage = mode => ({ role: 'user', content: JSON.stringify({
    instruction: mode === 'full'
      ? 'This is an admitted but unverified checkpoint. Preserve useful behavior and repair it using the task and public feedback. Return a complete operation batch against the frozen ORIGINAL coordinates, not the checkpoint coordinates.'
      : mode === 'compact' ? 'Unverified checkpoint; edit frozen original coordinates.'
        : 'Checkpoint file text omitted to fit. Use frozen originals and your latest complete answer.',
    jointCheckpoint: mode === 'compact' ? { sha256: checkpoint.metadata.sha256, files: checkpoint.files }
      : mode === 'manifest' ? { ...checkpoint.metadata, filesOmitted: true }
        : { ...checkpoint.metadata, files: checkpoint.files },
  }) });
  if (checkpoint) fallback.body.messages.push(checkpointMessage('full'));
  for (const item of [...(strategy === 'scoped' ? initial : []), fallback]) {
    const amount = pricing.quote(transport.prepare(item.body));
    assert.ok(Number.isSafeInteger(amount) && amount >= 0, 'gateway_repair_quote_invalid');
  }
  const invoke = createGatewayWorkerInvoker({ transport, ledger, trialId, quote: pricing.quote, estimate: pricing.estimate });
  const attempts = [], admissions = [], verifications = [], repairPeerSnapshots = [];
  let hints = [], fallbackHint, workerRepairRounds = 0;
  const admit = (row, ownedPath, phase, limit = 8, correctionSource) => {
    const receipt = row.receipt;
    if (receipt.disposition === 'refused' || hasNativeSafetyNotice(receipt.content)) throw new Error('provider_refused');
    const record = { id: row.id, phase, path: ownedPath, status: 'rejected' }; admissions.push(record);
    if (correctionSource) { record.repairSource = 'candidate'; record.sourceDigests = structuredClone(correctionSource.expectedDigests); }
    if (receipt.disposition !== 'complete') { record.reason = 'response_incomplete'; return null; }
    let body;
    try { body = JSON.parse(receipt.content); } catch { record.reason = 'invalid_json'; return null; }
    try {
      assert.ok(body && Object.keys(body).sort().join(',') === 'creations,edits'
        && Array.isArray(body.edits) && Array.isArray(body.creations), 'invalid_file_operations');
      const editPaths = ownedPath ? scope.editPaths.filter(path => path === ownedPath) : scope.editPaths;
      const createPaths = ownedPath ? scope.createPaths.filter(path => path === ownedPath) : scope.createPaths;
      const editSource = correctionSource?.originals ?? source, editDigests = correctionSource?.expectedDigests ?? digests;
      assert.ok(body.edits.every(edit => editPaths.includes(edit?.path))
        && body.creations.every(creation => createPaths.includes(creation?.path)), 'worker_scope_escape');
      assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 48000, 'creation_payload_limit');
      let edits = body.edits;
      if (editFormat === 'line-range' && edits.length) {
        const resolved = resolveLineEdits({ task: { editPaths }, originals: editSource.filter(file => editPaths.includes(file.path)),
          expectedDigests: Object.fromEntries(editPaths.map(path => [path, editDigests[path]])), edits, preserveLineBoundaries });
        edits = resolved.edits; record.completedLineEndings = resolved.completedLineEndings.length;
      }
      if (completeLineIndentation && edits.length) {
        const resolved = completeAnchoredIndentation({ task: { editPaths }, originals: editSource.filter(file => editPaths.includes(file.path)),
          expectedDigests: Object.fromEntries(editPaths.map(path => [path, editDigests[path]])), edits });
        edits = resolved.edits; record.completedLineIndentations = resolved.completedLineIndentations.length;
      }
      let admitted = admitFileCreations({ contract: frozen.creationContract, sourceRevision: frozen.sourceRevision,
        inventory: frozen.inventory, edits, creations: body.creations, maxOperations: limit });
      assert.equal(admitted.creations.length, createPaths.length, 'incomplete_creations');
      const repaired = edits.length ? applyAnchoredEdits({ editPaths }, editSource.filter(file => editPaths.includes(file.path)),
        Object.fromEntries(editPaths.map(path => [path, editDigests[path]])), edits) : editSource.filter(file => editPaths.includes(file.path));
      if (correctionSource) {
        edits = repaired.flatMap(file => rebaseRepairedSource({ path: file.path,
          original: source.find(original => original.path === file.path).content, repaired: file.content }));
        admitted = admitFileCreations({ contract: frozen.creationContract, sourceRevision: frozen.sourceRevision,
          inventory: frozen.inventory, edits, creations: body.creations, maxOperations: limit });
      }
      record.status = 'admitted';
      return { edits, creations: admitted.creations };
    } catch (error) {
      if (error.code !== 'ERR_ASSERTION' && !['invalid_edits', 'invalid_edit_path_or_size'].includes(error.message)) throw error;
      record.reason = 'invalid_file_operations'; return null;
    }
  };
  const hint = value => value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === 'feedback,path' && paths.includes(value.path)
    && typeof value.feedback === 'string' && value.feedback.trim() && Buffer.byteLength(value.feedback) <= 12000;
  const check = async (candidate, phase, callSignal) => {
    let outcome;
    try { outcome = await verify(structuredClone(candidate), { phase, signal: callSignal }); }
    catch { throw new Error('gateway_verification_failed'); }
    const tests = verificationOutcome(outcome, expectedTests, { requireCompilerVerification });
    if (repairWorkerOnFailure && (phase === 'initial'
      || (phase === 'worker-repair' && workerRepairRounds < maxWorkerRepairRounds))) {
      const single = outcome.workerRepair, multiple = outcome.workerRepairs;
      if (single !== undefined || multiple !== undefined) {
        let requested;
        try { requested = structuredClone(single !== undefined ? [single] : multiple); }
        catch { throw new Error('invalid_gateway_worker_repair'); }
        assert.ok(!tests.passed && !(single !== undefined && multiple !== undefined)
          && Array.isArray(requested) && requested.length && requested.length <= maxWorkerRepairs && requested.every(hint)
          && new Set(requested.map(item => item.path)).size === requested.length
          && requested.reduce((bytes, item) => bytes + Buffer.byteLength(item.feedback), 0) <= 12000, 'invalid_gateway_worker_repair');
        hints = requested;
      }
    }
    if (phase === 'fallback' && repairFallbackOnFailure) {
      const raw = outcome.fallbackRepair;
      if (raw !== undefined) {
        let value;
        try { value = structuredClone(raw); }
        catch { throw new Error('invalid_gateway_fallback_repair'); }
        assert.ok(!tests.passed && value && Object.keys(value).join(',') === 'feedback'
          && typeof value.feedback === 'string' && value.feedback.trim() && Buffer.byteLength(value.feedback) <= 12000,
        'invalid_gateway_fallback_repair');
        fallbackHint = value.feedback;
      }
    }
    verifications.push({ phase, ...tests });
    return tests;
  };
  const track = (group, phase) => attempts.push(...group.attempts.map(attempt => ({ phase, ...attempt })));
  const candidateFor = operations => ({ files: [...(operations.edits.length ? applyAnchoredEdits(scope, source, digests, operations.edits) : source), ...operations.creations],
    ...operations, creationContract: frozen.creationContract });
  const peerSnapshot = batches => {
    const files = [], unavailablePaths = [];
    for (const batch of batches) {
      if (batch.operations === null) { unavailablePaths.push(batch.path); continue; }
      const original = source.find(file => file.path === batch.path);
      if (original) {
        const current = batch.operations.edits.length
          ? applyAnchoredEdits({ editPaths: [batch.path] }, [original], { [batch.path]: digests[batch.path] }, batch.operations.edits)[0]
          : original;
        files.push({ path: batch.path, content: current.content });
      } else {
        const current = batch.operations.creations.find(file => file.path === batch.path);
        assert.ok(current, 'missing_admitted_peer_creation');
        files.push({ path: batch.path, content: current.content });
      }
    }
    files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    unavailablePaths.sort();
    const manifest = { sourceRevision: frozen.sourceRevision, files: files.map(file => ({ path: file.path, sha256: hash(file.content) })), unavailablePaths };
    return { files, manifest, sha256: hash(JSON.stringify(manifest)) };
  };
  try {
    const result = await runNativeCascade({ draftModel: 'scoped-workers', fallbackModel, expectedTests,
      requireCompilerVerification,
      deadlineMs, signal, fallbackMode: 'fresh', draftAttempts: 1, fallbackAttempts: 1,
      invokeAndVerify: async ({ phase, signal: callSignal }) => {
        if (phase === 'initial' && strategy === 'joint') return { artifact: null, tests: null, costMicros: 0 };
        const usingResume = phase === 'initial' && resumed !== undefined;
        const group = usingResume ? { receipts: [], attempts: [], costMicros: 0 }
          : await invoke(phase === 'initial' ? initial : [fallback], { signal: callSignal });
        track(group, phase); let costMicros = group.costMicros;
        if (phase === 'initial') {
          const latest = usingResume ? resumed.map(worker => JSON.stringify(worker.operations)) : group.receipts.map(row => row.receipt.content);
          const savedContext = roster.map(() => usingResume);
          const batches = usingResume ? structuredClone(resumed) : group.receipts.map((row, index) => ({ id: roster[index].id, path: roster[index].path,
            operations: admit(row, roster[index].path, phase, limits[index]) }));
          if (usingResume) admissions.push(...resumed.map(worker => ({ id: worker.id, path: worker.path, phase: 'resumed-initial', status: 'admitted' })));
          const combine = async checkPhase => {
            hints = [];
            try { return await composeFileOperations({ ...frozen, workers: batches,
              verify: async candidate => (await check(candidate, checkPhase, callSignal)).passed }); }
            catch (error) {
              if (error.code !== 'ERR_ASSERTION' || error.message.split('\n')[0] !== 'creation_payload_limit') throw error;
              return { passed: false, files: null };
            }
          };
          const rejected = batches.flatMap((batch, index) => batch.operations === null ? [index] : []);
          let combined = await combine(phase);
          if (!usingResume && repairWorkerOnFailure && rejected.length && rejected.length <= maxWorkerRepairs
            && rejected.every(index => group.receipts[index].receipt.disposition === 'complete')) {
            hints = rejected.map(index => ({ path: roster[index].path, feedback: 'Your operation batch was rejected. Return the complete exact edits/creations schema for your assigned path, within its operation quota.' }));
          }
          while (!combined.passed && hints.length && workerRepairRounds < maxWorkerRepairRounds) {
            workerRepairRounds++;
            const peers = repairPeerContext ? peerSnapshot(batches) : null;
            if (peers) repairPeerSnapshots.push({ round: workerRepairRounds, sha256: peers.sha256, manifest: peers.manifest });
            const repairs = hints.map(item => {
              const index = roster.findIndex(worker => worker.path === item.path), repair = structuredClone(initial[index]);
              repair.id = `fusion-worker-repair-${index}${workerRepairRounds > 1 ? `-${workerRepairRounds}` : ''}`;
              if (savedContext[index]) repair.body.messages.push({ role: 'user', content: 'Previously admitted saved operation batch (no new model response):\n' + latest[index]
                + (editFormat === 'line-range' ? '\nSaved edits are normalized anchors for context only. Return line ranges against the numbered original source.' : '') });
              else repair.body.messages.push({ role: 'assistant', content: latest[index] });
              if (peers) repair.body.messages.push({ role: 'user', content: JSON.stringify({
                instruction: 'These are current admitted but unverified peer files. Use them only as read-only context. Return operations only for your assigned path, using its frozen original coordinates.',
                repairPeerSnapshot: { round: workerRepairRounds, sha256: peers.sha256, manifest: peers.manifest,
                  readOnlyFiles: peers.files.filter(file => file.path !== item.path) },
              }) });
              repair.body.messages.push({ role: 'user', content: 'Correct your complete operation batch using this public feedback. Coordinates still refer to the frozen original.\n' + item.feedback });
              return { index, request: repair };
            });
            const repaired = await invoke(repairs.map(item => item.request), { signal: callSignal });
            track(repaired, 'worker-repair'); costMicros += repaired.costMicros;
            for (const [i, repair] of repairs.entries()) {
              latest[repair.index] = repaired.receipts[i].receipt.content;
              savedContext[repair.index] = false;
              batches[repair.index].operations = admit(repaired.receipts[i], roster[repair.index].path, 'worker-repair', limits[repair.index]);
            }
            combined = await combine('worker-repair');
          }
          return { artifact: combined.passed ? { files: combined.files, edits: combined.edits, creations: combined.creations, creationContract: combined.creationContract } : null,
            tests: combined.passed ? verifications.at(-1) : null, costMicros };
        }
        let operations = admit(group.receipts[0], null, phase);
        if (!operations) return { artifact: null, tests: null, costMicros };
        let candidate = candidateFor(operations), tests = await check(candidate, phase, callSignal);
        if (!tests.passed && repairFallbackOnFailure && fallbackHint !== undefined) {
          const current = fallbackRepairSource === 'candidate' ? candidate.files.filter(file => scope.editPaths.includes(file.path)) : null;
          const correctionSource = current ? { originals: current, expectedDigests: fileDigests(current) } : undefined;
          const repair = current ? request('fusion-fallback-repair', fallbackModel, null, 8, current) : structuredClone(fallback);
          repair.id = 'fusion-fallback-repair';
          if (current) {
            repair.body.messages[0].content = repair.body.messages[0].content.replaceAll('frozen original', 'current candidate').replaceAll('original line', 'candidate line').replaceAll('original coordinates', 'candidate coordinates');
            repair.body.messages.push({ role: 'user', content: JSON.stringify({
              instruction: 'The displayed existing files already include the previous edits. Repair these current candidate coordinates. Return all declared creations as complete files, even when unchanged.',
              currentCreations: candidate.creations, currentSourceDigests: correctionSource.expectedDigests,
            }) }, { role: 'user', content: 'Correct the current candidate using this public feedback.\n' + fallbackHint });
            if (checkpoint) checkpointCorrectionContext = 'candidate';
          } else repair.body.messages.push({ role: 'assistant', content: group.receipts[0].receipt.content },
            { role: 'user', content: 'Correct your complete operation batch using this public feedback. Coordinates still refer to the frozen original.\n' + fallbackHint });
          if (checkpoint && !current) {
            try { transport.prepare(repair.body); }
            catch (error) {
              if (error?.message !== 'gateway_request_limit') throw error;
              repair.body.messages[checkpointIndex] = checkpointMessage('compact');
              checkpointCorrectionContext = 'compact';
              try { transport.prepare(repair.body); }
              catch (error) {
                if (error?.message !== 'gateway_request_limit') throw error;
                repair.body.messages[checkpointIndex] = checkpointMessage('manifest');
                checkpointCorrectionContext = 'manifest';
              }
            }
          }
          const repaired = await invoke([repair], { signal: callSignal }); track(repaired, 'fallback-repair'); costMicros += repaired.costMicros;
          operations = admit(repaired.receipts[0], null, 'fallback-repair', 8, correctionSource);
          if (!operations) return { artifact: null, tests: null, costMicros };
          candidate = candidateFor(operations); tests = await check(candidate, 'fallback-repair', callSignal);
        }
        return tests.kind === 'compile-failed' ? { artifact: null, tests: null, costMicros } : { artifact: candidate, tests, costMicros };
      } });
    return { passed: result.passed, candidate: result.passed ? result.artifact : null,
      costMicros: result.costMicros, costBasis: 'gateway_client_estimate', steps: result.steps,
      attempts, admissions, verifications, pricingPins: structuredClone(pricing.pins),
      ...(repairPeerContext ? { repairPeerSnapshots } : {}),
      ...(checkpoint ? { jointCheckpoint: { ...checkpoint.metadata,
        ...(checkpointCorrectionContext ? { correctionContext: checkpointCorrectionContext } : {}) } } : {}),
      ...(resumed ? { resumedInitialOperations: { sourceRevision: frozen.sourceRevision, creationContractSha256: frozen.creationContract.sha256,
        expectedDigests: structuredClone(digests), sha256: hash(JSON.stringify(frozen.resumeInitialOperations)) } } : {}) };
  } finally { await drainGatewayWorkers(ledger); }
}
