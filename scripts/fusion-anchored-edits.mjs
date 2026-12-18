// Opt-in edits against a frozen source inventory. Callers still verify the result.
import assert from 'node:assert/strict';
import { hash, validateEdits } from './fusion-workloads.mjs';

export const anchoredSourceLines = text => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const linesOf = anchoredSourceLines;

function validLineHint(startLine, count, relocateUniqueSearch) {
  assert.ok(Number.isSafeInteger(startLine) && startLine >= 1 &&
    (startLine <= count || relocateUniqueSearch), 'invalid_source_anchor');
  return startLine <= count;
}

export function anchoredSources(task, files, { windows } = {}) {
  validateEdits(task, files);
  if (windows !== undefined) {
    assert.ok(windows && typeof windows === 'object' && !Array.isArray(windows), 'invalid_source_windows');
    assert.ok(Object.getPrototypeOf(windows) === Object.prototype || Object.getPrototypeOf(windows) === null,
      'invalid_source_windows');
    assert.ok(Object.keys(windows).every(path => files.some(file => file.path === path)), 'unknown_source_window_path');
  }
  return files.map(({ path, content }) => {
    const lines = linesOf(content);
    const original = { path, sha256: hash(content) };
    if (windows === undefined || !Object.hasOwn(windows, path)) {
      return { ...original, content: lines.map((line, index) => `${index + 1}|${line}`).join('') };
    }
    const selected = windows[path];
    assert.ok(Array.isArray(selected) && selected.length > 0 && selected.length <= lines.length, 'invalid_source_windows');
    let previousEnd = 0;
    for (const range of selected) {
      assert.ok(range && typeof range === 'object' && !Array.isArray(range), 'invalid_source_window');
      assert.deepEqual(Object.keys(range).sort(), ['endLine', 'startLine'], 'invalid_source_window');
      assert.ok(Number.isSafeInteger(range.startLine) && Number.isSafeInteger(range.endLine)
        && range.startLine > previousEnd && range.endLine >= range.startLine && range.endLine <= lines.length,
      'invalid_source_window');
      previousEnd = range.endLine;
    }
    return { ...original, lineCount: lines.length, windows: selected.map(range => ({ ...range })),
      content: selected.map(range => lines.slice(range.startLine - 1, range.endLine)
        .map((line, index) => `${range.startLine + index}|${line}`).join('')).join('') };
  });
}

export function createAnchoredEditSchema(task) {
  assert.ok(Array.isArray(task.editPaths) && task.editPaths.length > 0);
  return { type: 'object', required: ['edits'], additionalProperties: false, properties: {
    edits: { type: 'array', minItems: 1, maxItems: 8, items: {
      type: 'object', required: ['path', 'startLine', 'search', 'replace'], additionalProperties: false,
      properties: { path: { type: 'string', enum: [...task.editPaths] },
        startLine: { type: 'integer', minimum: 1 },
        search: { type: 'string', minLength: 1, maxLength: 16000 },
        replace: { type: 'string', maxLength: 16000 } },
    } },
  } };
}

export function applyAnchoredEdits(task, files, expectedDigests, edits, { relocateUniqueSearch = false } = {}) {
  assert.equal(typeof relocateUniqueSearch, 'boolean', 'invalid_anchor_relocation_option');
  validateEdits(task, files);
  assert.ok(expectedDigests && typeof expectedDigests === 'object' && !Array.isArray(expectedDigests), 'invalid_source_digests');
  assert.deepEqual(Object.keys(expectedDigests).sort(), files.map(file => file.path).sort(), 'source_digest_inventory');
  assert.ok(Array.isArray(edits) && edits.length >= 1 && edits.length <= 8, 'invalid_anchored_edits');
  const originals = new Map(files.map(file => {
    assert.equal(hash(file.content), expectedDigests[file.path], 'source_digest_mismatch');
    let offset = 0;
    const starts = linesOf(file.content).map(line => { const start = offset; offset += line.length; return start; });
    return [file.path, { content: file.content, starts }];
  }));
  const grouped = new Map();
  for (const edit of edits) {
    assert.ok(edit && typeof edit === 'object' && !Array.isArray(edit), 'invalid_anchored_edit');
    assert.deepEqual(Object.keys(edit).sort(), ['path', 'replace', 'search', 'startLine'], 'invalid_anchored_edit_keys');
    assert.ok(typeof edit.search === 'string' && edit.search.length > 0 && edit.search.length <= 16000
      && typeof edit.replace === 'string' && edit.replace.length <= 16000, 'invalid_anchored_edit_text');
    const original = originals.get(edit.path);
    assert.ok(original, 'invalid_source_anchor');
    const inRange = validLineHint(edit.startLine, original.starts.length, relocateUniqueSearch);
    let start = original.starts[edit.startLine - 1];
    if (!inRange || (relocateUniqueSearch && !original.content.startsWith(edit.search, start))) {
      const found = original.content.indexOf(edit.search);
      assert.ok(found >= 0 && original.content.indexOf(edit.search, found + 1) < 0
        && (found === 0 || original.content[found - 1] === '\n'), 'source_anchor_not_unique');
      start = found;
    }
    const end = start + edit.search.length;
    assert.equal(original.content.slice(start, end), edit.search, 'source_anchor_mismatch');
    const group = grouped.get(edit.path) ?? [];
    group.push({ start, end, replace: edit.replace }); grouped.set(edit.path, group);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(edits)) <= 48000, 'edit_payload_too_large');
  // All coordinates refer to the original, never the output of an earlier edit.
  for (const group of grouped.values()) {
    group.sort((a, b) => a.start - b.start);
    for (let i = 1; i < group.length; i++) assert.ok(group[i - 1].end <= group[i].start, 'overlapping_anchored_edits');
  }
  return validateEdits(task, files.map(file => {
    let content = file.content;
    for (const edit of [...(grouped.get(file.path) ?? [])].reverse()) {
      content = content.slice(0, edit.start) + edit.replace + content.slice(edit.end);
    }
    return { path: file.path, content };
  }));
}

