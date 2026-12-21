import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPendingChoices } from '../scripts/fusion-action-review.mjs';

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
