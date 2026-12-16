import assert from 'node:assert/strict';
import test from 'node:test';
import { anchoredSources } from '../scripts/fusion-anchored-edits.mjs';
import { mergeVerifiedEdits } from '../scripts/fusion-verified-edit-union.mjs';

const task = { editPaths: ['src/value.js'] };
const originals = [{ path: 'src/value.js', content: 'a=0;\nb=0;\nc=0;\n' }];
const sourceDigests = files => Object.fromEntries(anchoredSources(task, files).map(({ path, sha256 }) => [path, sha256]));
const expectedDigests = sourceDigests(originals);
const edit = (line, search, replace) => ({ path: 'src/value.js', startLine: line, search, replace });
const base = () => ({ id: 'small', costMicros: 2, edits: [edit(1, 'a=0;', 'a=1;')] });
const donor = () => ({ id: 'large', costMicros: 5, edits: [edit(2, 'b=0;', 'b=2;'), edit(3, 'c=0;', 'c=-1;'), edit(1, 'a=0;', 'a=2;')] });

test('combines complementary edits and rejects regressions and overlaps', async () => {
  const result = await mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base(), donor()],
    verify: async files => files[0].content.includes('a=1;') && files[0].content.includes('c=0;') });
  assert.equal(result.files[0].content, 'a=1;\nb=2;\nc=0;\n');
  assert.equal(result.baseId, 'small');
  assert.deepEqual(result.contributors, ['small', 'large']);
  assert.deepEqual(result.decisions.map(row => row.status), ['accepted', 'rejected', 'overlap']);
  assert.deepEqual(result.verifiedCandidates, [{ id: 'small', passed: true }, { id: 'large', passed: false }]);
  assert.equal(result.checks, 4);
  assert.equal(result.budgetExhausted, false);
});

test('chooses the cheapest passing base with deterministic id tie-breaking', async () => {
  const result = await mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [
    { ...base(), id: 'z', costMicros: 1 }, { ...base(), id: 'b', costMicros: 5 }, { ...base(), id: 'a', costMicros: 1 },
  ], verify: async () => true });
  assert.equal(result.baseId, 'a');
  assert.equal(result.checks, 3);
  assert.ok(result.decisions.every(row => row.status === 'overlap'));
});

test('returns no source when every complete candidate fails verification', async () => {
  const result = await mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base(), donor()], verify: async () => false });
  assert.equal(result.baseId, null); assert.equal(result.files, null);
  assert.deepEqual(result.edits, []); assert.deepEqual(result.decisions, []);
  assert.equal(result.checks, 2);
});

test('stops at the verifier budget and retains the passing base', async () => {
  let calls = 0;
  const result = await mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base(), donor()], maxVerifications: 2,
    verify: async files => { calls++; return files[0].content.includes('a=1;'); } });
  assert.equal(calls, 2); assert.equal(result.checks, 2);
  assert.equal(result.budgetExhausted, true);
  assert.equal(result.files[0].content, 'a=1;\nb=0;\nc=0;\n');
});

test('snapshots caller inputs and prevents verifier mutations changing output', async () => {
  const source = structuredClone(originals), candidates = [base()];
  const result = await mergeVerifiedEdits({ task, originals: source, expectedDigests: sourceDigests(source), candidates, verify: async files => {
    source[0].content = 'changed externally'; candidates[0].edits[0].replace = 'changed externally';
    files[0].content = 'changed by verifier'; return true;
  } });
  assert.equal(result.files[0].content, 'a=1;\nb=0;\nc=0;\n');
  assert.equal(result.edits[0].replace, 'a=1;');
});

test('keeps all edit coordinates anchored to the original after line-count changes', async () => {
  const candidates = [base(), { id: 'donor', costMicros: 3, edits: [edit(2, 'b=0;', 'b=3;')] }];
  candidates[0].edits[0].replace = 'a=1;\nextra();';
  const result = await mergeVerifiedEdits({ task, originals, expectedDigests, candidates, verify: async () => true });
  assert.equal(result.files[0].content, 'a=1;\nextra();\nb=3;\nc=0;\n');
});