/** Remove copied display labels only when the remaining search matches its frozen source position. */
export function recoverAnchoredSearchLabels({ task, originals, expectedDigests, edits, relocateUniqueSearch = false }) {
  assert.equal(typeof relocateUniqueSearch, 'boolean', 'invalid_anchor_relocation_option');
  validateEdits(task, originals);
  assert.ok(expectedDigests && typeof expectedDigests === 'object' && !Array.isArray(expectedDigests), 'invalid_source_digests');
  assert.deepEqual(Object.keys(expectedDigests).sort(), originals.map(file => file.path).sort(), 'source_digest_inventory');
  for (const file of originals) assert.equal(hash(file.content), expectedDigests[file.path], 'source_digest_mismatch');
  assert.ok(Array.isArray(edits) && edits.length >= 1 && edits.length <= 8, 'invalid_anchored_edits');
  assert.ok(Buffer.byteLength(JSON.stringify(edits)) <= 48000, 'edit_payload_too_large');
  const normalized = structuredClone(edits), recoveredSearchLabels = [];
  for (const [index, edit] of normalized.entries()) {
    assert.ok(edit && typeof edit === 'object' && !Array.isArray(edit), 'invalid_anchored_edit');
    assert.deepEqual(Object.keys(edit).sort(), ['path', 'replace', 'search', 'startLine'], 'invalid_anchored_edit_keys');
    assert.ok(typeof edit.search === 'string' && edit.search.length > 0 && edit.search.length <= 16000
      && typeof edit.replace === 'string' && edit.replace.length <= 16000, 'invalid_anchored_edit_text');
    const file = originals.find(file => file.path === edit.path);
    const lines = file && linesOf(file.content);
    assert.ok(lines, 'invalid_source_anchor');
    if (!validLineHint(edit.startLine, lines.length, relocateUniqueSearch)) continue;
    const start = lines.slice(0, edit.startLine - 1).join('').length;
    if (file.content.slice(start, start + edit.search.length) === edit.search) continue;
    const searched = linesOf(edit.search), stripped = [];
    for (const [offset, line] of searched.entries()) {
      const prefix = `${edit.startLine + offset}|`;
      if (!line.startsWith(prefix)) break;
      stripped.push(line.slice(prefix.length));
    }
    if (stripped.length !== searched.length) continue;
    let search = stripped.join('');
    if (!search || file.content.slice(start, start + search.length) !== search) {
      // A copied display label may include one separator space before the source.
      search = stripped.map(line => line.startsWith(' ') ? line.slice(1) : line).join('');
      if (!search || file.content.slice(start, start + search.length) !== search) continue;
    }
    edit.search = search;
    recoveredSearchLabels.push(index);
  }
  return { edits: normalized, recoveredSearchLabels };
}

export function completeAnchoredIndentation({ task, originals, expectedDigests, edits, relocateUniqueSearch = false,
  allowPartialIndentation = false }) {
  assert.equal(typeof relocateUniqueSearch, 'boolean', 'invalid_anchor_relocation_option');
  assert.equal(typeof allowPartialIndentation, 'boolean', 'invalid_partial_indentation_option');
  validateEdits(task, originals);
  assert.ok(Array.isArray(edits) && edits.length >= 1 && edits.length <= 8, 'invalid_anchored_edits');
  const normalized = structuredClone(edits), completed = [];
  for (const [index, edit] of normalized.entries()) {
    assert.ok(edit && typeof edit === 'object' && !Array.isArray(edit), 'invalid_anchored_edit');
    const file = originals.find(file => file.path === edit.path);
    assert.ok(file && typeof edit.search === 'string' && typeof edit.replace === 'string', 'invalid_anchored_edit_text');
    const lines = linesOf(file.content);
    if (!validLineHint(edit.startLine, lines.length, relocateUniqueSearch)) continue;
    const start = lines.slice(0, edit.startLine - 1).join('').length;
    if (file.content.slice(start, start + edit.search.length) === edit.search) continue;
    const indentation = lines[edit.startLine - 1].match(/^[\t ]*/)[0];
    const supplied = edit.search.match(/^[\t ]*/)[0];
    if (!indentation || supplied && !allowPartialIndentation
      || supplied.length >= indentation.length || !indentation.endsWith(supplied)
      || supplied && !edit.search.slice(supplied.length).trim()) continue;
    const missing = indentation.slice(0, indentation.length - supplied.length);
    if (file.content.slice(start, start + missing.length + edit.search.length) !== missing + edit.search) continue;
    edit.search = missing + edit.search;
    if (edit.replace) edit.replace = missing + edit.replace;
    completed.push(index);
  }
  applyAnchoredEdits(task, originals, expectedDigests, normalized, { relocateUniqueSearch });
  return { edits: normalized, completedLineIndentations: completed };
}
