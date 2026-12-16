import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const hash = text => createHash('sha256').update(text).digest('hex');
const lines = text => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const blank = line => /^[\t ]*(?:\r?\n)?$/.test(line);
function compact(text) {
  let content = '', offset = 0;
  const positions = [];
  for (const line of lines(text)) {
    if (!blank(line)) {
      content += line;
      for (let i = 0; i < line.length; i++) positions.push(offset + i);
    }
    offset += line.length;
  }
  return {content, positions};
}
function groupedImports(text) {
  const body = lines(text).map(line => line.replace(/\r?\n$/, ''));
  if (!/^import[\t ]*\([\t ]*$/.test(body[0] ?? '') || !/^[\t ]*\)[\t ]*$/.test(body.at(-1) ?? '')) return false;
  return body.slice(1, -1).every(line => /^[\t ]*$/.test(line)
    || /^[\t ]*(?:(?:[A-Za-z_]\w*|\.)[\t ]+)?(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|`[^`\r\n]*`)[\t ]*$/.test(line));
}

export function recoverGoImportBlankLines({files, expectedDigests, edits, inspections}) {
  assert.ok(Array.isArray(files) && files.length > 0 && files.length <= 8, 'invalid_import_files');
  assert.ok(Array.isArray(edits) && edits.length > 0 && edits.length <= 8, 'invalid_import_edits');
  assert.ok(Array.isArray(inspections) && inspections.length <= 8, 'invalid_import_inspections');
  assert.deepEqual(Object.keys(expectedDigests).sort(), files.map(file => file.path).sort(), 'import_digest_inventory');
  assert.equal(new Set(files.map(file => file.path)).size, files.length, 'duplicate_import_file');
  assert.equal(new Set(inspections.map(item => item.path)).size, inspections.length, 'duplicate_import_inspection');
  const sources = new Map(files.map(file => {
    assert.equal(typeof file.content, 'string');
    assert.equal(hash(file.content), expectedDigests[file.path], 'import_source_digest');
    const inspection = inspections.find(item => item.path === file.path);
    const regions = [];
    if (inspection) {
      assert.equal(inspection.sha256, expectedDigests[file.path], 'import_inspection_digest');
      assert.ok(Array.isArray(inspection.declarations) && inspection.declarations.length <= 64, 'invalid_import_regions');
      const bytes = Buffer.from(file.content);
      let previous = 0;
      for (const {start, end} of inspection.declarations) {
        assert.ok(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= previous && end > start && end <= bytes.length, 'invalid_import_region');
        const terminator = /^[\t ]*\r?\n/.exec(bytes.subarray(end).toString())?.[0] ?? '';
        const prefix = bytes.subarray(0, start).toString(), text = bytes.subarray(start, end + Buffer.byteLength(terminator)).toString();
        assert.equal(Buffer.byteLength(prefix), start, 'split_import_character');
        assert.equal(Buffer.byteLength(text), end - start + Buffer.byteLength(terminator), 'split_import_character');
        if (groupedImports(text)) regions.push({offset: prefix.length, ...compact(text)});
        previous = end;
      }
    }
    return [file.path, {content: file.content, regions}];
  }));
  assert.ok(inspections.every(item => sources.has(item.path)), 'unknown_import_inspection');
  const changedIndexes = [];
  const normalized = edits.map((edit, index) => {
    assert.ok(edit && Object.keys(edit).sort().join(',') === 'path,replace,search,startLine', 'invalid_import_edit');
    assert.ok(typeof edit.search === 'string' && edit.search.length > 0 && edit.search.length <= 16000
      && typeof edit.replace === 'string' && edit.replace.length <= 16000, 'invalid_import_edit_text');
    const source = sources.get(edit.path), sourceLines = source && lines(source.content);
    assert.ok(source && Number.isSafeInteger(edit.startLine) && edit.startLine > 0 && edit.startLine <= sourceLines.length, 'invalid_import_anchor');
    if (source.content.includes(edit.search)) return {...edit};
    const searchLines = lines(edit.search);
    assert.ok(!blank(searchLines[0]) && !blank(searchLines.at(-1)), 'edge_blank_import_anchor');
    const needle = compact(edit.search).content, matches = [];
    for (const region of source.regions) {
      let found = region.content.indexOf(needle);
      while (found >= 0) {
        const start = region.offset + region.positions[found], end = region.offset + region.positions[found + needle.length - 1] + 1;
        if (start === 0 || source.content[start - 1] === '\n') matches.push({start, end});
        found = region.content.indexOf(needle, found + 1);
      }
    }
    assert.equal(matches.length, 1, 'nonunique_import_blank_line_recovery');
    const {start, end} = matches[0];
    changedIndexes.push(index);
    return {...edit, startLine: source.content.slice(0, start).split('\n').length, search: source.content.slice(start, end)};
  });
  return {edits: normalized, changedIndexes};
}
