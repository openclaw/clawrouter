import assert from 'node:assert/strict';
import test from 'node:test';
import { createLineEditSchema, resolveLineEdits } from '../scripts/fusion-line-edits.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const input = (content = 'first\n\tvar ready bool\nlast') => ({ task: { editPaths: ['source.go'] },
  originals: [{ path: 'source.go', content }], expectedDigests: { 'source.go': hash(content) } });
const edit = changes => ({ path: 'source.go', startLine: 2, endLine: 2, replace: '\tvar ready = true\n', ...changes });

test('models supply ranges and replacements without retyping indented original source', () => {
  const original = input(), edits = [edit()], before = structuredClone({ original, edits });
  const result = resolveLineEdits({ ...original, edits });
  assert.equal(result.edits[0].search, '\tvar ready bool\n');
  assert.equal(result.files[0].content, 'first\n\tvar ready = true\nlast');
  assert.deepEqual({ original, edits }, before);
  const schema = createLineEditSchema(original.task);
  assert.equal(schema.properties.edits.items.properties.search, undefined);
  assert.deepEqual(schema.properties.edits.items.properties.path.enum, ['source.go']);
});

test('ranges preserve CRLF, Unicode and the final unterminated line exactly', () => {
  const result = resolveLineEdits({ ...input('日本語\r\n\tβ bool\r\nlast'),
    edits: [edit({ replace: '\tβ = true\r\n' }), edit({ startLine: 3, endLine: 3, replace: '終' })] });
  assert.equal(result.edits[0].search, '\tβ bool\r\n');
  assert.equal(result.edits[1].search, 'last');
  assert.equal(result.files[0].content, '日本語\r\n\tβ = true\r\n終');
});

test('all disjoint ranges use the original coordinates and can delete complete lines', () => {
  const result = resolveLineEdits({ ...input('one\ntwo\nthree\nfour\n'), edits: [
    edit({ startLine: 1, endLine: 2, replace: '' }), edit({ startLine: 4, endLine: 4, replace: 'last\n' }),
  ] });
  assert.equal(result.files[0].content, 'three\nlast\n');
});

test('stale hashes, source inventory mismatches and escaping paths are rejected', () => {
  assert.throws(() => resolveLineEdits({ ...input(), expectedDigests: { 'source.go': '0'.repeat(64) }, edits: [edit()] }), /digest_mismatch/);
  assert.throws(() => resolveLineEdits({ ...input(), expectedDigests: {}, edits: [edit()] }), /digest_inventory/);
  assert.throws(() => resolveLineEdits({ ...input(), task: { editPaths: ['source.go', 'missing.go'] }, edits: [] }), /source_inventory/);
  assert.throws(() => resolveLineEdits({ ...input(), edits: [edit({ path: '../other.go' })] }), /line_range/);
});

test('invalid ranges and extra model fields fail without modifying source', () => {
  const original = input();
  for (const changes of [{ startLine: 0 }, { startLine: 2.5 }, { endLine: 1 }, { endLine: 4 },
    { startLine: Infinity }, { replace: null }, { search: 'model-supplied source' }]) {
    assert.throws(() => resolveLineEdits({ ...original, edits: [edit(changes)] }));
  }
  assert.equal(original.originals[0].content, 'first\n\tvar ready bool\nlast');
});

test('overlaps and the existing expanded payload bounds remain enforced', () => {
  assert.throws(() => resolveLineEdits({ ...input(), edits: [edit(), edit()] }), /overlapping_anchored_edits/);
  assert.throws(() => resolveLineEdits({ ...input('x'.repeat(16001)),
    edits: [edit({ startLine: 1, endLine: 1 })] }), /invalid_anchored_edit_text/);
  assert.throws(() => resolveLineEdits({ ...input(), edits: Array.from({ length: 9 }, () => edit()) }), /invalid_line_edits/);
});

test('empty edits validate the complete source pin and return an independent snapshot', () => {
  const original = input('');
  const result = resolveLineEdits({ ...original, edits: [] });
  result.files[0].content = 'changed';
  assert.equal(original.originals[0].content, '');
  assert.throws(() => resolveLineEdits({ ...original, edits: [edit({ startLine: 1, endLine: 1 })] }), /line_range/);
});

test('optional boundary completion keeps the following statement on its own line', () => {
  const original = input('first\n\tbroken\n\tnext()\n'), edits = [edit({ replace: '\tfixed()' })];
  const exact = resolveLineEdits({ ...original, edits });
  assert.equal(exact.files[0].content, 'first\n\tfixed()\tnext()\n');
  assert.deepEqual(exact.completedLineEndings, []);
  const completed = resolveLineEdits({ ...original, edits, preserveLineBoundaries: true });
  assert.equal(completed.files[0].content, 'first\n\tfixed()\n\tnext()\n');
  assert.deepEqual(completed.completedLineEndings, [0]);
  assert.equal(edits[0].replace, '\tfixed()');
});

test('boundary completion follows source CRLF and leaves deletion, EOF and complete endings alone', () => {
  for (const replace of ['fixed', 'fixed\r']) {
    const result = resolveLineEdits({ ...input('first\r\nbroken\r\nlast'),
      edits: [edit({ replace })], preserveLineBoundaries: true });
    assert.equal(result.files[0].content, 'first\r\nfixed\r\nlast');
  }
  for (const [replace, expected] of [['', 'first\nlast'], ['fixed\n', 'first\nfixed\nlast']]) {
    const result = resolveLineEdits({ ...input('first\nbroken\nlast'),
      edits: [edit({ replace })], preserveLineBoundaries: true });
    assert.equal(result.files[0].content, expected);
    assert.deepEqual(result.completedLineEndings, []);
  }
  const eof = resolveLineEdits({ ...input('first\nlast\n'),
    edits: [edit({ replace: 'final' })], preserveLineBoundaries: true });
  assert.equal(eof.files[0].content, 'first\nfinal');
  assert.deepEqual(eof.completedLineEndings, []);
});

test('completed endings must still fit the original edit limits', () => {
  assert.throws(() => resolveLineEdits({ ...input(), preserveLineBoundaries: 'true', edits: [] }), /boundary_option/);
  assert.throws(() => resolveLineEdits({ ...input(), preserveLineBoundaries: true,
    edits: [edit({ replace: 'x'.repeat(16000) })] }), /invalid_anchored_edit_text/);
});

test('boundary completion leaves joins between adjacent edited ranges to the caller', () => {
  for (const replace of ['tail', '']) {
    const result = resolveLineEdits({ ...input('first\nbroken\nlast\n'), preserveLineBoundaries: true,
      edits: [edit({ replace: 'fixed' }), edit({ startLine: 3, endLine: 3, replace })] });
    assert.equal(result.files[0].content, 'first\nfixed' + replace);
    assert.deepEqual(result.completedLineEndings, []);
  }
});
