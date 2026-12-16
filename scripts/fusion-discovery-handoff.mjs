import assert from 'node:assert/strict';
import {SourceDiscovery} from './fusion-source-discovery.mjs';
import {anchoredSourceLines} from './fusion-anchored-edits.mjs';
import {validateEdits} from './fusion-workloads.mjs';

const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};

/** Revalidate a frozen discovery selection against the caller's base snapshot
 * and policy before materializing the existing scoped-repair interface. */
export function createDiscoveryRepairPlan({selection, files, sourceRevision, readOnlyPaths = [],
  workerModel, reasoningEffort = 'low', maxSourceBytes = 65536}) {
  assert.ok(typeof workerModel === 'string' && /^[A-Za-z0-9_.:-]+\/[A-Za-z0-9_./:-]+$/.test(workerModel)
    && ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(reasoningEffort)
    && Number.isSafeInteger(maxSourceBytes) && maxSourceBytes >= 1024 && maxSourceBytes <= 524288,
  'invalid_discovery_handoff');
  assert.ok(Array.isArray(files), 'invalid_discovery_handoff');
  const snapshot = structuredClone(files).map(file => ({path: file?.path, content: file?.content}));
  const selected = structuredClone(selection);
  const discovery = new SourceDiscovery({files: snapshot, sourceRevision, readOnlyPaths,
    maxResultBytes: 65536, maxSelectedBytes: 262144});
  assert.ok(selected && Array.isArray(selected.sourceWindows) && selected.sourceWindows.length > 0,
    'invalid_discovery_handoff');
  const byPath = new Map(snapshot.map(file => [file.path, file]));
  const selectors = selected.sourceWindows.map(window => {
    assert.ok(window && byPath.has(window.path) && Number.isSafeInteger(window.startLine)
      && Number.isSafeInteger(window.endLine), 'invalid_discovery_handoff');
    const lines = anchoredSourceLines(byPath.get(window.path).content).length;
    return window.startLine === 1 && window.endLine === lines ? window.path
      : `${window.path}:${window.startLine}-${window.endLine}`;
  });
  const verified = discovery.execute({action: 'select', editPaths: selected.editPaths,
    readOnlyPaths: selected.readOnlyPaths, selectors});
  assert.deepEqual(selected, verified, 'discovery_handoff_mismatch');
  const paths = [...verified.editPaths, ...verified.readOnlyPaths];
  // The scoped runner sends read-only files and fallback originals in full.
  // Bound those actual inputs, not just the displayed discovery windows.
  assert.ok(paths.reduce((sum, path) => sum + Buffer.byteLength(byPath.get(path).content), 0) <= maxSourceBytes,
    'discovery_handoff_source_limit');
  const originals = verified.editPaths.map(path => ({...byPath.get(path)}));
  validateEdits({editPaths: verified.editPaths}, originals);
  return freeze({
    task: {editPaths: [...verified.editPaths]},
    originals,
    contextFiles: verified.readOnlyPaths.map(path => ({...byPath.get(path)})),
    expectedDigests: Object.fromEntries(verified.editPaths.map(path => [path, verified.sourceHashes[path]])),
    workers: verified.editPaths.map((path, index) => ({id: `discovered-${index + 1}`, path, model: workerModel,
      reasoningEffort, readOnlyPaths: paths.filter(other => other !== path),
      sourceWindows: verified.sourceWindows.filter(window => window.path === path)
        .map(({startLine, endLine}) => ({startLine, endLine})).sort((a, b) => a.startLine - b.startLine)})),
    binding: {sourceRevision: verified.sourceRevision, sourceManifestSha256: verified.sourceManifestSha256,
      sourcePolicySha256: verified.sourcePolicySha256},
  });
}
