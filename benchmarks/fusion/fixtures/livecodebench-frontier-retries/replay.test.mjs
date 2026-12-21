import assert from 'node:assert/strict';
import test from 'node:test';
import {summarize} from './replay.mjs';

test('same-family draws exclude the anchor and matched policies charge a rejected retry', async () => {
  const failed = {example: 'wrong', full: false}, pass = {example: 'pass', full: true};
  const models = {gpt4o: [pass, ...Array(9).fill(failed)], claude: Array(10).fill(pass)};
  const result = await summarize([{id: 'one', models}]);
  assert.equal(result.gpt4o.same.solved, 0.2);
  assert.equal(result.gpt4o.mixed.solved, 1);
  assert.equal(result.gpt4o.same.calls, 1.9);
  assert.equal(result.gpt4o.mixed.calls, 1.9);
  assert.deepEqual(result.gpt4o.wins, ['one']);
  assert.equal(result.claude.mixed.calls, 1);
});

test('a false public pass freezes the wrong anchor despite a correct alternative', async () => {
  const models = {gpt4o: Array(10).fill({example: 'pass', full: false}),
    claude: Array(10).fill({example: 'pass', full: true})};
  const result = await summarize([{id: 'two', models}]);
  assert.equal(result.gpt4o.falseAccept, 1);
  assert.equal(result.gpt4o.mixed.solved, 0);
  assert.equal(result.gpt4o.mixed.ceiling, 1);
});

test('published draw inventory reproduces both frozen panels', async () => {
  const {readFileSync} = await import('node:fs');
  const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const {rows} = load('./observations.json');
  const results = load('./results.json');
  assert.equal(new Set(rows.map(r => r.id)).size, 46);
  for (const [panel, n] of [['pilot', 6], ['transfer', 40]]) {
    const selected = rows.filter(r => r.panel === panel);
    assert.equal(selected.length, n);
    assert.deepEqual(await summarize(selected), results[panel]);
  }
});
