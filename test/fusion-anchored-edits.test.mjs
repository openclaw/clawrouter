import assert from 'node:assert/strict';
import test from 'node:test';
import { anchoredSources, applyAnchoredEdits, createAnchoredEditSchema, completeAnchoredIndentation, recoverAnchoredSearchLabels } from '../scripts/fusion-anchored-edits.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const task = { editPaths: ['src/a.js', 'src/b.js'] };
const files = [{ path: 'src/a.js', content: 'same();\nkeep();\nsame();\n' }, { path: 'src/b.js', content: 'unchanged();\n' }];
const digests = source => Object.fromEntries(source.map(file => [file.path, hash(file.content)]));
const edit = (startLine, search, replace = 'fixed();\n') => ({ path: 'src/a.js', startLine, search, replace });

test('recovers exact consecutive search labels without altering replacement or input bytes', () => {
  const source = [{ path: 'src/a.js', content: '\talpha();\r\nβ();\r\nend();' }];
  const edits = [edit(1, '1|\talpha();\r\n2|β();\r\n', '1|literal replacement\r\n')];
  const before = structuredClone(edits);
  const recovered = recoverAnchoredSearchLabels({ task, originals: source, expectedDigests: digests(source), edits });
  assert.deepEqual(recovered.recoveredSearchLabels, [0]);
  assert.equal(recovered.edits[0].search, '\talpha();\r\nβ();\r\n');
  assert.equal(recovered.edits[0].replace, before[0].replace);
  assert.deepEqual(edits, before);
  assert.equal(applyAnchoredEdits(task, source, digests(source), recovered.edits)[0].content,
    '1|literal replacement\r\nend();');
});

test('retains literal label-shaped source and removes only one verified display layer', () => {
  const source = [{ path: 'src/a.js', content: '1|literal\nlast' }];
  for (const [search, recoveredCount] of [['1|literal\n', 0], ['1|1|literal\n', 1]]) {
    const recovered = recoverAnchoredSearchLabels({ task, originals: source, expectedDigests: digests(source),
      edits: [edit(1, search)] });
    assert.equal(recovered.recoveredSearchLabels.length, recoveredCount);
    assert.equal(recovered.edits[0].search, '1|literal\n');
  }
  const last = recoverAnchoredSearchLabels({ task, originals: source, expectedDigests: digests(source),
    edits: [edit(2, '2|last')] });
  assert.equal(last.edits[0].search, 'last');
});

test('does not guess at wrong labels, omitted lines, extra whitespace or changed source text', () => {
  for (const search of ['1|keep();\n', '02|keep();\n', '2|  keep();\n', '2|changed();\n',
    '2|keep();\n4|same();\n', '2|keep();\nsame();\n', '2|']) {
    const edits = [edit(2, search)];
    const recovered = recoverAnchoredSearchLabels({ task, originals: files, expectedDigests: digests(files), edits });
    assert.deepEqual(recovered.edits, edits);
    assert.deepEqual(recovered.recoveredSearchLabels, []);
    assert.throws(() => applyAnchoredEdits(task, files, digests(files), recovered.edits), /source_anchor_mismatch/);
  }
});

test('recovers one label separator space only when the frozen source matches', () => {
  const source = [{path: 'src/a.js', content: '\talpha();\r\n β();\r\n\nend();'}];
  const edits = [edit(1, '1| \talpha();\r\n2|  β();\r\n3| \n', 'replacement\n')];
  const before = structuredClone(edits);
  const result = recoverAnchoredSearchLabels({task, originals: source, expectedDigests: digests(source), edits});
  assert.deepEqual(result.recoveredSearchLabels, [0]);
  assert.equal(result.edits[0].search, '\talpha();\r\n β();\r\n\n');
  assert.equal(result.edits[0].replace, 'replacement\n');
  assert.deepEqual(edits, before);
  assert.equal(applyAnchoredEdits(task, source, digests(source), result.edits)[0].content, 'replacement\nend();');
});

test('prefers exact source whitespace and preserves literal labels with spaces', () => {
  for (const [content, search, expected, count] of [
    ['  value\n', '1|  value\n', '  value\n', 1],
    ['1| value\n', '1| value\n', '1| value\n', 0],
    ['1| value\n', '1| 1| value\n', '1| value\n', 1],
  ]) {
    const source = [{path: 'src/a.js', content}];
    const result = recoverAnchoredSearchLabels({task, originals: source, expectedDigests: digests(source), edits: [edit(1, search)]});
    assert.equal(result.edits[0].search, expected);
    assert.equal(result.recoveredSearchLabels.length, count);
  }
});

