import assert from 'node:assert/strict';
import test from 'node:test';
import { boundedCandidateReviewContext, compactCandidateContext } from '../scripts/fusion-candidate-context.mjs';
const file = content => ({ path: 'lib/example.js', content });
function reconstruct(original, context) {
  if (Array.isArray(context)) return context;
  const files = structuredClone(original);
  for (const edit of context.edits) {
    const file = files.find(f => f.path === edit.path), start = edit.offsetUtf16;
    assert.equal(file.content.slice(start, start + edit.search.length), edit.search);
    file.content = file.content.slice(0, start) + edit.replace + file.content.slice(start + edit.search.length);
  }
  return files;
}
test('compact candidate context reconstructs exact insertions, deletions and unicode changes', () => {
  const pad = 'const unchanged = 123;\r\n'.repeat(50);
  for (const [a, b] of [['one', 'two'], ['', 'added'], ['removed', ''], ['🦊', '🦉'], ['x\r\ny', 'y\nx']]) {
    const before = [file(pad + a + pad)], after = [file(pad + b + pad)];
    const context = compactCandidateContext(before, after);
    assert.equal(context.format, 'original-relative-edits-v1');
    assert.deepEqual(reconstruct(before, context), after);
    assert.ok(Buffer.byteLength(JSON.stringify(context)) < Buffer.byteLength(JSON.stringify(after)));
    assert.equal(before[0].content, pad + a + pad);
  }
});
test('unchanged multi-file candidates omit all repeated source and retain exact reconstruction', () => {
  const before = [file('x'.repeat(1000)), { path: 'lib/other.js', content: 'y'.repeat(1000) }];
  const context = compactCandidateContext(before, before);
  assert.deepEqual(context.edits, []); assert.deepEqual(reconstruct(before, context), before);
});
test('full-file fallback avoids expansion and invalid paths fail closed', () => {
  const candidate = [file('b')];
  assert.deepEqual(compactCandidateContext([file('a')], candidate), candidate);
  assert.notEqual(compactCandidateContext([file('a')], candidate), candidate);
  assert.equal(compactCandidateContext([], null), null);
  assert.throws(() => compactCandidateContext([file('a')], []), /candidate_path_mismatch/);
  assert.throws(() => compactCandidateContext([file('a')], [file('b'), file('c')]), /invalid_candidate_file/);
});

test('compact before request admission to avoid duplicating large originals', () => {
  const original = [file('// ' + 'a'.repeat(100000) + '\nmodule.exports = 1;\n')];
  const candidate = [file(original[0].content.replace('exports = 1', 'exports = 2'))];
  const body = value => ({ original, candidate: value });
  const limit = 190000;
  assert.ok(Buffer.byteLength(JSON.stringify(body(candidate))) > limit);
  const compact = compactCandidateContext(original, candidate);
  assert.ok(Buffer.byteLength(JSON.stringify(body(compact))) < limit);
  assert.deepEqual(reconstruct(original, compact), candidate);
});


test('bounded review includes complete changed lines and labels omitted scope', () => {
  const padding = 'untouched\n'.repeat(100);
  const before = [file(padding + 'old 🦊\r\n' + padding), {path: 'other.js', content: 'same'}];
  const after = [file(padding + 'new 🦉\r\n' + padding), before[1]];
  const result = boundedCandidateReviewContext(before, after, {maxBytes: 2000, contextLines: 1});
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.context.coverage.omittedUnchangedPaths, ['other.js']);
  assert.equal(result.context.coverage.scope, 'editable-candidate-only');
  assert.deepEqual(result.context.files[0].after, {startLine: 100, endLine: 102, numberedContent: '100|untouched\n101|new 🦉\r\n102|untouched'});
  assert.ok(result.bytes <= 2000);
});

test('oversized changed regions abstain instead of dropping intermediate edits', () => {
  const middle = 'unchanged\n'.repeat(1000);
  const result = boundedCandidateReviewContext([file('old\n' + middle + 'old')], [file('new\n' + middle + 'new')], {maxBytes: 512});
  assert.equal(result.status, 'too-large');
  assert.equal(result.context, undefined);
  assert.ok(result.requiredBytes > result.maxBytes);
});

test('unchanged review covers full candidate and rejects invalid limits', () => {
  const original = [file('same\n')];
  const result = boundedCandidateReviewContext(original, original);
  assert.equal(result.context.coverage.kind, 'full-candidate');
  assert.equal(result.context.files[0].after.numberedContent, '1|same\n2|');
  assert.throws(() => boundedCandidateReviewContext(original, original, {maxBytes: 511}), /invalid_review_context_limit/);
  assert.throws(() => boundedCandidateReviewContext(original, original, {contextLines: -1}), /invalid_review_context_lines/);
});


test('review labels preserve embedded pipes and exact CRLF content', () => {
  const files = [file('1|original\r\n\tvalue | tail\r\n')];
  const result = boundedCandidateReviewContext(files, files);
  assert.equal(result.context.format, 'candidate-review-numbered-windows-v1');
  assert.equal(result.context.files[0].after.numberedContent, '1|1|original\r\n2|\tvalue | tail\r\n3|');
  assert.equal(result.context.files[0].after.numberedContent.split('\n').map(line => line.slice(line.indexOf('|') + 1)).join('\n'), files[0].content);
});
