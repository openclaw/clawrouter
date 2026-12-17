import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { main } from '../scripts/observe-deploy-queue.mjs';
import { deploymentMessage, splitVersions } from '../scripts/deploy-train-policy.mjs';

test('CLI derives the journal without requiring its output receipt as input', async () => {
  const dir = mkdtempSync('.artifacts/cli-');
  const receipt = `${dir}/receipt.json`, summary = `${dir}/summary.md`;
  const previous = { fetch: globalThis.fetch, WebSocket: globalThis.WebSocket, now: Date.now, log: console.log };
  const blue = '33333333-3333-3333-3333-333333333333', green = '44444444-4444-4444-4444-444444444444';
  const journal = { blue, green, run: '700', sha: 'e'.repeat(40), status: 'rolling', unsafe: false, exposed: true };
  const calls = [];
  let ticks = 0, closed = 0;
  class Socket extends EventTarget {
    constructor() { super(); queueMicrotask(() => this.dispatchEvent(new Event('open'))); }
    send() {}
    close() { closed++; }
  }
  try {
    assert.equal(existsSync(receipt), false);
    globalThis.WebSocket = Socket;
    Date.now = () => ++ticks * 600_001;
    console.log = () => {};
    globalThis.fetch = async (url, init) => {
      calls.push([String(url), init.method]);
      let result;
      if (String(url).endsWith('/deployments') && init.method === 'GET') {
        result = { deployments: [{ id: 'live', versions: splitVersions(blue, green, 50), annotations: { 'workers/message': deploymentMessage(journal) } }] };
      } else if (String(url).endsWith('/tails') && init.method === 'POST') {
        result = { id: 'abcdef0123456789abcdef0123456789', url: 'wss://fixture.invalid' };
      } else if (String(url).endsWith('/tails/abcdef0123456789abcdef0123456789') && init.method === 'DELETE') {
        result = {};
      } else assert.fail(`unexpected request: ${init.method} ${url}`);
      return { ok: true, json: async () => ({ success: true, result }) };
    };
    await main({ QUEUE_RECEIPT_PATH: receipt, GITHUB_STEP_SUMMARY: summary, CLOUDFLARE_ACCOUNT_ID: 'fixture', CLOUDFLARE_API_TOKEN: 'fixture-token' });
    const saved = JSON.parse(readFileSync(receipt, 'utf8'));
    assert.equal(saved.blue, blue);
    assert.equal(saved.green, green);
    assert.equal(saved.percentage, 50);
    assert.match(readFileSync(summary, 'utf8'), /Queue/i);
    assert.equal(closed, 1);
    assert.ok(calls.some(([url, method]) => url.endsWith('/deployments') && method === 'GET'));
    assert.ok(calls.some(([url, method]) => url.endsWith('/tails/abcdef0123456789abcdef0123456789') && method === 'DELETE'));
  } finally {
    globalThis.fetch = previous.fetch;
    globalThis.WebSocket = previous.WebSocket;
    Date.now = previous.now;
    console.log = previous.log;
    rmSync(dir, { recursive: true });
  }
});