test('label recovery retains source ownership, digest and raw payload limits', () => {
  const recover = edits => recoverAnchoredSearchLabels({ task, originals: files, expectedDigests: digests(files), edits });
  assert.throws(() => recoverAnchoredSearchLabels({ task, originals: files,
    expectedDigests: { ...digests(files), 'src/a.js': hash('stale') }, edits: [edit(1, '1|same();\n')] }), /source_digest_mismatch/);
  for (const edits of [[{ ...edit(1, '1|same();\n'), path: 'foreign.js' }], [{ ...edit(1, '1|same();\n'), extra: true }],
    [edit(1, '1|' + 'a'.repeat(15999))]]) assert.throws(() => recover(edits));
  assert.throws(() => recover(Array.from({length: 3}, () => edit(1, '1|same();\n', '😀'.repeat(4000)))), /edit_payload_too_large/);
  const recovered = recover([edit(1, '1|same();\n'), edit(1, '1|same();\n')]);
  assert.throws(() => applyAnchoredEdits(task, files, digests(files), recovered.edits), /overlapping_anchored_edits/);
});

test('source windows retain full-source digests and absolute edit anchors', () => {
  const windows = { 'src/a.js': [{ startLine: 1, endLine: 1 }, { startLine: 3, endLine: 3 }] };
  const before = structuredClone(windows);
  const projected = anchoredSources(task, files, { windows });
  assert.deepEqual(projected[0], { path: 'src/a.js', sha256: hash(files[0].content), lineCount: 3,
    windows: windows['src/a.js'], content: '1|same();\n3|same();\n' });
  assert.deepEqual(projected[1], anchoredSources(task, files)[1]);
  const result = applyAnchoredEdits(task, files, digests(files), [edit(3, 'same();\n')]);
  assert.equal(result[0].content, 'same();\nkeep();\nfixed();\n');
  assert.deepEqual(windows, before);
  assert.deepEqual(files[0].content, 'same();\nkeep();\nsame();\n');
});

test('source windows preserve unicode, CRLF and an unterminated final line', () => {
  const source = [{ path: 'src/a.js', content: '😀();\r\nhidden();\r\nlast();' }];
  const [projected] = anchoredSources(task, source, { windows: { 'src/a.js': [
    { startLine: 1, endLine: 1 }, { startLine: 3, endLine: 3 },
  ] } });
  assert.equal(projected.content, '1|😀();\r\n3|last();');
  assert.equal(projected.sha256, hash(source[0].content));
  assert.equal(projected.lineCount, 3);
});

test('source windows reject unknown paths and invalid or overlapping ranges', () => {
  for (const windows of [null, [], new Map(), { 'missing.js': [{ startLine: 1, endLine: 1 }] }, { 'src/a.js': [] }]) {
    assert.throws(() => anchoredSources(task, files, { windows }));
  }
  for (const ranges of [[null], [{ startLine: 0, endLine: 1 }], [{ startLine: 1, endLine: 4 }],
    [{ startLine: 2, endLine: 1 }], [{ startLine: 1.5, endLine: 2 }], [{ startLine: 1, endLine: Infinity }],
    [{ startLine: 1, endLine: 1, extra: true }], [{ startLine: 2, endLine: 2 }, { startLine: 1, endLine: 1 }],
    [{ startLine: 1, endLine: 2 }, { startLine: 2, endLine: 3 }]]) {
    assert.throws(() => anchoredSources(task, files, { windows: { 'src/a.js': ranges } }), /invalid_source_window/);
  }
});

test('window digests still reject changes outside the displayed lines', () => {
  const [projected] = anchoredSources(task, [files[0]], { windows: { 'src/a.js': [{ startLine: 3, endLine: 3 }] } });
  const changed = [{ ...files[0], content: files[0].content.replace('keep();', 'changed();') }];
  assert.throws(() => applyAnchoredEdits(task, changed, { 'src/a.js': projected.sha256 }, [edit(3, 'same();\n')]),
    /source_digest_mismatch/);
});

test('anchors distinguish identical snippets without changing other files', () => {
  const result = applyAnchoredEdits(task, files, digests(files), [edit(3, 'same();\n')]);
  assert.equal(result[0].content, 'same();\nkeep();\nfixed();\n');
  assert.deepEqual(result[1], files[1]);
  assert.equal(files[0].content, 'same();\nkeep();\nsame();\n');
  assert.deepEqual(anchoredSources(task, files)[0], { path: 'src/a.js', sha256: hash(files[0].content),
    content: '1|same();\n2|keep();\n3|same();\n' });
});

test('adjacent edits use frozen positions even when a replacement changes line count', () => {
  const result = applyAnchoredEdits(task, files, digests(files), [edit(2, 'keep();\n', ''), edit(1, 'same();\n', 'one();\ntwo();\n')]);
  assert.equal(result[0].content, 'one();\ntwo();\nsame();\n');
});

test('preserves CRLF, unicode and the final line without a newline', () => {
  const source = [{ path: 'src/a.js', content: '😀();\r\nsame();\r\nsame();' }];
  assert.equal(applyAnchoredEdits(task, source, digests(source), [edit(3, 'same();', 'last();')])[0].content,
    '😀();\r\nsame();\r\nlast();');
});

