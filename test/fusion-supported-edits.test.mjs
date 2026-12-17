import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeSupportedEdits } from '../scripts/fusion-supported-edits.mjs';
import { hash } from '../scripts/fusion-workloads.mjs';

const originals = [{ path: 'src/value.js', content: 'a=0;\nb=0;\nc=0;\n' }];
const task = { editPaths: originals.map(file => file.path) };
const expectedDigests = Object.fromEntries(originals.map(file => [file.path, hash(file.content)]));
const edit = (line, replace) => ({ path: 'src/value.js', startLine: line,
  search: `${'abc'[line - 1]}=0;`, replace });
const a = edit(1, 'a=1;'), b = edit(2, 'b=1;'), noise = edit(3, 'c=9;');
const candidate = (id, edits, sourceId = id) => ({ id, sourceId, edits });
const run = (candidates, overrides = {}) => mergeSupportedEdits({ task, originals, expectedDigests, candidates, ...overrides });

test('combines repeated complementary edits and excludes unique noise without a verifier', () => {
  const result = run([candidate('a', [a, noise]), candidate('b', [a]), candidate('c', [b]), candidate('d', [b])]);
  assert.equal(result.files[0].content, 'a=1;\nb=1;\nc=0;\n');
  assert.equal(result.reason, null);
  assert.deepEqual(result.edits, [a, b]);
  assert.deepEqual(result.evidence.map(row => row.sourceIds), [['a', 'b'], ['c', 'd']]);
});

test('same-source descendants cannot manufacture support', () => {
  const result = run([candidate('first', [a], 'shared'), candidate('retry', [a], 'shared')]);
  assert.equal(result.reason, 'no-supported-edits');
  assert.equal(result.files, null);
  assert.deepEqual(result.edits, []);
});

test('source votes deduplicate while retaining contributing candidate identities', () => {
  const result = run([candidate('first', [a], 'shared'), candidate('retry', [a], 'shared'), candidate('independent', [a])]);
  assert.deepEqual(result.evidence[0].sourceIds, ['independent', 'shared']);
  assert.deepEqual(result.evidence[0].candidateIds, ['first', 'independent', 'retry']);
});

test('supported conflicting alternatives abstain rather than choose a winner', () => {
  const other = edit(1, 'a=2;');
  const result = run([candidate('a', [a]), candidate('b', [a]), candidate('c', [other]), candidate('d', [other])]);
  assert.equal(result.reason, 'supported-edits-conflict');
  assert.equal(result.files, null);
  assert.equal(result.evidence.length, 2);
});

test('validates unsupported candidates before extracting supported atoms', () => {
  assert.throws(() => run([candidate('a', [a]), candidate('b', [a]), candidate('bad', [{ ...b, search: 'absent' }])]),
    /source_anchor_mismatch/);
  assert.throws(() => run([candidate('a', [a]), candidate('bad', [{ ...b, path: 'other.js' }])]), /invalid_source_anchor/);
  assert.throws(() => run([candidate('a', [a]), candidate('a', [b])]), /invalid_edit_candidate_id/);
  assert.throws(() => run([candidate('a', [a], '')]), /invalid_edit_source_id/);
});

test('validates full source and digests even for empty candidates', () => {
  assert.throws(() => run([candidate('a', [])], { expectedDigests: { 'src/value.js': 'wrong' } }), /source_digest_mismatch/);
  assert.throws(() => run([candidate('a', [])], { task: { editPaths: ['src/value.js', 'missing.js'] } }), /source_file_inventory/);
  assert.equal(run([candidate('a', [])]).reason, 'no-supported-edits');
});

test('ignores no-op votes and does not modify caller inputs', () => {
  const candidates = [candidate('a', [a, edit(2, 'b=0;')]), candidate('b', [a, edit(2, 'b=0;')])];
  const before = structuredClone({ originals, candidates });
  const result = run(candidates);
  assert.deepEqual(result.edits, [a]);
  result.files[0].content = 'external';
  result.evidence[0].edit.replace = 'external';
  assert.deepEqual({ originals, candidates }, before);
});