test('honors the anchored edit limit without an extra verifier call', async () => {
  const source = [{ path: 'src/value.js', content: Array.from({ length: 9 }, (_, i) => `v${i}=0;\n`).join('') }];
  const candidates = [
    { id: 'base', costMicros: 1, edits: Array.from({ length: 8 }, (_, i) => edit(i + 1, `v${i}=0;`, `v${i}=1;`)) },
    { id: 'donor', costMicros: 2, edits: [edit(9, 'v8=0;', 'v8=2;')] },
  ];
  const result = await mergeVerifiedEdits({ task, originals: source, expectedDigests: sourceDigests(source), candidates, verify: async () => true });
  assert.equal(result.edits.length, 8); assert.equal(result.checks, 2);
  assert.equal(result.decisions[0].status, 'edit-limit');
});

test('rejects invalid candidates and verifier contracts without accepting partial output', async () => {
  let calls = 0;
  const verify = async () => { calls++; return true; };
  await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base(), { ...donor(), id: 'small' }], verify }), /invalid_edit_candidate_id/);
  await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base(), { ...donor(), edits: [edit(2, 'missing', 'x')] }], verify }), /source_anchor_mismatch/);
  assert.equal(calls, 0);
  await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base()], verify: async () => ({ passed: true }) }), /invalid_edit_verdict/);
  await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base()], verify: async () => { throw Error('verifier unavailable'); } }), /verifier unavailable/);
  for (const maxVerifications of [0, 1.5, 129]) {
    await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests, candidates: [base()], verify, maxVerifications }), /invalid_verification_limit/);
  }
});

test('keeps the verified base when a union exceeds payload or output file limits', async () => {
  for (const kind of ['payload', 'file']) {
    const lines = kind === 'payload' ? ['a'.repeat(15000), 'b'.repeat(15000)] : ['a', 'b', 'x'.repeat(250000)];
    const source = [{ path: 'src/value.js', content: lines.join('\n') + '\n' }];
    const size = kind === 'payload' ? 15000 : 8000;
    const candidates = [
      { id: 'base', costMicros: 1, edits: [edit(1, lines[0], 'c'.repeat(size))] },
      { id: 'donor', costMicros: 2, edits: [edit(2, lines[1], 'd'.repeat(size))] },
    ];
    const result = await mergeVerifiedEdits({ task, originals: source, expectedDigests: sourceDigests(source), candidates, verify: async () => true });
    assert.equal(result.edits.length, 1); assert.equal(result.checks, 2);
    assert.equal(result.decisions[0].status, `${kind}-limit`);
  }
});


test('rejects changed source outside edited spans and missing digest inventories before verification', async () => {
  let calls = 0;
  const verify = async () => { calls++; return true; };
  const changed = [{ ...originals[0], content: originals[0].content.replace('b=0;', 'b=9;') }];
  await assert.rejects(mergeVerifiedEdits({ task, originals: changed, expectedDigests, candidates: [base()], verify }), /source_digest_mismatch/);
  for (const invalid of [undefined, null, []]) {
    await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests: invalid, candidates: [base()], verify }), /invalid_source_digests/);
  }
  for (const invalid of [{}, { ...expectedDigests, extra: 'unused' }]) {
    await assert.rejects(mergeVerifiedEdits({ task, originals, expectedDigests: invalid, candidates: [base()], verify }), /source_digest_inventory/);
  }
  assert.equal(calls, 0);
});

test('snapshots retained digests before verifier callbacks', async () => {
  const retained = { ...expectedDigests };
  const result = await mergeVerifiedEdits({ task, originals, expectedDigests: retained, candidates: [base(), donor()],
    verify: async files => {
      retained['src/value.js'] = 'changed externally';
      return files[0].content.includes('a=1;') && files[0].content.includes('c=0;');
    } });
  assert.equal(result.files[0].content, 'a=1;\nb=2;\nc=0;\n');
  assert.equal(result.checks, 4);
});
