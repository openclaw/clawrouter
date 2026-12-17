import assert from 'node:assert/strict';
import {anchoredSources} from './fusion-anchored-edits.mjs';
import {SourceDiscovery} from './fusion-source-discovery.mjs';
import {createDiscoveryRepairPlan} from './fusion-discovery-handoff.mjs';
import {runGatewaySourceDiscovery} from './fusion-gateway-discovery.mjs';
import {hash} from './fusion-workloads.mjs';

const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

export async function runGatewayReviewContext({transport, pricing, ledger, trialId, model,
  task, originals, files, repositoryFiles, modelInput, publicRequirements = [],
  maxTurns = 3, maxPromptBytes = 32768, maxCompletionTokens = 1024,
  deadlineMs = 120000, reasoningEffort = 'low', maxResultBytes = 8192,
  maxSelectedBytes = 8192, maxSourceBytes = 524288, signal}) {
  const input = structuredClone({task, originals, files, repositoryFiles, modelInput, publicRequirements});
  assert.ok(Array.isArray(input.task?.editPaths) && input.task.editPaths.length > 0
    && input.task.editPaths.length <= 8
    && Array.isArray(input.originals) && Array.isArray(input.files)
    && input.originals.length === input.task.editPaths.length
    && input.files.length === input.task.editPaths.length
    && typeof model === 'string' && /^[A-Za-z0-9_.:-]+\/[A-Za-z0-9_./:-]+$/.test(model)
    && Number.isSafeInteger(maxSourceBytes) && maxSourceBytes >= 1024 && maxSourceBytes <= 524288
    && Array.isArray(input.publicRequirements) && input.publicRequirements.length <= 15,
  'invalid_review_context');
  anchoredSources(input.task, input.originals);
  anchoredSources(input.task, input.files);
  const base = new SourceDiscovery({files: input.repositoryFiles, sourceRevision: input.modelInput?.baseCommit});
  const byPath = new Map(input.repositoryFiles.map(file => [file.path, file.content]));
  for (const file of input.originals) {
    assert.ok(byPath.has(file.path) && byPath.get(file.path) === file.content, 'review_context_base_mismatch');
  }
  const candidates = new Map(input.files.map(file => [file.path, file.content]));
  const source = input.repositoryFiles.map(file => ({path: file.path,
    content: candidates.has(file.path) ? candidates.get(file.path) : file.content}));
  const readOnlyPaths = source.filter(file => !candidates.has(file.path)).map(file => file.path);
  const binding = freeze({baseRevision: input.modelInput.baseCommit,
    originalManifestSha256: base.receipt().sourceManifestSha256,
    candidateDigests: Object.fromEntries(input.files.map(file => [file.path, hash(file.content)]))});
  let discovery;
  try {
    discovery = await runGatewaySourceDiscovery({transport, pricing, ledger, trialId, model,
      modelInput: input.modelInput, files: source, readOnlyPaths,
      publicRequirements: [
        'This is read-only context discovery for reviewing the current candidate. Editable files contain the candidate, not the base version. Select candidate files as review anchors and read-only source windows needed to check the original task. Do not edit, execute, or assume a failing test exists.',
        ...input.publicRequirements,
      ], taskHints: 'exclude', maxTurns, maxPromptBytes, maxCompletionTokens, deadlineMs, reasoningEffort,
      maxResultBytes, maxSelectedBytes, fitReadResults: true, includeCallBudget: true, fitTranscriptBudget: true, signal});
    signal?.throwIfAborted();
    const plan = createDiscoveryRepairPlan({selection: discovery.selection, files: source,
      sourceRevision: binding.baseRevision, readOnlyPaths, workerModel: model, reasoningEffort,
      maxSourceBytes, readOnlyContext: 'selected-windows'});
    const contextFiles = plan.contextFiles.filter(file => !candidates.has(file.path));
    return freeze({...discovery, binding, contextFiles,
      contextDigests: Object.fromEntries(contextFiles.map(file => [file.path, hash(file.content)]))});
  } catch (error) {
    if (error instanceof Error) error.reviewContext = freeze({binding,
      ...(discovery ? {costMicros: discovery.costMicros, costBasis: discovery.costBasis,
        attempts: discovery.attempts, usageReceipts: discovery.usageReceipts, discovery: discovery.discovery} : {})});
    throw error;
  }
}