test('rejects stale inventory, wrong line and text mismatch without guessing', () => {
  assert.throws(() => applyAnchoredEdits(task, files, { ...digests(files), 'src/a.js': hash('stale') }, [edit(3, 'same();\n')]), /source_digest_mismatch/);
  assert.throws(() => applyAnchoredEdits(task, files, {}, [edit(3, 'same();\n')]), /source_digest_inventory/);
  for (const start of [0, 4, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => applyAnchoredEdits(task, files, digests(files), [edit(start, 'same();\n')]), /invalid_source_anchor/);
  }
  assert.throws(() => applyAnchoredEdits(task, files, digests(files), [edit(2, 'same();\n')]), /source_anchor_mismatch/);
  assert.throws(() => applyAnchoredEdits(task, files, digests(files), [edit(1, 'ame();')]), /source_anchor_mismatch/);
});

test('rejects overlapping or repeated ranges atomically', () => {
  const before = structuredClone(files);
  for (const edits of [[edit(1, 'same();\nkeep();\n'), edit(2, 'keep();\n')], [edit(3, 'same();\n'), edit(3, 'same();\n')]]) {
    assert.throws(() => applyAnchoredEdits(task, files, digests(files), edits), /overlapping_anchored_edits/);
    assert.deepEqual(files, before);
  }
  assert.throws(() => applyAnchoredEdits(task, files, digests(files), [edit(1, 'same();\n'), edit(2, 'missing')]), /source_anchor_mismatch/);
  assert.deepEqual(files, before);
});

test('enforces declared paths and bounded structured output', () => {
  const good = edit(1, 'same();\n');
  for (const edits of [[], Array(9).fill(good), [null], [{ ...good, extra: true }], [{ ...good, search: '' }],
    [{ ...good, path: 'test/a.js' }], [{ ...good, replace: 'x'.repeat(16001) }]]) {
    assert.throws(() => applyAnchoredEdits(task, files, digests(files), edits));
  }
  const schema = createAnchoredEditSchema(task);
  assert.deepEqual(schema.properties.edits.items.properties.path.enum, task.editPaths);
  assert.equal(schema.properties.edits.items.additionalProperties, false);
  assert.throws(() => anchoredSources(task, [{ path: 'test/a.js', content: '' }]));
});

test('opt-in relocation requires a unique exact search at a line boundary', () => {
  const edits = [edit(1, 'keep();\n')];
  assert.throws(() => applyAnchoredEdits(task, files, digests(files), edits), /source_anchor_mismatch/);
  const result = applyAnchoredEdits(task, files, digests(files), edits, { relocateUniqueSearch: true });
  assert.equal(result[0].content, 'same();\nfixed();\nsame();\n');
  assert.equal(edits[0].startLine, 1);
  for (const search of ['same();\n', 'eep();\n', 'missing();\n']) {
    assert.throws(() => applyAnchoredEdits(task, files, digests(files), [edit(2, search)],
      { relocateUniqueSearch: true }), /source_anchor_not_unique/);
  }
});

test('relocation retains hash, overlap and explicit duplicate-anchor protections', () => {
  const options = { relocateUniqueSearch: true };
  assert.throws(() => applyAnchoredEdits(task, files, { ...digests(files), 'src/a.js': hash('stale') },
    [edit(1, 'keep();\n')], options), /source_digest_mismatch/);
  assert.throws(() => applyAnchoredEdits(task, files, digests(files),
    [edit(1, 'keep();\n'), edit(2, 'keep();\n')], options), /overlapping_anchored_edits/);
  assert.equal(applyAnchoredEdits(task, files, digests(files), [edit(3, 'same();\n')], options)[0].content,
    'same();\nkeep();\nfixed();\n');
  assert.throws(() => applyAnchoredEdits(task, files, digests(files), [], { relocateUniqueSearch: 'yes' }), /invalid_anchor_relocation_option/);
});

test('relocation preserves unicode, CRLF and an unterminated final line', () => {
  const source = [{ path: 'src/a.js', content: '😀();\r\nkeep();\r\nlast();' }];
  const result = applyAnchoredEdits(task, source, digests(source),
    [edit(1, 'last();', 'done();')], { relocateUniqueSearch: true });
  assert.equal(result[0].content, '😀();\r\nkeep();\r\ndone();');
});

test('an opt-in unique match can recover a positive hint past the last line', () => {
  const edits = [edit(4, 'keep();\n')];
  const inputs = {task, originals: files, expectedDigests: digests(files), edits, relocateUniqueSearch: true};
  const labels = recoverAnchoredSearchLabels(inputs);
  assert.deepEqual(labels, {edits, recoveredSearchLabels: []});
  const indentation = completeAnchoredIndentation({...inputs, edits: labels.edits});
  assert.deepEqual(indentation, {edits, completedLineIndentations: []});
  const apply = (hint, search) => applyAnchoredEdits(task, files, inputs.expectedDigests,
    [edit(hint, search)], {relocateUniqueSearch: true});
  assert.equal(apply(4, 'keep();\n')[0].content, 'same();\nfixed();\nsame();\n');
  for (const search of ['same();\n', 'eep();\n', 'absent();\n']) {
    assert.throws(() => apply(4, search), /source_anchor_not_unique/);
  }
  for (const hint of [0, -1, 1.25, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => apply(hint, 'keep();\n'), /invalid_source_anchor/);
  }
});
