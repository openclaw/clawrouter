import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { applyGridFallback, planGridFallback } from '../scripts/fusion-grid-cascade.mjs';

const lead = { id: 'two boards', slots: ['left', 'right'], boards: [[[0, 9]], null] };
const peer = { ...lead, boards: [[[3]], [[2]]] };

test('groups missing slots and preserves each valid lead board', () => {
  const healthy = { id: 'done', slots: ['one'], boards: [[[0]]] };
  assert.deepEqual(planGridFallback([healthy, lead]), [{ id: lead.id, slots: lead.slots, missing: ['right'] }]);
  assert.deepEqual(applyGridFallback([healthy, lead], [peer]), [
    { ...healthy, responses_used: 1 }, { ...lead, boards: [[[0, 9]], [[2]]], responses_used: 2 },
  ]);
});

test('wrong cardinality invalidates the bundle and a malformed peer leaves nulls', () => {
  for (const boards of [null, {}, [], [[[1]]], [[], [[true]]], [[[1, 2], [0]], [[1.5]]],
    [[[10]], [[-1]]], [[Array(2)], [[1], ,]], [Array(31).fill([0]), [Array(31).fill(0)]]]) {
    const bad = { ...lead, boards };
    assert.deepEqual(planGridFallback([bad])[0].missing, lead.slots);
    assert.deepEqual(applyGridFallback([bad], [{ ...lead, boards: null }])[0].boards, [null, null]);
  }
  assert.equal(planGridFallback([{ ...lead, boards: [Array(30).fill(Array(30).fill(9)), [[1]]] }]).length, 0);
});

test('requires a completed response and exact slot identity for every scheduled peer', () => {
  assert.throws(() => planGridFallback([{ id: 'pending', slots: ['a'] }]), /missing response/);
  assert.throws(() => planGridFallback([lead, lead]), /duplicate/);
  assert.throws(() => planGridFallback([{ ...lead, slots: ['x', 'x'] }]), /distinct/);
  assert.throws(() => applyGridFallback([lead], []), /missing peer/);
  assert.throws(() => applyGridFallback([lead], [{ ...peer, slots: ['right', 'left'] }]), /slot order/);
  assert.throws(() => applyGridFallback([peer], [peer]), /unexpected peer/);
  assert.throws(() => applyGridFallback([], [peer]), /unknown request/);
});

test('CLI returns no partial deliveries after a later missing peer', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'fusion-grid-'));
  try {
    const a = join(folder, 'leads.jsonl'), b = join(folder, 'peers.jsonl');
    await writeFile(a, [lead, { ...lead, id: 'second' }].map(v => JSON.stringify(v)).join('\n'));
    await writeFile(b, JSON.stringify(peer));
    const run = (...args) => spawnSync(process.execPath, ['scripts/fusion-grid-cascade.mjs', ...args], { encoding: 'utf8' });
    const plan = run('plan', a);
    assert.equal(plan.status, 0);
    assert.equal(JSON.parse(plan.stdout).length, 2);
    const missing = run('apply', a, b);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, '');
    assert.match(missing.stderr, /missing peer/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('CLI rejects fractional or underflowed JSON colors that round to small integers', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'fusion-grid-numbers-'));
  try {
    const leads = join(folder, 'leads.jsonl');
    const values = ['1.0000000000000001', '0.999999999999999999', '1e-400', '-2e-400', '10e-1', '9.00', '-0e-40'];
    await writeFile(leads, values.map((v, i) => '{"id":"' + i + '","slots":["a"],"boards":[[[' + v + ']]]}').join('\n'));
    const result = spawnSync(process.execPath, ['scripts/fusion-grid-cascade.mjs', 'plan', leads], { encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).map(r => r.id), ['0', '1', '2', '3']);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
