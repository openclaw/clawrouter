import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { poolFusionLabelScores, selectFusionLabel } from '../scripts/fusion-label-scores.mjs';

const models = ['Qwen/Qwen1.5-110B-Chat', 'mistralai/Mixtral-8x22B-Instruct-v0.1', 'databricks/dbrx-instruct'];

function readings(vectors) {
  return models.map((model, m) => ({
    model, prompt: 'same question and ordered menu',
    scores: vectors[m].map((logprob, i) => ({ label: 'ABCD'[i], tokenId: 100 * m + i, logprob })),
  }));
}

test('pools complete scores by model and label, independent of input order', () => {
  const a = [.51, .01, .47, .01].map(Math.log);
  const b = [.01, .51, .47, .01].map(Math.log);
  const rows = readings([a, b, a]);
  const out = poolFusionLabelScores(rows);
  assert.equal(out.choice, 'C');
  assert.ok(Math.abs(out.support.C - .47) < 1e-12);
  assert.deepEqual(poolFusionLabelScores(rows.toReversed().map(r => ({ ...r, scores: r.scores.toReversed() }))), out);
});

test('keeps very negative log scores finite and breaks equal support in label order', () => {
  const same = [-10000, -10000, -10000, -10000];
  assert.deepEqual(poolFusionLabelScores(readings([same, same, same])), {
    choice: 'A', support: { A: .25, B: .25, C: .25, D: .25 },
  });
});

test('preserves the frozen label tie when two readers counterbalance Mixtral', () => {
  const a = [-1, -2, -2, -2];
  const b = [-2, -1, -2, -2];
  const out = poolFusionLabelScores(readings([a, b, a]));
  assert.equal(out.support.A, out.support.B);
  assert.equal(out.choice, 'A');
});

test('rejects incomplete scores, ambiguous identities and different prompts', () => {
  const same = [-1, -2, -3, -4];
  const mutations = [
    r => r.pop(), r => { r[1].model = r[0].model; }, r => { r[1].prompt += 'x'; },
    r => { r[0].scores.pop(); }, r => { r[1].scores[0].label = 'B'; },
    r => { r[2].scores[0].tokenId = r[2].scores[1].tokenId; },
    r => { r[2].scores[0].tokenId = [3, 7]; }, r => { r[0].scores[0].logprob = -Infinity; },
    r => { r[0].scores[0].logprob = 0.5; },
  ];
  for (const mutate of mutations) {
    const rows = readings([same, same, same]);
    mutate(rows);
    assert.throws(() => poolFusionLabelScores(rows), TypeError);
  }
});

test('batch stops at the first bad record without including input in the error', () => {
  const scores = [-1, -2, -3, -4];
  const valid = JSON.stringify(readings([scores, scores, scores]));
  const cli = fileURLToPath(new URL('../scripts/fusion-label-scores.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli], {
    input: [valid, 'sensitive invalid input', valid].join('\n'), encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout.trim().split('\n').length, 1);
  assert.equal(JSON.parse(result.stdout).choice, 'A');
  assert.equal(result.stderr.trim(), 'invalid fusion score record at line 2');
});

test('dispatches the first pair together and leaves the last callback unused on a decisive gap', async () => {
  const lean = [-1, -8, -8, -8];
  const rows = readings([lean, lean, [-8, -1, -8, -8]]);
  const { prompt } = rows[0];
  const calls = [];
  const firstPair = Promise.withResolvers();
  const decision = selectFusionLabel({ prompt, read: async request => {
    calls.push(request.model);
    assert.equal(request.prompt, prompt);
    assert.notEqual(request.model, models[2]);
    await firstPair.promise;
    return rows.find(r => r.model === request.model);
  } });
  assert.deepEqual(calls, models.slice(0, 2));
  firstPair.resolve();
  assert.deepEqual(await decision, { choice: poolFusionLabelScores(rows).choice, modelsUsed: calls });
});

test('reads DBRX at and near the bound, including when DBRX changes the winner', async () => {
  for (const delta of [0, 1e-16, -1e-16, -.03]) {
    const first = [Math.log(.375 - delta), Math.log(.625 + delta), -1000, -1000];
    const rows = readings([first, first, [0, -1000, -1000, -1000]]);
    const calls = [];
    const result = await selectFusionLabel({ prompt: rows[0].prompt, read: ({ model }) => {
      calls.push(model);
      return rows.find(r => r.model === model);
    } });
    assert.deepEqual(calls, models);
    assert.deepEqual(result, { choice: poolFusionLabelScores(rows).choice, modelsUsed: calls });
    if (delta === -.03) assert.equal(result.choice, 'A');
  }
});

test('propagates provider failures and refuses a response from a different reader or prompt', async () => {
  const neutral = [-2,-2,-2,-2];
  const rows = readings([neutral,neutral,neutral]);
  const { prompt } = rows[0];
  for (const field of ['model','prompt','scores']) {
    const calls = [];
    await assert.rejects(selectFusionLabel({ prompt, read: ({ model }) => {
      calls.push(model);
      return model === models[0] ? { ...rows[0], [field]: null } : rows[1];
    } }), TypeError);
    assert.deepEqual(calls, models.slice(0, 2));
  }
  const error = new Error('reader unavailable');
  await assert.rejects(selectFusionLabel({ prompt, read: ({ model }) => {
    if (model === models[2]) throw error;
    return rows.find(r => r.model === model);
  } }), e => e === error);
});
