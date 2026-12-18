import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {applyAnchoredEdits} from '../../../../scripts/fusion-anchored-edits.mjs';

export const digest = text => createHash('sha256').update(text).digest('hex');

export function applyPatch(originals, patch, addedPath) {
  assert.ok(Array.isArray(patch.edits) && patch.edits.length <= 8);
  assert.equal(typeof patch.createdSource, 'string');
  assert.ok(Buffer.byteLength(patch.createdSource) <= 16000);
  const files = Object.entries(originals).map(([path, content]) => ({path, content}));
  const hashes = Object.fromEntries(files.map(file => [file.path, digest(file.content)]));
  const updated = patch.edits.length ? applyAnchoredEdits({editPaths: Object.keys(originals)}, files,
    hashes, patch.edits, {relocateUniqueSearch: true}) : files;
  const result = Object.fromEntries(updated.map(file => [file.path, file.content]));
  if (addedPath && patch.createdSource) result[addedPath] = patch.createdSource;
  else assert.equal(patch.createdSource, '');
  return result;
}
