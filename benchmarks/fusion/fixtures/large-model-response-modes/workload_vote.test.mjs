import assert from 'node:assert/strict';
import test from 'node:test';
import { render, classify } from './workload_vote.mjs';
import { score } from './workload_score.mjs';

test('rotations permute texts and map every displayed label back to its source', () => {
  for (const choices of [['A', 'B', 'C', 'D'], ['A', 'B', 'C', 'D', 'E']]) {
    const item = { choices, stem: 'Text', options: choices.map(k => 'text ' + k) };
    for (let shift = 0; shift < choices.length; shift++) {
      const { prompt, original } = render(item, shift);
      assert.equal(new Set(Object.values(original)).size, choices.length);
      for (const [label, source] of Object.entries(original)) {
        assert.ok(prompt.split('\n').includes(label + '. text ' + source));
        assert.equal(label === source, shift === 0);
      }
    }
  }
});

test('text routing uses only the visible request and exposes its fallback', () => {
  assert.equal(classify('What is the most likely continuation?'), 'llama');
  assert.equal(classify('Which item belongs here?'), 'qwen');
  assert.equal(classify('The child pauses. She'), 'llama');
  assert.equal(classify('The child pauses.'), null);
});

test('stability charges both lead ballots plus every witness, including a rejected switch', () => {
  const make = answer => ({ answer, usage: { prompt: 5, completion: 2 }, elapsedMs: 8 });
  const items = ['commonsense_qa', 'hellaswag'].map((task, i) => ({
    task, id: String(i), choices: ['A', 'B'], shift: 1, stem: 'Text.', nativeStem: 'Text.',
  }));
  const rows = new Map([['0', { original: { qwen: make('A'), llama: make('B') }, rotated: { qwen: make('B'), llama: make(null) } }],
    ['1', { original: { qwen: make('A'), llama: make('A') }, rotated: { qwen: make('A'), llama: make('B') } }]]);
  const all = score(items, rows, { 0: 'B', 1: 'A' }).all;
  assert.equal(all.stability.routes.witnessConfirmed.correct, 2);
  assert.equal(all.stability.routes.witnessConfirmed.calls, 6);
  assert.equal(all.original.coverage.neutral.fallbackTokens, 14);
  assert.equal(all.original.oracleCorrect, 2);
  assert.equal(all.stability.pairs.witness_vs_original.rescued, 1);
});