test('is invariant to candidate and per-candidate edit order', () => {
  const candidates = [candidate('a', [a, b]), candidate('b', [b, a])];
  assert.deepEqual(run(candidates), run([...candidates].reverse().map(c => ({ ...c, edits: [...c.edits].reverse() }))));
});

test('keeps coordinates bound to the original across line-count changes', () => {
  const expanded = { ...a, replace: 'a=1;\nextra();' };
  const result = run([candidate('a', [expanded, b]), candidate('b', [expanded, b])]);
  assert.equal(result.files[0].content, 'a=1;\nextra();\nb=1;\nc=0;\n');
});

test('bounds the candidate roster and composed edit count', () => {
  assert.throws(() => run([]), /invalid_edit_candidates/);
  assert.throws(() => run(Array.from({ length: 9 }, (_, i) => candidate(String(i), []))), /invalid_edit_candidates/);
  const files = [{ path: 'src/value.js', content: Array.from({ length: 9 }, (_, i) => `x${i}=0;`).join('\n') }];
  const changes = Array.from({ length: 9 }, (_, i) => ({ path: files[0].path, startLine: i + 1,
    search: `x${i}=0;`, replace: `x${i}=1;` }));
  const result = run([candidate('a', changes.slice(0, 5)), candidate('b', changes.slice(0, 5)),
    candidate('c', changes.slice(5)), candidate('d', changes.slice(5))],
  { originals: files, expectedDigests: { [files[0].path]: hash(files[0].content) } });
  assert.equal(result.reason, 'edit-limit');
  assert.equal(result.files, null);
});

test('bounds aggregate payload even when each source candidate fits', () => {
  const files = [{ path: 'src/value.js', content: Array.from({ length: 4 }, (_, i) => `x${i}=0;`).join('\n') }];
  const changes = Array.from({ length: 4 }, (_, i) => ({ path: files[0].path, startLine: i + 1,
    search: `x${i}=0;`, replace: 'x'.repeat(13000) }));
  const result = run([candidate('a', changes.slice(0, 2)), candidate('b', changes.slice(0, 2)),
    candidate('c', changes.slice(2)), candidate('d', changes.slice(2))],
  { originals: files, expectedDigests: { [files[0].path]: hash(files[0].content) } });
  assert.equal(result.reason, 'payload-limit');
  assert.equal(result.files, null);
});

test('rejects an empty ownership inventory', () => {
  assert.throws(() => run([candidate('a', [])], { task: { editPaths: [] }, originals: [], expectedDigests: {} }),
    /invalid_edit_paths/);
});

test('unsupported conflicting edits do not block supported ones', () => {
  const result = run([candidate('a', [a]), candidate('b', [a]), candidate('noise', [edit(1, 'a=9;')])]);
  assert.equal(result.files[0].content, 'a=1;\nb=0;\nc=0;\n');
});

test('partially overlapping supported ranges abstain', () => {
  const wide = { ...a, search: 'a=0;\nb=0;', replace: 'a=1;\nb=1;' };
  const result = run([candidate('a', [wide]), candidate('b', [wide]), candidate('c', [b]), candidate('d', [b])]);
  assert.equal(result.reason, 'supported-edits-conflict');
});

test('a union exceeding the output file bound abstains', () => {
  const files = [{ path: 'src/value.js', content: 'a\nb\n' + 'x'.repeat(250000) }];
  const changes = ['a', 'b'].map((search, i) => ({ path: files[0].path, startLine: i + 1, search,
    replace: 'z'.repeat(9000) }));
  const result = run([candidate('a', [changes[0]]), candidate('b', [changes[0]]),
    candidate('c', [changes[1]]), candidate('d', [changes[1]])],
  { originals: files, expectedDigests: { [files[0].path]: hash(files[0].content) } });
  assert.equal(result.reason, 'file-limit');
  assert.equal(result.files, null);
});
