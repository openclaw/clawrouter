import assert from 'node:assert/strict';
import { applyAnchoredEdits } from './fusion-anchored-edits.mjs';
import { hash, validateEdits } from './fusion-workloads.mjs';

const linesOf = text => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

export function createLineEditSchema(task) {
  assert.ok(Array.isArray(task?.editPaths) && task.editPaths.length > 0 && task.editPaths.length <= 8
    && task.editPaths.every(path => typeof path === 'string' && path.length > 0)
    && new Set(task.editPaths).size === task.editPaths.length, 'invalid_line_edit_paths');
  return { type: 'object', required: ['edits'], additionalProperties: false, properties: {
    edits: { type: 'array', maxItems: 8, items: {
      type: 'object', required: ['path', 'startLine', 'endLine', 'replace'], additionalProperties: false,
      properties: { path: { type: 'string', enum: [...task.editPaths] },
        startLine: { type: 'integer', minimum: 1 }, endLine: { type: 'integer', minimum: 1 },
        replace: { type: 'string', maxLength: 16000 } },
    } },
  } };
}

// Resolve inclusive line ranges against a caller-pinned original. Models need
// not reproduce source text; hash, overlap and payload guards still apply.
export function resolveLineEdits({ task, originals, expectedDigests, edits, preserveLineBoundaries = false }) {
  assert.equal(typeof preserveLineBoundaries, 'boolean', 'invalid_line_boundary_option');
  const snapshot = structuredClone({ task, originals, expectedDigests, edits });
  createLineEditSchema(snapshot.task);
  validateEdits(snapshot.task, snapshot.originals);
  assert.deepEqual(snapshot.originals.map(file => file.path).sort(), [...snapshot.task.editPaths].sort(), 'line_source_inventory');
  assert.ok(snapshot.expectedDigests && typeof snapshot.expectedDigests === 'object'
    && !Array.isArray(snapshot.expectedDigests), 'invalid_line_source_digests');
  assert.deepEqual(Object.keys(snapshot.expectedDigests).sort(), snapshot.originals.map(file => file.path).sort(), 'line_digest_inventory');
  const sources = new Map(snapshot.originals.map(file => {
    assert.equal(hash(file.content), snapshot.expectedDigests[file.path], 'line_source_digest_mismatch');
    return [file.path, linesOf(file.content)];
  }));
  assert.ok(Array.isArray(snapshot.edits) && snapshot.edits.length <= 8, 'invalid_line_edits');
  const completedLineEndings = [];
  const anchored = snapshot.edits.map((edit, index) => {
    assert.ok(edit && typeof edit === 'object' && !Array.isArray(edit), 'invalid_line_edit');
    assert.deepEqual(Object.keys(edit).sort(), ['endLine', 'path', 'replace', 'startLine'], 'invalid_line_edit_keys');
    const lines = sources.get(edit.path);
    assert.ok(lines && Number.isSafeInteger(edit.startLine) && Number.isSafeInteger(edit.endLine)
      && edit.startLine >= 1 && edit.endLine >= edit.startLine && edit.endLine <= lines.length, 'invalid_line_range');
    assert.ok(typeof edit.replace === 'string' && edit.replace.length <= 16000, 'invalid_line_replacement');
    let replace = edit.replace;
    const followingEdited = snapshot.edits.some(other => other?.path === edit.path
      && Number.isSafeInteger(other.startLine) && Number.isSafeInteger(other.endLine)
      && other.startLine <= edit.endLine + 1 && other.endLine >= edit.endLine + 1);
    // A whole-line replacement before untouched source must leave a boundary.
    // Empty replacements delete lines; EOF replacements retain their exact bytes.
    if (preserveLineBoundaries && edit.endLine < lines.length && !followingEdited && replace && !replace.endsWith('\n')) {
      const ending = lines[edit.endLine - 1].endsWith('\r\n') && !replace.endsWith('\r') ? '\r\n' : '\n';
      replace += ending;
      completedLineEndings.push(index);
    }
    return { path: edit.path, startLine: edit.startLine,
      search: lines.slice(edit.startLine - 1, edit.endLine).join(''), replace };
  });
  const files = anchored.length
    ? applyAnchoredEdits(snapshot.task, snapshot.originals, snapshot.expectedDigests, anchored)
    : snapshot.originals;
  return { edits: anchored, files, completedLineEndings };
}
