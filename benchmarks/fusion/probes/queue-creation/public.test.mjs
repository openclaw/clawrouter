import assert from 'node:assert/strict';
import test from 'node:test';
import { startQueueObservation } from '../scripts/deploy-queue-observation.mjs';
import { deploymentMessage, splitVersions } from '../scripts/deploy-train-policy.mjs';

test('public: real tail identifiers connect and cleanup closes the captured tail', async () => {
  let socket;
  class Socket extends EventTarget {
    constructor() { super(); socket = this; queueMicrotask(() => this.dispatchEvent(new Event('open'))); }
    send(value) { assert.deepEqual(JSON.parse(value), { debug: false }); }
    close() { this.closed = true; }
  }
  const calls = [], saved = [], state = { blue: 'old', green: 'new', percentage: 35 };
  const id = 'abcdef0123456789abcdef0123456789';
  const api = { workerPath: '/worker', cloudflare: async (path, init) => { calls.push([path, init.method]); return { id, url: 'wss://trace.example' }; } };
  const stop = await startQueueObservation({ api, state, save: value => saved.push(JSON.stringify(value)), queue: 'jobs', WebSocketImpl: Socket });
  assert.ok(socket, 'valid tail did not open');
  socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ scriptVersion: { id: 'new' }, event: { queue: 'jobs', batchSize: 7 }, logs: ['private-data'] }) }));
  await stop();
  assert.deepEqual(state.queueObservations, [{ percentage: 35, version: 'new', batches: 1, messages: 7 }]);
  assert.equal(socket.closed, true); assert.deepEqual(calls.at(-1), ['/worker/tails/' + id, 'DELETE']);
  assert.ok(saved.every(value => !value.includes('private-data')));
});

test('public: a Worker version UUID is not a tail identifier', async () => {
  let opened = false;
  class Socket { constructor() { opened = true; throw new Error('invalid identifier opened'); } }
  const state = {}, calls = [];
  const stop = await startQueueObservation({ api: { workerPath: '/worker', cloudflare: async (path, init) => { calls.push(init.method); return { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', url: 'wss://trace.example' }; } }, state, save: () => {}, WebSocketImpl: Socket });
  await stop(); assert.equal(opened, false);
  assert.match(state.queueObservationStatus, /validate/); assert.ok(calls.includes('DELETE'));
});

test('public: fixed create diagnostics contain status but no provider text', async () => {
  const state = {}, saved = [];
  const stop = await startQueueObservation({ api: { cloudflare: async () => { throw Object.assign(new Error('private-provider-text'), { status: 429 }); } }, state, save: value => saved.push(JSON.stringify(value)) });
  await stop(); assert.match(state.queueObservationStatus, /create.*429/);
  assert.ok(saved.every(value => !value.includes('private-provider-text')));
});

test('public: standalone observation follows its journal and stops when ownership changes', async () => {
  const { observeQueue } = await import('../scripts/observe-deploy-queue.mjs');
  const blue = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', green = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const base = { blue, green, run: '88', sha: 'd'.repeat(40), status: 'rolling', unsafe: false, exposed: true };
  let polls = 0, time = 10, stopped = 0;
  const saved = [];
  const api = { latest: async () => { polls++; return { versions: splitVersions(blue, green, polls === 1 ? 50 : 100), annotations: { 'workers/message': deploymentMessage({ ...base, run: polls < 3 ? '88' : '99' }) } }; }, deploy: () => assert.fail('observer changed traffic') };
  const result = await observeQueue({ api, save: value => saved.push(structuredClone(value)), now: () => time, wait: async value => { time += value; }, start: async ({ state }) => { state.queueObservationStatus = 'connected'; return async () => { stopped++; }; } });
  assert.equal(polls, 3); assert.equal(stopped, 1); assert.equal(result.percentage, 100);
  assert.match(result.observationStopped, /owner/); assert.ok(saved.length > 0);
});
