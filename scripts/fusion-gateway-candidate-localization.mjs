import { fileDigests, hash } from './fusion-file-digests.mjs';
import assert from 'node:assert/strict';
import {validateEdits} from './fusion-workloads.mjs';
import {runGatewaySourceDiscovery} from './fusion-gateway-discovery.mjs';
import {createDiscoveryRepairPlan} from './fusion-discovery-handoff.mjs';

const freeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};

/** Locate repair context in a verified candidate. This selects windows, never edits. */
export async function runGatewayCandidateLocalization({transport, pricing, ledger, trialId, model,
  task, files, expectedDigests, contextFiles = [], modelInput, publicFeedback,
  maxTurns = 3, maxPromptBytes = 65536, maxCompletionTokens = 1024,
  deadlineMs = 120000, reasoningEffort = 'low', maxResultBytes = 16384,
  maxSelectedBytes = 16384, maxSourceBytes = 524288, fitReadResults = true, includeCallBudget = true, signal}) {
  let input;
  try { input = structuredClone({task, files, expectedDigests, contextFiles, modelInput, publicFeedback}); }
  catch { throw new Error('invalid_candidate_localization'); }
  const paths = input.task?.editPaths;
  assert.ok(Array.isArray(paths) && paths.length > 0 && paths.length <= 8
    && new Set(paths).size === paths.length && Array.isArray(input.files)
    && input.files.length === paths.length && Array.isArray(input.contextFiles)
    && input.contextFiles.length <= 32 && input.expectedDigests
    && typeof input.expectedDigests === 'object' && !Array.isArray(input.expectedDigests)
    && Object.keys(input.expectedDigests).length === paths.length
    && typeof input.publicFeedback === 'string' && input.publicFeedback.trim()
    && Buffer.byteLength(input.publicFeedback) <= 2048
    && typeof input.modelInput?.baseCommit === 'string' && /^[a-f0-9]{40}$/.test(input.modelInput.baseCommit)
    && Number.isSafeInteger(maxSourceBytes) && maxSourceBytes >= 1024 && maxSourceBytes <= 524288,
  'invalid_candidate_localization');
  validateEdits({editPaths: paths}, input.files);
  const candidate = input.files.map(({path, content}) => ({path, content}));
  for (const file of candidate) assert.equal(hash(file.content), input.expectedDigests[file.path], 'candidate_digest_mismatch');
  const context = input.contextFiles.map(file => ({path: file?.path, content: file?.content}));
  const source = [...candidate, ...context];
  assert.ok(new Set(source.map(file => file.path)).size === source.length
    && source.every(file => typeof file.content === 'string')
    && source.reduce((bytes, file) => bytes + Buffer.byteLength(file.content), 0) <= maxSourceBytes,
  'invalid_candidate_context');
  const binding = freeze({baseRevision: input.modelInput.baseCommit,
    candidateManifestSha256: hash(JSON.stringify(candidate.map(file => ({path: file.path, sha256: hash(file.content)}))
      .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0))),
    candidateDigests: fileDigests(candidate)});
  let discovered;
  try {
    discovered = await runGatewaySourceDiscovery({transport, pricing, ledger, trialId, model,
      modelInput: input.modelInput, files: source, readOnlyPaths: context.map(file => file.path),
      publicRequirements: [
        'The source view is a verified current candidate, not the unchanged base revision. Select context for correcting its public verification failure; do not edit or execute it.',
        input.publicFeedback,
      ], taskHints: 'exclude', maxTurns, maxPromptBytes, maxCompletionTokens,
      deadlineMs, reasoningEffort, maxResultBytes, maxSelectedBytes, fitReadResults, includeCallBudget, signal});
    signal?.throwIfAborted();
    const handoff = createDiscoveryRepairPlan({selection: discovered.selection, files: source,
      sourceRevision: binding.baseRevision, readOnlyPaths: context.map(file => file.path),
      workerModel: model, reasoningEffort, maxSourceBytes});
    return freeze({...discovered, binding,
      targets: handoff.workers.map(worker => ({path: worker.path, sourceWindows: worker.sourceWindows}))});
  } catch (error) {
    if (error instanceof Error) error.localization = freeze({binding,
      ...(discovered ? {costMicros: discovered.costMicros, costBasis: discovered.costBasis,
        attempts: discovered.attempts, usageReceipts: discovered.usageReceipts,
        discovery: discovered.discovery} : {})});
    throw error;
  }
}
