import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/fusion-choice-cascade.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const jsonl = rows => rows.map(row => JSON.stringify(row)).join('\n');

async function files(t) {
  const dir = await mkdtemp(join(tmpdir(), 'fusion-choices-'));
  t.after(() => rm(dir, { recursive: true }));
  return [join(dir, 'pairs.jsonl'), join(dir, 'thirds.jsonl')];
}

test('sparse third answers reproduce a full vote with stable tie priority', async t => {
  const [pairsFile, thirdsFile] = await files(t);
  const values = ['A', 'B', 'C', null];
  const pairs = [], thirds = [], expected = [];
  for (const first of values) for (const second of values) for (const third of values) {
    const id = String(pairs.length);
    const decided = new Set([first, second].filter(Boolean)).size === 1;
    pairs.push({ id, option_count: 3, first: first?.toLowerCase() ?? null, second });
    if (!decided) thirds.push({ id, third });
    const votes = [first, second, third].filter(Boolean);
    const majority = votes.find(v => votes.filter(x => x === v).length >= 2);
    expected.push({ id, answer: majority ?? votes[0] ?? null, votes_used: decided ? 2 : 3 });
  }
  await writeFile(pairsFile, jsonl(pairs));
  const plan = run('plan', pairsFile);
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(JSON.parse(plan.stdout), thirds.map(r => r.id));
  await writeFile(thirdsFile, jsonl(thirds.reverse()));
  const result = run('apply', pairsFile, thirdsFile);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n').map(line => JSON.parse(line)), expected);
});

test('invalid labels abstain and incomplete input produces no partial decisions', async t => {
  const [pairs, thirds] = await files(t);
  const agree = { id: 'one', option_count: 2, first: ' A ', second: 'a' };
  const split = { id: 'two', option_count: 2, first: 'Answer A', second: 'C' };
  await writeFile(pairs, jsonl([agree, split]));
  await writeFile(thirds, '');
  const missing = run('apply', pairs, thirds);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
  await writeFile(thirds, jsonl([{ id: 'two', third: ' b ' }]));
  assert.equal(JSON.parse(run('apply', pairs, thirds).stdout.trim().split('\n')[1]).answer, 'B');
  for (const rows of [[agree, agree], [{ ...split, option_count: 11 }], [{ ...split, first: 1 }]]) {
    await writeFile(pairs, jsonl(rows));
    const invalid = run('plan', pairs);
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
  }
});

test('third priority plans and applies every tie and abstention combination', async t => {
  const [pairsPath, thirdsPath] = await files(t);
  const values = ['A', 'B', 'C', null];
  const pairs = [], thirds = [], expected = [];
  for (const first of values) for (const second of values) for (const third of values) {
    const id = String(pairs.length);
    pairs.push({ id, option_count: 3, first, second });
    const settled = first !== null && first === second;
    if (!settled) thirds.push({ id, third });
    expected.push({
      id, answer: settled ? first : third ?? first ?? second,
      votes_used: settled ? 2 : 3,
    });
  }
  await writeFile(pairsPath, jsonl(pairs));
  const option = ['--tie-break', 'third'];
  const plan = run('plan', pairsPath, ...option);
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(JSON.parse(plan.stdout), thirds.map(row => row.id));
  await writeFile(thirdsPath, jsonl(thirds));
  const result = run('apply', pairsPath, thirdsPath, ...option);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n').map(line => JSON.parse(line)), expected);
  assert.equal(run('plan', pairsPath, '--tie-break', 'first').stdout, run('plan', pairsPath).stdout);
  for (const flags of [['--tie-break'], ['--tie-break', 'unknown'], ['--third', 'third']]) {
    const invalid = run('plan', pairsPath, ...flags);
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
  }
});

