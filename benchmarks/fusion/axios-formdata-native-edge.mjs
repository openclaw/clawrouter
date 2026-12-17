import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {default: utils} = await import(pathToFileURL(path.join(process.env.FUSION_SOURCE_ROOT, 'lib/utils.js')));
test('native FormData retains recognition when append is shadowed', () => {
  const value = new FormData(); value.append('name', 'value'); value.append = undefined;
  assert.equal(value instanceof FormData, true);
  assert.equal(Boolean(utils.isFormData(value)), true);
});
