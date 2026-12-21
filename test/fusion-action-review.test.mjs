import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPendingChoices, reviewPendingChoicesByStrength } from '../scripts/fusion-action-review.mjs';

const answer = content => ({ finish_reason: 'stop', message: { role: 'assistant', content } });
const call = (name, args, id = 'opaque') => ({ id, type: 'function', function: { name, arguments: args } });
const batch = (...calls) => ({ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: calls, reasoning_content: 'private' } });
const response = choice => ({ choices: [answer(JSON.stringify({ choice }))] });
const base = {
  conversation: 'User asked about moving both appointments. No confirmation yet.',
  candidates: [answer('Which times work?'), batch(call('lookup', '{"date":"Monday"}'), call('lookup', '{"date":"Friday"}', 'opaque2'))],
  functions: [{ name: 'lookup', description: 'Find open slots', parameters: { type: 'object' }, metadata: 'private' }],
  reviewers: ['primary', 'peer'],
};

test('sends the full caller view and both alternatives as inert data and preserves candidate identity', async () => {
  const before = structuredClone(base);
  const result = await reviewPendingChoices({ ...base, complete(body) {
    assert.deepEqual(Object.keys(body).sort(), ['messages', 'model', 'stream']);
    assert.equal(body.model, 'primary');
    const quoted = JSON.parse(body.messages[1].content);
    assert.equal(quoted.conversation, base.conversation);
    assert.deepEqual(quoted.functions, [{ name: 'lookup', description: 'Find open slots', parameters: { type: 'object' } }]);
    assert.deepEqual(quoted.A, { text: 'Which times work?' });
    assert.deepEqual(quoted.B, { text: '', calls: base.candidates[1].message.tool_calls.map(c => c.function) });
    assert.doesNotMatch(body.messages[1].content, /opaque|private/);
    return response('B');
  } });
  assert.deepEqual(base, before);
  assert.deepEqual(result, { status: 'selected', index: 1, model: 'primary', calls: 1 });
});

test('consults the peer only after explicit insufficient evidence, preserving the same input', async () => {
  for (const choice of ['A', 'B', 'insufficient']) {
    const requests = [];
    const result = await reviewPendingChoices({ ...base, complete(body) {
      requests.push(body);
      return response(requests.length === 1 ? 'insufficient' : choice);
    } });
    assert.deepEqual(requests.map(r => r.model), base.reviewers);
    assert.deepEqual(requests[0].messages, requests[1].messages);
    assert.equal(result.calls, 2);
    assert.equal(result.index, { A: 0, B: 1, insufficient: null }[choice]);
    assert.equal(result.status, choice === 'insufficient' ? 'insufficient' : 'selected');
  }
});

test('refusals, malformed decisions, partial responses and provider failures terminate review', async () => {
  for (const bad of [
    { error: {}, ...response('insufficient') }, { choices: [] }, { choices: [answer('{}'), answer('{}')] },
    { choices: [{ ...answer('{"choice":"insufficient"}'), finish_reason: 'content_filter' }] },
    { choices: [{ finish_reason: 'stop', message: { ...answer('{"choice":"insufficient"}').message, refusal: 'declined' } }] },
    { choices: [answer('{"choice":"A","choice":"insufficient"}')] }, { choices: [answer('{"choice":"A","why":"test"}')] },
    { choices: [batch(call('unused', '{}'))] }, { choices: [answer('undecided')] },
  ]) {
    assert.deepEqual(await reviewPendingChoices({ ...base, complete: () => bad }),
      { status: 'unavailable', index: null, model: 'primary', calls: 1 });
  }
  const failure = new Error('provider unavailable');
  await assert.rejects(reviewPendingChoices({ ...base, complete: body => { assert.equal(body.model, 'primary'); throw failure; } }), failure);
});