test('free-text review reopens uncertain agreements and accounts for each requested reviewer', async t => {
  const [pairs, thirds] = await files(t);
  const flags = ['--review-mentioned-options', '--tie-break', 'third'];
  const inputs = [
    { id: 'override', first: 'Maybe (B), final (a).', second: '(A)', third: '(B)', answer: 'B', used: 3 },
    { id: 'retain', first: '(A)', second: '(B) then (A)', third: 'abstain', answer: 'A', used: 3 },
    { id: 'settled', first: '(Z) then (A), still (A)', second: '(A)', answer: 'A', used: 2 },
    { id: 'split', first: '(A)', second: '(B)', third: '(C)', answer: 'C', used: 3 },
    { id: 'invalid-last', first: '(A) then (Z)', second: null, third: '(B)', answer: 'B', used: 3 },
    { id: 'numbers', option_labels: ['1', '2', '3'], first: '(1)', second: '(3), then (1)', third: '( 2 )', answer: '2', used: 3 },
  ];
  await writeFile(pairs, jsonl(inputs.map(({ id, option_labels, first, second }) => ({ id, option_count: 3, option_labels, first, second }))));
  const plan = run('plan', pairs, ...flags);
  assert.equal(plan.status, 0, plan.stderr);
  const requested = inputs.filter(r => r.used === 3);
  assert.deepEqual(JSON.parse(plan.stdout), requested.map(r => r.id));
  await writeFile(thirds, jsonl(requested.map(({ id, third }) => ({ id, third }))));
  const applied = run('apply', pairs, thirds, ...flags);
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(applied.stdout.trim().split('\n').map(JSON.parse), inputs.map(({ id, answer, used }) => ({ id, answer, votes_used: used })));
  await writeFile(thirds, jsonl(requested.slice(1)));
  const missing = run('apply', pairs, thirds, ...flags);
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout, '');
});

test('free-text mode rejects ambiguous option labels', async t => {
  const [pairs] = await files(t);
  for (const option_labels of [['A', 'A'], ['A', 2], ['AB', 'C'], ['A']]) {
    await writeFile(pairs, jsonl([{ id: 'q', option_count: 2, option_labels, first: '(A)', second: '(B)' }]));
    assert.equal(run('plan', pairs, '--review-mentioned-options').status, 1);
  }
});

test('next certifies the full decision or requests an absent ballot for every partial state', async t => {
  const [path] = await files(t);
  const workers = ['first', 'second', 'third'];
  for (const review of [false, true]) for (const priority of ['first', 'third']) {
    const ballots = [null, 'A', 'B', 'C'].map(answer => ({ answer, flagged: false }));
    if (review) ballots.push(...ballots.slice(1).map(b => ({ ...b, flagged: true })));
    function final(a, b, c) {
      if (a.answer !== null && a.answer === b.answer) return a.flagged || b.flagged ? c.answer ?? a.answer : a.answer;
      if (c.answer !== null && (c.answer === a.answer || c.answer === b.answer || priority === 'third')) return c.answer;
      return a.answer ?? b.answer ?? c.answer;
    }
    const rows = [], expected = [];
    const states = [undefined, ...ballots];
    for (const a of states) for (const b of states) for (const c of states) {
      const row = { id: String(rows.length), option_count: 3 };
      for (const [i, v] of [a, b, c].entries()) {
        if (v === undefined) continue;
        let raw = v.answer;
        if (review && raw !== null) {
          const other = raw === 'A' ? 'B' : 'A';
          raw = v.flagged ? `(${other}) then (${raw})` : `(${raw})`;
        }
        row[workers[i]] = raw;
      }
      const possibilities = new Set();
      for (const x of a ? [a] : ballots) for (const y of b ? [b] : ballots) for (const z of c ? [c] : ballots) {
        possibilities.add(final(x, y, z));
      }
      rows.push(row);
      expected.push(possibilities);
    }
    await writeFile(path, jsonl(rows));
    const flags = review ? ['--review-mentioned-options'] : [];
    const result = run('next', path, ...flags, '--tie-break', priority);
    assert.equal(result.status, 0, result.stderr);
    const outputs = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(outputs.length, rows.length);
    for (const [i, out] of outputs.entries()) {
      const row = rows[i];
      assert.equal(out.id, row.id);
      assert.equal(out.votes_used, workers.filter(k => Object.hasOwn(row, k)).length);
      if (expected[i].size === 1) assert.deepEqual(out.answer, [...expected[i]][0]);
      else {
        assert.equal(Object.hasOwn(out, 'answer'), false);
        assert.ok(workers.includes(out.next) && !Object.hasOwn(row, out.next));
      }
    }
  }
});

test('third-priority next requests the reviewer immediately when the first answer considered alternatives', async t => {
  const [path] = await files(t);
  const input = { id: 'q', option_count: 2, first: '(A) then (B)' };
  const next = async more => {
    await writeFile(path, JSON.stringify({ ...input, ...more }));
    const res = run('next', path, '--review-mentioned-options', '--tie-break', 'third');
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };
  assert.deepEqual(await next({}), { id: 'q', next: 'third', votes_used: 1 });
  assert.deepEqual(await next({ third: '(A)' }), { id: 'q', answer: 'A', votes_used: 2 });
  assert.deepEqual(await next({ third: null }), { id: 'q', answer: 'B', votes_used: 2 });
  assert.deepEqual(await next({ first: null, third: null }), { id: 'q', next: 'second', votes_used: 2 });
});
