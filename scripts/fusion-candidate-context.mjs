import assert from 'node:assert/strict';

export const MAX_REVIEW_CONTEXT_BYTES = 256 * 1024;

function filesByPath(files) {
  assert.ok(Array.isArray(files), 'candidate_files_required');
  const map = new Map();
  for (const file of files) {
    assert.ok(file && typeof file.path === 'string' && file.path && typeof file.content === 'string' && !map.has(file.path), 'invalid_candidate_file');
    map.set(file.path, file.content);
  }
  return map;
}

// Diagnostic prompt context only. Never replace the actual candidate artifacts.
export function compactCandidateContext(original, candidate) {
  if (candidate === null) return null;
  const before = filesByPath(original), after = filesByPath(candidate);
  assert.deepEqual([...before.keys()].sort(), [...after.keys()].sort(), 'candidate_path_mismatch');
  const edits = [];
  for (const [path, source] of after) {
    const old = before.get(path);
    if (old === source) continue;
    const a = [...old], b = [...source];
    let prefix = 0, suffix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
    edits.push({ path, offsetUtf16: a.slice(0, prefix).join('').length,
      search: a.slice(prefix, a.length - suffix).join(''), replace: b.slice(prefix, b.length - suffix).join('') });
  }
  const compact = { format: 'original-relative-edits-v1', edits };
  return Buffer.byteLength(JSON.stringify(compact)) < Buffer.byteLength(JSON.stringify(candidate))
    ? compact : structuredClone(candidate);
}

function lineWindow(source, offset, length, contextLines) {
  const lines = source.split('\n');
  const first = source.slice(0, offset).split('\n').length - 1;
  const last = source.slice(0, offset + length).split('\n').length - 1;
  const start = Math.max(0, first - contextLines), end = Math.min(lines.length, last + contextLines + 1);
  return {startLine: start + 1, endLine: end,
    numberedContent: lines.slice(start, end).map((line, index) => `${start + index + 1}|${line}`).join('\n')};
}

/** Complete changed-region context or an explicit abstention; never truncate it. */
export function boundedCandidateReviewContext(original, candidate, {maxBytes = 32768, contextLines = 3, contextMode = 'changed-regions'} = {}) {
  assert.ok(['changed-regions', 'prefer-full-after', 'full-after-only'].includes(contextMode), 'invalid_review_context_mode');
  assert.ok(Number.isSafeInteger(maxBytes) && maxBytes >= 512 && maxBytes <= MAX_REVIEW_CONTEXT_BYTES, 'invalid_review_context_limit');
  assert.ok(Number.isSafeInteger(contextLines) && contextLines >= 0 && contextLines <= 20, 'invalid_review_context_lines');
  const before = filesByPath(original), after = filesByPath(candidate);
  assert.ok(before.size > 0 && before.size <= 8, 'invalid_review_source_count');
  assert.deepEqual([...before.keys()].sort(), [...after.keys()].sort(), 'candidate_path_mismatch');
  assert.ok([...before.values(), ...after.values()].reduce((n, text) => n + Buffer.byteLength(text), 0) <= 4194304,
    'review_sources_too_large');
  const changedPaths = [...after.keys()].filter(path => before.get(path) !== after.get(path));
  const coverage = {scope: 'editable-candidate-only', kind: changedPaths.length ? 'all-changed-regions' : 'full-candidate', changedPaths,
    omittedUnchangedPaths: changedPaths.length ? [...after.keys()].filter(path => !changedPaths.includes(path)) : []};
  const compact = compactCandidateContext(original, candidate);
  const changes = compact.format === 'original-relative-edits-v1'
    ? new Map(compact.edits.map(edit => [edit.path, edit])) : null;
  const files = (changedPaths.length ? changedPaths : [...after.keys()]).map(path => {
    const old = before.get(path), current = after.get(path), edit = changes?.get(path);
    return {path, ...(changedPaths.length ? {before: edit
      ? lineWindow(old, edit.offsetUtf16, edit.search.length, contextLines)
      : lineWindow(old, 0, old.length, 0)} : {}),
    after: edit ? lineWindow(current, edit.offsetUtf16, edit.replace.length, contextLines)
      : lineWindow(current, 0, current.length, 0)};
  });
  let selection;
  if (contextMode === 'prefer-full-after' || contextMode === 'full-after-only') {
    const fullCoverage = {...coverage, kind: 'full-candidate', omittedUnchangedPaths: []};
    const fullContext = {format: 'candidate-review-numbered-windows-v1', coverage: fullCoverage,
      files: [...after].map(([path, content]) => {
        const beforeWindow = contextMode === 'full-after-only' ? undefined : files.find(file => file.path === path)?.before;
        return {path, ...(beforeWindow ? {before: beforeWindow} : {}), after: lineWindow(content, 0, content.length, 0)};
      })};
    const fullBytes = Buffer.byteLength(JSON.stringify(fullContext));
    selection = {requestedMode: contextMode, selectedMode: contextMode === 'full-after-only' ? 'full-after-only' : 'full-after'};
    if (fullBytes <= maxBytes) return {status: 'ready', context: fullContext, bytes: fullBytes, selection};
    if (contextMode === 'full-after-only') return {status: 'too-large', requiredBytes: fullBytes, maxBytes, coverage: fullCoverage, selection};
    selection = {...selection, selectedMode: 'changed-regions', fallbackReason: 'context-too-large'};
  }
  const context = {format: 'candidate-review-numbered-windows-v1', coverage, files};
  const bytes = Buffer.byteLength(JSON.stringify(context));
  return bytes <= maxBytes ? {status: 'ready', context, bytes, ...(selection ? {selection} : {})}
    : {status: 'too-large', requiredBytes: bytes, maxBytes, coverage, ...(selection ? {selection} : {})};
}
