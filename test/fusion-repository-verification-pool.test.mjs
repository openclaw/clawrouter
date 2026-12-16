import assert from 'node:assert/strict';
import test from 'node:test';
import {runRepositoryPool} from '../scripts/fusion-repository-verification-pool.mjs';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
};
async function flush() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

test('two workers bound concurrency and return results in repository order', async () => {
  const gates = Array.from({length: 3}, deferred), started = [], ended = [];
  let active = 0, peak = 0;
  const workers = ['first', 'second'], items = ['a', 'b', 'c'];
  const pending = runRepositoryPool(workers, items, async (worker, item, index) => {
    started.push([worker, item]); peak = Math.max(peak, ++active);
    await gates[index].promise; active--; ended.push(item); return item;
  });
  workers[0] = 'mutated'; items[2] = 'mutated';
  await flush(); assert.deepEqual(started, [['first', 'a'], ['second', 'b']]);
  gates[1].resolve(); await flush(); assert.deepEqual(started[2], ['second', 'c']);
  gates[2].resolve(); await flush(); gates[0].resolve();
  assert.deepEqual(await pending, ['a', 'b', 'c']); assert.deepEqual(ended, ['b', 'c', 'a']); assert.equal(peak, 2);
});

test('a failure prevents queued work and waits for the active sibling', async () => {
  const gates = [deferred(), deferred()], started = [], failure = Error('native failure'); let finished = false;
  const pending = runRepositoryPool([0, 1], [0, 1, 2], async (_worker, item) => {
    started.push(item); await gates[item].promise; return item;
  }).then(value => ({value}), error => ({error})).then(result => { finished = true; return result; });
  await flush(); gates[0].reject(failure); await flush();
  assert.deepEqual(started, [0, 1]); assert.equal(finished, false);
  gates[1].resolve(); assert.equal((await pending).error, failure); assert.deepEqual(started, [0, 1]);
});

test('abort prevents queued work but does not leave physical checks running', async () => {
  const gates = [deferred(), deferred()], stop = new AbortController(), reason = Error('cancelled');
  const started = []; let finished = false;
  const pending = runRepositoryPool([0, 1], [0, 1, 2], async (_worker, item) => {
    started.push(item); await gates[item].promise;
  }, {signal: stop.signal}).then(value => ({value}), error => ({error})).then(result => { finished = true; return result; });
  await flush(); stop.abort(reason); gates[0].resolve(); await flush();
  assert.deepEqual(started, [0, 1]); assert.equal(finished, false);
  gates[1].resolve(); assert.equal((await pending).error, reason);
  let calls = 0;
  await assert.rejects(runRepositoryPool([0], [0], () => { calls++; }, {signal: stop.signal}), error => error === reason);
  assert.equal(calls, 0);
});

test('invalid pool configuration sends no work and one worker remains serial', async () => {
  let calls = 0;
  for (const workers of [[], [0, 1, 2, 3], null]) await assert.rejects(runRepositoryPool(workers, [0], () => { calls++; }));
  await assert.rejects(runRepositoryPool([0], null, () => { calls++; }));
  await assert.rejects(runRepositoryPool([0], [0], () => { calls++; }, {signal: {}}));
  assert.equal(calls, 0);
  const events = [];
  assert.deepEqual(await runRepositoryPool([0], [1, 2], async (_worker, item) => {
    events.push(item); await Promise.resolve(); return item * 2;
  }), [2, 4]);
  assert.deepEqual(events, [1, 2]);
});


test('three workers launch three checks and keep the fourth queued', async () => {
  const gates = Array.from({length: 4}, deferred), started = [];
  const pending = runRepositoryPool([0, 1, 2], [0, 1, 2, 3], async (worker, item) => {
    started.push([worker, item]); await gates[item].promise; return item;
  });
  await flush(); assert.deepEqual(started, [[0, 0], [1, 1], [2, 2]]);
  gates[2].resolve(); await flush(); assert.deepEqual(started[3], [2, 3]);
  for (const gate of gates) gate.resolve();
  assert.deepEqual(await pending, [0, 1, 2, 3]);
});