test('validates all input before contacting a reviewer', async () => {
  const duplicate = [batch(call('lookup', '{"a":2,"b":1}')), batch(call('lookup', '{ "b":1, "a":2 }'))];
  for (const override of [
    { candidates: [answer('x'), batch(call('lookup', '{}', ''))] },
    { candidates: [answer('x'), batch(call('lookup', '{}'), call('lookup', '{}'))] },
    { candidates: duplicate }, { candidates: [answer('x'), batch(call('bad', '{'))] },
    { candidates: [answer('x'), { ...answer('partial'), finish_reason: 'length' }] },
    { candidates: [answer('x'), { finish_reason: 'stop', message: { role: 'assistant', content: 'x', refusal: 'declined' } }] },
    { maxInputChars: 20 }, { reviewers: ['p', 'p'] }, { reviewers: [] }, { reviewers: ['clawrouter/fusion'] },
    { candidates: Array(2) }, { functions: [null] },
  ]) await assert.rejects(reviewPendingChoices({ ...base, ...override, complete: () => assert.fail('unexpected call') }), e => e.code !== 'ERR_ASSERTION');
});

test('keeps distinct large integers and their original wire spelling', async () => {
  const candidates = ['9007199254740992', '9007199254740993'].map(id => batch(call('lookup', '{"id":' + id + '}')));
  const review = await reviewPendingChoices({ ...base, candidates, complete(body) {
    assert.match(body.messages[1].content, /9007199254740993/);
    return response('A');
  } });
  assert.equal(review.index, 0);
});

test('maps swapped decisions to the original candidates and consults the peer on conflict or two abstentions', async () => {
  for (const first of ['A', 'B', 'insufficient']) for (const reversed of ['A', 'B', 'insufficient']) {
    for (const peer of ['A', 'B', 'insufficient']) {
      const requests = [];
      const votes = [first, reversed, peer];
      const review = await reviewPendingChoices({ ...base, checkOrder: true, complete(body) {
        requests.push(body);
        return response(votes[requests.length - 1]);
      } });
      const index = { A: 0, B: 1, insufficient: null };
      const a = index[first], b = reversed === 'insufficient' ? null : 1 - index[reversed];
      const tie = (a === null && b === null) || (a !== null && b !== null && a !== b);
      assert.equal(review.index, tie ? (index[peer] ?? a) : (a ?? b));
      assert.equal(review.calls, tie ? 3 : 2);
      assert.equal(review.status, review.index === null ? 'insufficient' : 'selected');
      assert.equal(review.model, review.index === null ? null : tie && peer !== 'insufficient' ? 'peer' : 'primary');
      assert.deepEqual(requests.map(r => r.model), tie ? ['primary', 'primary', 'peer'] : ['primary', 'primary']);
      const [original, swapped] = requests.map(r => JSON.parse(r.messages[1].content));
      assert.deepEqual(swapped, { ...original, A: original.B, B: original.A });
      if (tie) assert.deepEqual(requests[2].messages, requests[0].messages);
    }
  }
});

test('an unavailable decision at any stage stops the order check', async () => {
  for (const stop of [0, 1, 2]) {
    let calls = 0;
    const review = await reviewPendingChoices({ ...base, checkOrder: true, complete() {
      return calls++ === stop ? { choices: [{ ...answer(''), finish_reason: 'content_filter' }] } : response('A');
    } });
    assert.equal(calls, stop + 1);
    assert.equal(review.status, 'unavailable');
    assert.equal(review.index, null);
  }
  await assert.rejects(reviewPendingChoices({ ...base, checkOrder: true, reviewers: ['primary'], complete: () => assert.fail() }), TypeError);
});

