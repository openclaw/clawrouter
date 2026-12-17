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

export const runGatewayReviewContext = options => discoverReview(options, false);
export const runGatewayReviewPlan = options => discoverReview(options, true);

async function discoverReview({transport, pricing, ledger, trialId, model,
  task, originals, files, repositoryFiles, modelInput, publicRequirements = [],
  readOnlyPaths: protectedPaths,
  maxTurns = 3, maxPromptBytes = 32768, maxCompletionTokens = 1024,
  deadlineMs = 120000, reasoningEffort = 'low', maxResultBytes = 8192,
  maxSelectedBytes = 8192, maxSourceBytes = 524288, caseSensitiveSearch = true, splitSelectionWindows = false, signal}, expand) {
  const input = structuredClone({task, originals, files, repositoryFiles, modelInput, publicRequirements, protectedPaths});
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
  if (expand) {
    assert.ok(Array.isArray(input.protectedPaths)
      && new Set(input.protectedPaths).size === input.protectedPaths.length
      && Array.from(input.protectedPaths).every(path => byPath.has(path) && !input.task.editPaths.includes(path)),
    'invalid_review_plan_policy');
    assert.ok(Math.max(...[input.originals, input.files].map(files =>
      files.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0))) <= maxSourceBytes,
    'review_plan_source_limit');
  }
  for (const file of input.originals) {
    assert.ok(byPath.has(file.path) && byPath.get(file.path) === file.content, 'review_context_base_mismatch');
  }
  const candidates = new Map(input.files.map(file => [file.path, file.content]));
  const source = input.repositoryFiles.map(file => ({path: file.path,
    content: candidates.has(file.path) ? candidates.get(file.path) : file.content}));
  const readOnlyPaths = expand ? input.protectedPaths
    : source.filter(file => !candidates.has(file.path)).map(file => file.path);
  const binding = freeze({baseRevision: input.modelInput.baseCommit,
    originalManifestSha256: base.receipt().sourceManifestSha256,
    candidateDigests: Object.fromEntries(input.files.map(file => [file.path, hash(file.content)]))});
  let discovery;
  try {
    discovery = await runGatewaySourceDiscovery({transport, pricing, ledger, trialId, model,
      modelInput: input.modelInput, files: source, readOnlyPaths,
      publicRequirements: [
        expand
          ? `Plan a review of the current candidate against the original task. Retain these candidate paths: ${JSON.stringify(input.task.editPaths)}. Select any additional editable source files needed to fix missing behavior, plus read-only evidence. Candidate paths contain the current draft; other files contain original source. Do not edit, execute, or assume a failing test exists.`
          : 'This is read-only context discovery for reviewing the current candidate. Editable files contain the candidate, not the base version. Select candidate files as review anchors and read-only source windows needed to check the original task. Do not edit, execute, or assume a failing test exists.',
        ...input.publicRequirements,
      ], taskHints: 'exclude', maxTurns, maxPromptBytes, maxCompletionTokens, deadlineMs, reasoningEffort,
      maxResultBytes, maxSelectedBytes, caseSensitiveSearch, splitSelectionWindows, fitReadResults: true, includeCallBudget: true, fitTranscriptBudget: true, signal});
    signal?.throwIfAborted();
    const plan = createDiscoveryRepairPlan({selection: discovery.selection, files: source,
      sourceRevision: binding.baseRevision, readOnlyPaths, workerModel: model, reasoningEffort,
      maxSourceBytes, readOnlyContext: 'selected-windows'});
    const editPaths = expand ? [...new Set([...input.task.editPaths, ...plan.task.editPaths])]
      : input.task.editPaths;
    assert.ok(editPaths.length <= 8, 'review_plan_path_limit');
    const contextFiles = plan.contextFiles.filter(file => !editPaths.includes(file.path));
    let scope = {};
    if (expand) {
      const originals = editPaths.map(path => ({path, content: byPath.get(path)}));
      const files = editPaths.map(path => ({path, content: candidates.get(path) ?? byPath.get(path)}));
      const contextBytes = contextFiles.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0);
      assert.ok(Math.max(...[originals, files].map(files =>
        files.reduce((sum, file) => sum + Buffer.byteLength(file.content), 0))) + contextBytes <= maxSourceBytes,
      'review_plan_source_limit');
      scope = {task: {...input.task, editPaths}, originals, files,
        expandedPaths: editPaths.filter(path => !candidates.has(path)),
        expectedDigests: Object.fromEntries(originals.map(file => [file.path, hash(file.content)]))};
    }
    return freeze({...discovery, binding, contextFiles,
      contextDigests: Object.fromEntries(contextFiles.map(file => [file.path, hash(file.content)])), ...scope});
  } catch (error) {
    if (error instanceof Error) error.reviewContext = freeze({binding,
      ...(discovery ? {costMicros: discovery.costMicros, costBasis: discovery.costBasis,
        attempts: discovery.attempts, usageReceipts: discovery.usageReceipts, discovery: discovery.discovery} : {})});
    throw error;
  }
}
