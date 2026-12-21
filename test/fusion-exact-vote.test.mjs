import assert from 'node:assert/strict';
import test from 'node:test';
import { runExactVote } from '../scripts/fusion-exact-vote.mjs';
import { replayFusionVote } from '../scripts/replay-fusion-vote.mjs';

const choices = ['A', 'B', 'C', 'D'];
function panel(weights) {
  return { version: 1, choices: [...choices], workers: weights.map((weight, i) => ({ id: String(i), weight, priority: weights.length - i })) };
}

test('certificate preserves full votes for every six-worker answer and abstention pattern', async () => {
  for (const weights of [[1, 1, 1, 1, 1, 1], [61, 74, 9, 67, 0, 0], [0, 0, 0, 0, 0, 1]]) {
    const input = panel(weights);
    for (let code = 0; code < 5 ** 6; code++) {
      let value = code;
      const answers = weights.map(() => { const digit = value % 5; value = Math.floor(value / 5); return choices[digit] ?? null; });
      // Independent integer oracle, including priority-based ties and abstention.
      const totals = choices.map(choice => answers.reduce((sum, answer, i) => sum + (answer === choice ? weights[i] : 0), 0));
      const ranks = choices.map(choice => Math.min(...answers.flatMap((answer, i) => answer === choice ? [input.workers[i].priority] : [])));
      const candidates = choices.map((_, i) => i).filter(i => ranks[i] !== Infinity);
      candidates.sort((a, b) => totals[b] - totals[a] || ranks[a] - ranks[b]);
      const expected = candidates.length ? choices[candidates[0]] : null;
      const result = await runExactVote(input, id => answers[Number(id)]);
      assert.equal(result.answer, expected, `${weights}/${answers}`);
    }
  }
});

test('ties, rounding boundaries and tiny weights do not permit unsafe early exit', async () => {
  for (const weights of [[0.1, 0.2, 0.3], [1, 1 - Number.EPSILON], [1e-300, 1e-300]]) {
    const input = panel(weights);
    const answers = weights.map((_, i) => i === weights.length - 1 ? 'B' : 'A');
    const result = await runExactVote(input, id => answers[Number(id)]);
    const full = await runExactVote(input, id => answers[Number(id)], { earlyStop: false });
    assert.equal(result.answer, full.answer);
    assert.equal(result.complete, true);
  }
});

test('calls are lazy, input is copied, and provider errors stop execution', async () => {
  const input = panel([3, 1, 1]);
  const called = [];
  const result = await runExactVote(input, id => {
    called.push(id);
    input.workers[1].weight = 100;
    input.choices[0] = 'changed';
    return 'A';
  });
  assert.deepEqual(called, ['0']);
  assert.deepEqual(result, { answer: 'A', called: ['0'], complete: false });
  const failed = [];
  await assert.rejects(runExactVote(panel([1, 1]), id => { failed.push(id); throw new Error('upstream'); }), /upstream/);
  assert.deepEqual(failed, ['0']);
});

test('reject malformed panels and answers', async () => {
  for (const input of [panel([-1]), panel([0]), panel([Infinity]), panel([Number.MAX_VALUE, Number.MAX_VALUE]),
    { ...panel([1]), choices: ['A', 'A'] }, { ...panel([1]), workers: Array(65).fill({ id: 'x', weight: 1, priority: 0 }) },
    { ...panel([1, 1]), workers: [{ id: 'x', weight: 1, priority: 0 }, { id: 'x', weight: 1, priority: 1 }] }]) {
    await assert.rejects(runExactVote(input, () => 'A'), /invalid_vote/);
  }
  await assert.rejects(runExactVote(panel([1]), () => undefined), /invalid_vote_answer/);
  await assert.rejects(runExactVote(panel([1]), () => 'unknown'), /invalid_vote_answer/);
});

test('replay verifies full answers and accounts only for calls the certificate needs', async () => {
  const input = { ...panel([3, 1, 1]), cases: [
    { answers: ['A', 'B', 'B'], costs: [2, 3, 4] },
    { answers: [null, 'B', 'B'], costs: [2, 3, 4] },
  ] };
  assert.deepEqual(await replayFusionVote(input), { cases: 2, earlyStopped: 1, meanCalls: 2,
    meanCost: 5.5, fullPanelMeanCost: 9, answerMismatches: 0 });
  input.cases[0].answers[2] = 'invalid skipped answer';
  await assert.rejects(replayFusionVote(input), /invalid_vote_answer/);
  input.cases[0].costs[0] = -1;
  await assert.rejects(replayFusionVote(input), /invalid_vote_case/);
});


test('adaptive selection preserves every six-worker vote against the integer oracle', async () => {
  const weights = [61, 74, 9, 67, 0, 0];
  const input = panel(weights);
  for (let code = 0; code < 5 ** 6; code++) {
    let value = code;
    const answers = weights.map(() => { const digit = value % 5; value = Math.floor(value / 5); return choices[digit] ?? null; });
    const totals = choices.map(choice => answers.reduce((sum, answer, i) => sum + (answer === choice ? weights[i] : 0), 0));
    const ranks = choices.map(choice => Math.min(...answers.flatMap((answer, i) => answer === choice ? [input.workers[i].priority] : [])));
    const candidates = choices.map((_, i) => i).filter(i => ranks[i] !== Infinity);
    candidates.sort((a, b) => totals[b] - totals[a] || ranks[a] - ranks[b]);
    const result = await runExactVote(input, id => answers[Number(id)], {
      selectNext: ({ observed, remaining }) => observed.at(-1)?.answer === 'A' ? remaining[0] : remaining.at(-1),
    });
    assert.equal(result.answer, candidates.length ? choices[candidates[0]] : null, String(answers));
  }
});

