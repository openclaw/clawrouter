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


test('full-after includes distant state and unchanged files, with focused before windows', () => {
  const original = [file('const cache = {};\n' + '// keep\n'.repeat(30) + 'old\n'), {path: 'other.js', content: '🦊|state\r\n'}];
  const candidate = [{...original[0], content: original[0].content.replace('old', 'new')}, original[1]];
  const ordinary = boundedCandidateReviewContext(original, candidate);
  assert.deepEqual(ordinary, boundedCandidateReviewContext(original, candidate, {contextMode: 'changed-regions'}));
  assert.equal(ordinary.selection, undefined);
  const full = boundedCandidateReviewContext(original, candidate, {contextMode: 'prefer-full-after'});
  assert.equal(full.selection.selectedMode, 'full-after');
  assert.equal(full.context.coverage.kind, 'full-candidate');
  assert.deepEqual(full.context.coverage.omittedUnchangedPaths, []);
  assert.deepEqual(full.context.files[0].before, ordinary.context.files[0].before);
  assert.equal(full.context.files[0].after.startLine, 1);
  assert.match(full.context.files[0].after.numberedContent, /^1\|const cache = {};/);
  assert.equal(full.context.files[1].before, undefined);
  assert.equal(full.context.files[1].after.numberedContent, '1|🦊|state\r\n2|');
  assert.equal(full.bytes, Buffer.byteLength(JSON.stringify(full.context)));
});

test('full-after falls back without truncation and preserves overflow abstention', () => {
  const original = [file('🦊\n'.repeat(500) + 'old')], candidate = [file('🦊\n'.repeat(500) + 'new')];
  const fallback = boundedCandidateReviewContext(original, candidate, {maxBytes: 900, contextMode: 'prefer-full-after'});
  const ordinary = boundedCandidateReviewContext(original, candidate, {maxBytes: 900});
  assert.deepEqual(fallback.context, ordinary.context);
  assert.equal(fallback.selection.fallbackReason, 'context-too-large');
  assert.equal(fallback.selection.selectedMode, 'changed-regions');
  const huge = boundedCandidateReviewContext([file('old\n' + 'keep\n'.repeat(500) + 'old')],
    [file('new\n' + 'keep\n'.repeat(500) + 'new')], {maxBytes: 900, contextMode: 'prefer-full-after'});
  assert.equal(huge.status, 'too-large');
  assert.equal(huge.context, undefined);
  assert.throws(() => boundedCandidateReviewContext(original, candidate, {contextMode: 'truncate'}), /invalid_review_context_mode/);
});

test('current-only full context retains unchanged paths without duplicate old source', () => {
  const original = [file('old\r\n'), {path: 'helper.js', content: '🦊|helper\r\n'}];
  const candidate = [file('new\r\n'), original[1]];
  const result = boundedCandidateReviewContext(original, candidate, {contextMode: 'full-after-only'});
  const full = boundedCandidateReviewContext(original, candidate, {contextMode: 'prefer-full-after'});
  assert.equal(result.status, 'ready');
  assert.equal(result.selection.selectedMode, 'full-after-only');
  assert.deepEqual(result.context.coverage.omittedUnchangedPaths, []);
  assert.equal(result.context.coverage.kind, 'full-candidate');
  assert.ok(result.context.files.every(file => !Object.hasOwn(file, 'before')));
  assert.deepEqual(result.context.files.map(file => file.after), full.context.files.map(file => file.after));
  assert.ok(result.bytes < full.bytes);
  assert.equal(result.bytes, Buffer.byteLength(JSON.stringify(result.context)));
});

test('current-only context refuses source overflow instead of omitting unchanged files', () => {
  const original = [file('old'), {path: 'helper.js', content: 'helper\n'.repeat(500)}];
  const candidate = [file('new'), original[1]];
  const result = boundedCandidateReviewContext(original, candidate, {contextMode: 'full-after-only', maxBytes: 512});
  assert.equal(result.status, 'too-large');
  assert.equal(result.context, undefined);
  assert.equal(result.selection.selectedMode, 'full-after-only');
  assert.deepEqual(result.coverage.omittedUnchangedPaths, []);
  assert.ok(result.requiredBytes > 512);
});

test('complete candidate views can explicitly exceed 128 KiB without truncation', () => {
  const original = [file('old\n' + '// preserved\n'.repeat(12000))];
  const candidate = [file(original[0].content.replace('old', 'new'))];
  const bounded = boundedCandidateReviewContext(original, candidate, {contextMode: 'full-after-only', maxBytes: 131072});
  assert.equal(bounded.status, 'too-large');
  const full = boundedCandidateReviewContext(original, candidate, {contextMode: 'full-after-only', maxBytes: 262144});
  assert.equal(full.status, 'ready');
  assert(full.bytes > 131072);
  assert.equal(full.context.files[0].after.numberedContent.split('\n').map(line => line.slice(line.indexOf('|') + 1)).join('\n'), candidate[0].content);
  assert.throws(() => boundedCandidateReviewContext(original, candidate, {maxBytes: 262145}), /invalid_review_context_limit/);
});