test('strength review keeps strong preferences and gives a reversed peer a chance on a slight preference or tie', async () => {
  const labels = ['strong_A', 'strong_B', 'slight_A', 'slight_B', 'insufficient'];
  for (const first of labels) for (const second of labels) {
    const bodies = [];
    const review = await reviewPendingChoicesByStrength({ ...base, complete(body) {
      bodies.push(body);
      return response(bodies.length === 1 ? first : second);
    } });
    const stop = first.startsWith('strong');
    const usePeer = !stop && (first === 'insufficient' || second.startsWith('strong'));
    const selected = usePeer ? second : first;
    const expected = selected === 'insufficient' ? null : Number(selected.endsWith(usePeer ? 'A' : 'B'));
    assert.equal(review.calls, stop ? 1 : 2);
    assert.equal(review.index, expected);
    assert.equal(review.model, expected === null ? null : base.reviewers[Number(usePeer)]);
    assert.equal(review.strength, expected === null ? undefined : selected.split('_')[0]);
    if (!stop) {
      const [a, b] = bodies.map(body => JSON.parse(body.messages[1].content));
      assert.deepEqual(b, { ...a, A: a.B, B: a.A });
    }
  }
});

test('strength and binary verdicts have separate contracts; a failed peer terminates review', async () => {
  assert.equal((await reviewPendingChoicesByStrength({ ...base, complete: () => response('A') })).status, 'unavailable');
  assert.equal((await reviewPendingChoices({ ...base, complete: () => response('strong_A') })).status, 'unavailable');
  const reviews = ['slight_A', 'unparseable'];
  assert.deepEqual(await reviewPendingChoicesByStrength({ ...base, reviewers: ['solo', 'solo'], complete: () => response(reviews.shift()) }),
    { status: 'unavailable', index: null, model: 'solo', calls: 2 });
  await assert.rejects(reviewPendingChoicesByStrength({ ...base, checkOrder: true, complete: () => assert.fail() }), TypeError);
});

test('the first presentation can change without reordering the caller’s candidates', async () => {
  const cases = [
    [reviewPendingChoices, false, ['B'], [1], 0],
    [reviewPendingChoices, false, ['insufficient', 'A'], [1, 1], 1],
    [reviewPendingChoices, true, ['A', 'B'], [1, 0], 1],
    [reviewPendingChoices, true, ['A', 'A', 'B'], [1, 0, 1], 0],
    [reviewPendingChoicesByStrength, false, ['strong_A'], [1], 1],
    [reviewPendingChoicesByStrength, false, ['slight_A', 'strong_A'], [1, 0], 0],
  ];
  const original = structuredClone(base.candidates);
  for (const [run, checkOrder, labels, expectedOrder, expectedIndex] of cases) {
    const seen = [];
    const result = await run({ ...base, checkOrder, firstPresentedIndex: 1, complete(body) {
      const data = JSON.parse(body.messages[1].content);
      seen.push(data.A.calls ? 1 : 0);
      return response(labels[seen.length - 1]);
    } });
    assert.deepEqual(seen, expectedOrder);
    assert.equal(result.index, expectedIndex);
    assert.deepEqual(base.candidates, original);
  }
  for (const invalid of [true, '1', -1, 2, null]) {
    await assert.rejects(reviewPendingChoicesByStrength({ ...base, firstPresentedIndex: invalid, complete: () => assert.fail() }), TypeError);
  }
});

test('an early peer preserves decisive choices across both initial orders and short-circuits on agreement', async () => {
  for (const start of [0, 1]) for (const a of ['A', 'B', 'insufficient']) {
    for (const b of ['A', 'B', 'insufficient']) for (const peer of ['A', 'B', 'insufficient']) {
      async function run(checkOrder) {
        const calls = [];
        const output = await reviewPendingChoices({ ...base, firstPresentedIndex: start, checkOrder, complete(body) {
          const data = JSON.parse(body.messages[1].content);
          const reversed = Number(Boolean(data.A.calls)) !== start;
          calls.push([body.model, reversed]);
          return response(body.model === 'peer' ? peer : reversed ? b : a);
        } });
        return { calls, output };
      }
      const standard = await run(true), early = await run('peer-first');
      assert.equal(early.output.index, standard.output.index);
      assert.equal(early.output.status, standard.output.status);
      const agree = a !== 'insufficient' && a === peer;
      assert.deepEqual(early.calls, agree ? [['primary', false], ['peer', false]] :
        [['primary', false], ['peer', false], ['primary', true]]);
      assert.equal(early.output.calls, early.calls.length);
    }
  }
});

