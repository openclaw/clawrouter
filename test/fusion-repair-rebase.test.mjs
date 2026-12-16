import assert from 'node:assert/strict';
import test from 'node:test';
import {rebaseRepairedSource} from '../scripts/fusion-repair-rebase.mjs';
import {applyAnchoredEdits} from '../scripts/fusion-anchored-edits.mjs';
import {hash} from '../scripts/fusion-workloads.mjs';

for (const [name, original, repaired] of [
  ['insert at start', 'tail\n', 'head\ntail\n'],
  ['insert in middle', 'head\ntail\n', 'head\nnew\ntail\n'],
  ['append', 'head\n', 'head\ntail\n'],
  ['delete', 'head\nbad\ntail\n', 'head\ntail\n'],
  ['delete all', 'head\n', ''],
  ['unicode CRLF', 'α\r\nbad\r\n尾\r\n', 'α\r\n好\r\n尾\r\n'],
  ['missing final newline', 'before\nbad', 'before\nfixed'],
]) test(`rebased repair preserves exact bytes: ${name}`, () => {
  const edits = rebaseRepairedSource({path: 'value.txt', original, repaired});
  assert.equal(edits.length, 1);
  assert.equal(applyAnchoredEdits({editPaths: ['value.txt']}, [{path: 'value.txt', content: original}], {'value.txt': hash(original)}, edits)[0].content, repaired);
});

test('unchanged files need no edit and a small tail repair avoids a large prefix', () => {
  assert.deepEqual(rebaseRepairedSource({path: 'value.txt', original: 'same', repaired: 'same'}), []);
  const prefix = 'x'.repeat(50000) + '\n';
  const edits = rebaseRepairedSource({path: 'value.txt', original: prefix + 'bad\n', repaired: prefix + 'fixed\n'});
  assert.deepEqual(edits, [{path: 'value.txt', startLine: 2, search: 'bad\n', replace: 'fixed\n'}]);
});

test('unrepresentable and out-of-contract repairs reject before composition', () => {
  assert.throws(() => rebaseRepairedSource({path: '../value', original: 'a', repaired: 'b'}), /invalid_repair_source/);
  assert.throws(() => rebaseRepairedSource({path: 'value', original: '', repaired: 'a'}), /invalid_repair_source/);
  assert.throws(() => rebaseRepairedSource({path: 'value', original: 'a'.repeat(25000), repaired: 'b'.repeat(25000)}), /invalid_anchored_edit_text/);
});