test('adaptive arrival order retains canonical floating-point sums', async () => {
  const input = panel([1e16, 1, 1, 1e16, 2]);
  const answers = ['A', 'A', 'A', 'B', 'B'];
  const full = await runExactVote(input, id => answers[Number(id)], { earlyStop: false });
  const adaptive = await runExactVote(input, id => answers[Number(id)], {
    selectNext: ({ remaining }) => remaining.at(-1),
  });
  assert.equal(full.answer, 'B');
  assert.equal(adaptive.answer, full.answer);
  assert.equal(adaptive.complete, true);
});

test('selection snapshots are frozen and only expose observed answers and remaining IDs', async () => {
  const snapshots = [];
  await runExactVote(panel([1, 1]), () => 'A', { selectNext: state => {
    snapshots.push(state);
    assert.deepEqual(Object.keys(state), ['observed', 'remaining']);
    assert.throws(() => state.remaining.pop(), TypeError);
    assert.throws(() => state.observed.push({ id: 'fake', answer: 'B' }), TypeError);
    if (state.observed.length) assert.throws(() => { state.observed[0].answer = 'B'; }, TypeError);
    return state.remaining[0];
  } });
  assert.deepEqual(snapshots[0], { observed: [], remaining: ['0', '1'] });
  assert.deepEqual(snapshots[1], { observed: [{ id: '0', answer: 'A' }], remaining: ['1'] });
});

test('invalid selections stop before invoking another worker', async () => {
  for (const selection of [undefined, null, 'unknown', Promise.resolve('0')]) {
    const called = [];
    await assert.rejects(runExactVote(panel([1, 1]), id => { called.push(id); return 'A'; }, {
      selectNext: () => selection,
    }), /invalid_vote_selection/);
    assert.deepEqual(called, []);
  }
  const called = [];
  await assert.rejects(runExactVote(panel([1, 1]), id => { called.push(id); return 'A'; }, {
    selectNext: () => '0',
  }), /invalid_vote_selection/);
  assert.deepEqual(called, ['0']);
  await assert.rejects(runExactVote(panel([1]), () => 'A', { selectNext: true }), /invalid_vote_input/);
});

test('adaptive replay can avoid a call without changing the canonical answer', async () => {
  const input = { ...panel([1, 1, 3]), cases: [{ answers: ['B', 'B', 'A'], costs: [2, 2, 3] }] };
  const fixed = await replayFusionVote(input);
  const adaptive = await replayFusionVote(input, { selectNext: ({ remaining }) => remaining.at(-1) });
  assert.equal(fixed.meanCalls, 3);
  assert.equal(adaptive.meanCalls, 1);
  assert.equal(adaptive.meanCost, 3);
  assert.equal(adaptive.answerMismatches, 0);
});


test('replay freezes the panel and all cases before invoking a selector', async () => {
  const input = { ...panel([3, 1, 1]), cases: [
    { answers: ['A', 'B', 'B'], costs: [1, 1, 1] },
    { answers: ['A', 'B', 'B'], costs: [1, 1, 1] },
  ] };
  const expected = await replayFusionVote(input);
  const actual = await replayFusionVote(input, { selectNext: ({ remaining }) => {
    input.workers[0].weight = 0;
    input.workers[1].id = 'changed';
    input.choices[0] = 'changed';
    input.cases[1].answers[0] = 'B';
    input.cases[1].costs[0] = 999;
    return remaining[0];
  } });
  assert.deepEqual(actual, expected);
});

test('an unseen higher-priority voter, including a zero-weight voter, can still settle a tie', async () => {
  const input = { version: 1, choices, workers: [
    { id: 'first', weight: 1, priority: 1 },
    { id: 'second', weight: 0, priority: 0 },
    { id: 'third', weight: 1, priority: 2 },
  ] };
  const answers = { first: 'A', second: 'B', third: 'B' };
  const result = await runExactVote(input, id => answers[id]);
  assert.equal(result.answer, 'B');
  assert.deepEqual(result.called, ['first', 'second', 'third']);
});

test('fractional weights retain the conservative lead check', async () => {
  const input = { version: 1, choices, workers: [
    { id: 'first', weight: 0.5, priority: 0 }, { id: 'second', weight: 0.5, priority: 1 },
  ] };
  const result = await runExactVote(input, id => id === 'first' ? 'A' : 'B');
  assert.equal(result.answer, 'A');
  assert.deepEqual(result.called, ['first', 'second']);
});

test('a reference choice requires two matching votes in either order', async () => {
  const input = { ...panel([1, 1]), choices: ['A', 'B', 'C'], referenceChoice: 'A' };
  for (const left of [...input.choices, null]) for (const right of [...input.choices, null]) {
    const answers = [left, right], votes = [input.referenceChoice, ...answers];
    const expected = input.choices.find(choice => votes.filter(v => v === choice).length >= 2) ?? null;
    for (const first of [0, 1]) {
      const selectNext = ({ remaining }) => remaining.includes(String(first)) ? String(first) : remaining[0];
      for (const earlyStop of [true, false]) {
        const r = await runExactVote(input, id => answers[Number(id)], { earlyStop, selectNext });
        assert.equal(r.answer, expected);
        const calls = earlyStop && answers[first] === 'A' ? 1 : 2;
        assert.equal(r.called.length, calls);
        assert.equal(r.complete, calls === 2);
      }
    }
  }
});

test('invalid reference panels fail before invoking a worker', async () => {
  for (const [weights, referenceChoice] of [[[1, 1], null], [[1, 1], 'outside'], [[1, 2], 'A'], [[1, 1, 1], 'A']]) {
    await assert.rejects(runExactVote({ ...panel(weights), referenceChoice }, () => assert.fail()), /invalid_vote_reference/);
  }
});
