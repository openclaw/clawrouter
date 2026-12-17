import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import { observeQueue } from '../scripts/observe-deploy-queue.mjs';
import { deploymentMessage, splitVersions } from '../scripts/deploy-train-policy.mjs';

test('observer failure exposes only fixed diagnostics to its caller', async () => {
  const blue = '33333333-3333-3333-3333-333333333333';
  const green = '44444444-4444-4444-4444-444444444444';
  const journal = { blue, green, run: '700', sha: 'e'.repeat(40), status: 'rolling', unsafe: false, exposed: true };
  let reads = 0, time = 0, stops = 0, failure, result;
  const saved = [];
  try {
    result = await observeQueue({
      api: { latest: async () => {
        if (++reads > 1) throw Object.assign(new Error('private-provider-detail'), { status: 503 });
        return { id: 'live', versions: splitVersions(blue, green, 50), annotations: { 'workers/message': deploymentMessage(journal) } };
      } },
      now: () => time,
      wait: async ms => { time += ms; },
      start: async () => async () => { stops++; },
      save: state => saved.push(structuredClone(state)),
    });
  } catch (error) { failure = error; }
  assert.equal(reads, 2);
  assert.equal(stops, 1);
  assert.ok(saved.length > 0);
  assert.equal(JSON.stringify(saved).includes('private-provider-detail'), false);
  if (result !== undefined) assert.equal(JSON.stringify(result).includes('private-provider-detail'), false);
  if (failure) {
    assert.equal(inspect(failure, { depth: 8 }).includes('private-provider-detail'), false);
  }
});

test('observer does not trust an upstream diagnostic prefix', async () => {
  const blue = '33333333-3333-3333-3333-333333333333';
  const green = '44444444-4444-4444-4444-444444444444';
  const journal = { blue, green, run: '700', sha: 'e'.repeat(40), status: 'rolling', unsafe: false, exposed: true };
  const upstream = Object.assign(new Error('Queue observation unavailable at latest: private-provider-detail', {
    cause: new Error('private-cause-detail'),
  }), { status: 503 });
  let stops = 0, failure, result;
  const saved = [];
  try {
    result = await observeQueue({
      api: { latest: async () => ({ id: 'live', versions: splitVersions(blue, green, 50), annotations: { 'workers/message': deploymentMessage(journal) } }) },
      now: () => 0,
      wait: async () => { throw upstream; },
      start: async () => async () => { stops++; },
      save: state => saved.push(structuredClone(state)),
    });
  } catch (error) { failure = error; }
  assert.equal(stops, 1);
  assert.ok(saved.length > 0);
  assert.doesNotMatch(inspect({ result, failure, saved }, { depth: 8 }), /private-(?:provider|cause)-detail/);
  if (failure) assert.notEqual(failure, upstream);
});
