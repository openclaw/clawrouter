import assert from 'node:assert/strict';
import {applyAnchoredEdits} from './fusion-anchored-edits.mjs';
import {hash} from './fusion-workloads.mjs';

export function rebaseRepairedSource({path, original, repaired}) {
  assert.ok(typeof path === 'string' && path.length > 0 && path.length <= 512
    && !/^[A-Za-z]:/.test(path) && !/[\\\0\r\n]/.test(path)
    && path.split('/').every(part => part && part !== '.' && part !== '..'), 'invalid_repair_source');
  assert.ok(typeof original === 'string' && typeof repaired === 'string'
    && Buffer.byteLength(original) <= 256 * 1024 && Buffer.byteLength(repaired) <= 256 * 1024, 'invalid_repair_source');
  if (original === repaired) return [];
  assert.ok(original.length > 0, 'invalid_repair_source');
  const before = original.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const after = repaired.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let start = 0, oldEnd = before.length, newEnd = after.length;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd--; }
  if (start === oldEnd) {
    if (start > 0) start--;
    else { oldEnd++; newEnd++; }
  }
  const edits = [{path, startLine: start + 1, search: before.slice(start, oldEnd).join(''), replace: after.slice(start, newEnd).join('')}];
  const applied = applyAnchoredEdits({editPaths: [path]}, [{path, content: original}], {[path]: hash(original)}, edits);
  assert.equal(applied[0].content, repaired, 'invalid_repair_rebase');
  return edits;
}
