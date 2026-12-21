import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { select, summarize } from '../benchmarks/fusion/fixtures/jmespath-jq-migration/score.mjs';

const item = (checks, held = true) => ({ available: true, public: checks, held: [held, held, held, held] });

test('a failing differential probe activates the peer even when the published example passes', async () => {
  const scores = { qwen: item([true, true, false, true], false), llama: item([true, true, true, true]) };
  assert.deepEqual(await select(scores, 1, 'llama'), { selected: 'qwen', charged: ['qwen'] });
  assert.deepEqual(await select(scores, 4, 'llama'), { selected: 'llama', charged: ['qwen', 'llama'] });
  scores.qwen.held.fill(true);
  scores.llama.held.fill(false);
  assert.equal((await select(scores, 4, 'llama')).selected, 'llama');
});

test('partial progress cannot discard a passing public probe', async () => {
  const scores = { qwen: item([false, true, false, false]), peer: item([true, false, true, true]) };
  assert.equal((await select(scores, 1, 'peer')).selected, 'peer');
  assert.deepEqual(await select(scores, 4, 'peer'), { selected: 'qwen', charged: ['qwen', 'peer'] });
});

test('the public fixture reproduces the matched migration policies and counts every observed leg', async () => {
  const base = new URL('../benchmarks/fusion/fixtures/jmespath-jq-migration/', import.meta.url);
  const read = (name) => JSON.parse(readFileSync(new URL(name, base)));
  const grades = read('grades.json'), observed = read('public-observations.json'), panel = read('panel.json');
  assert.equal(observed.directSeal, grades.seals.direct);
  assert.deepEqual(grades.rows.map((r) => r.id), panel.map((r) => r.id));
  const keys = new Set();
  for (const [i, r] of grades.rows.entries()) {
    const o = observed.observations[i], p = panel[i];
    assert.equal(r.id, o.id);
    assert.equal(r.split, p.split);
    assert.deepEqual(r.scores.qwen.public, o.checks);
    const arms = ['gemma', 'llama', 'qwen'];
    if (!o.checks.every(Boolean)) arms.push('gemmaRepair', 'llamaRepair', 'qwenBlind', 'qwenRepair');
    assert.deepEqual(Object.keys(r.scores).sort(), arms.sort());
    for (const s of Object.values(r.scores)) {
      assert.equal(s.held.length, p.held);
      assert.equal(s.public.length, 4);
      assert.ok([...s.held, ...s.public].every((v) => typeof v === 'boolean'));
      assert.match(s.request, /^[0-9a-f]{64}$/);
      assert.ok(!keys.has(s.request));
      keys.add(s.request);
    }
  }
  assert.deepEqual(await summarize(grades), read('results.json'));
});

test('a code-span interpretation needs a public gain and preserves every prior pass', async () => {
  const { applySpan, compare } = await import(
    '../benchmarks/fusion/fixtures/jmespath-jq-migration/format-sensitivity.mjs'
  );
  const raw = { ...item([true, false, false, false]), request: 'key' };
  const worse = { ...raw, public: [false, true, true, true] };
  assert.equal(applySpan(raw, worse), raw);
  const unhelpful = { ...raw, held: Array(4).fill(false) };
  assert.equal(applySpan(raw, unhelpful), raw);
  const better = { ...raw, public: [true, true, false, false] };
  assert.deepEqual(applySpan(raw, better).public, better.public);
  const read = (file) =>
    JSON.parse(
      readFileSync(new URL('../benchmarks/fusion/fixtures/jmespath-jq-migration/' + file, import.meta.url)),
    );
  assert.deepEqual(
    await compare(read('grades.json'), read('span-observations.json')),
    read('span-results.json'),
  );
});