test('the early peer can terminate the review before the reversed primary read', async () => {
  for (const position of [1, 2, 3]) {
    let calls = 0;
    const out = await reviewPendingChoices({ ...base, checkOrder: 'peer-first', complete() {
      if (++calls === position) return { choices: [{ ...answer('filtered'), finish_reason: 'content_filter' }] };
      return response(calls === 1 ? 'A' : 'B');
    } });
    assert.equal(calls, position);
    assert.equal(out.status, 'unavailable');
    assert.equal(out.index, null);
  }
  await assert.rejects(reviewPendingChoicesByStrength({ ...base, checkOrder: 'peer-first', complete: () => assert.fail() }), TypeError);
});

test('schema mode asks for exactly the verdicts accepted by each reviewer', async () => {
  for (const [review, labels, pick] of [
    [reviewPendingChoices, ['A', 'B', 'insufficient'], 'A'],
    [reviewPendingChoicesByStrength, ['strong_A', 'strong_B', 'slight_A', 'slight_B', 'insufficient'], 'strong_A'],
  ]) {
    const requests = [];
    const out = await review({ ...base, structuredOutput: true, complete(body) {
      requests.push(body);
      assert.deepEqual(body.response_format, { type: 'json_schema', json_schema: { name: 'fusion_preference', strict: true,
        schema: { type: 'object', properties: { choice: { type: 'string', enum: labels } }, required: ['choice'], additionalProperties: false } } });
      // Each dispatch receives a fresh schema, including when a client mutates the object it sends.
      body.response_format.json_schema.schema.properties.choice.enum.length = 0;
      return response(requests.length === 1 ? 'insufficient' : pick);
    } });
    assert.equal(out.status, 'selected');
    assert.equal(out.calls, 2);
  }
  await assert.rejects(reviewPendingChoices({ ...base, structuredOutput: 1, complete: () => assert.fail() }), TypeError);
});

test('a provider rejection in schema mode does not retry with a different contract', async () => {
  let calls = 0;
  const rejected = new Error('unsupported response format');
  await assert.rejects(reviewPendingChoicesByStrength({ ...base, structuredOutput: true, complete() { calls++; throw rejected; } }), rejected);
  assert.equal(calls, 1);
});

test('only a checked pass over a checked failure settles a review, in the original candidate order', async () => {
  for (const review of [reviewPendingChoices, reviewPendingChoicesByStrength]) {
    for (const a of ['pass', 'fail', 'unknown']) for (const b of ['pass', 'fail', 'unknown']) {
      let calls = 0;
      const out = await review({ ...base, firstPresentedIndex: 1, requirementResults: [a, b], complete(body) {
        calls++;
        assert.ok(!JSON.parse(body.messages[1].content).requirementResults);
        return response(review === reviewPendingChoices ? 'A' : 'strong_A');
      } });
      const decisive = a === 'pass' && b === 'fail' || a === 'fail' && b === 'pass';
      if (decisive) assert.deepEqual(out, { status: 'selected', index: a === 'pass' ? 0 : 1, model: null, calls: 0, basis: 'requirement' });
      else assert.equal(out.index, 1);
      assert.equal(calls, decisive ? 0 : 1);
    }
  }
});

test('invalid checks and unfinished proposals fail before a checked shortcut can select them', async () => {
  const complete = () => assert.fail('unexpected request');
  for (const results of [[], Array(2), ['pass', false], ['pass', 'fail', 'pass'], null]) {
    await assert.rejects(reviewPendingChoices({ ...base, complete, requirementResults: results }), TypeError);
  }
  await assert.rejects(reviewPendingChoicesByStrength({ ...base, complete, requirementResults: ['pass', 'fail'],
    candidates: [{ ...answer('partial'), finish_reason: 'length' }, answer('other')] }), TypeError);
});
