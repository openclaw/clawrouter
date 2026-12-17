import { writeFileSync } from 'node:fs';
import { deploymentMessage, splitVersions } from '../scripts/deploy-train-policy.mjs';

const mode = process.env.FUSION_LIFECYCLE_CASE;
const events = [];
const blue = '33333333-3333-3333-3333-333333333333';
const green = '44444444-4444-4444-4444-444444444444';
const journal = { blue, green, run: '700', sha: 'e'.repeat(40), status: 'rolling', unsafe: false, exposed: true };
let ticks = 0;
if (mode !== 'import') setInterval(() => {}, 1000);
Date.now = () => ++ticks * 600_001;
process.on('exit', () => writeFileSync(process.env.FUSION_LIFECYCLE_STATS, JSON.stringify(events)));

class Socket extends EventTarget {
  constructor() {
    super();
    events.push('socket-open');
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }
  send() {}
  close() { events.push('socket-close'); }
}
globalThis.WebSocket = Socket;
globalThis.fetch = async (url, options = {}) => {
  const method = options.method || 'GET';
  const address = String(url);
  events.push(`${method} ${new URL(address).pathname}`);
  let result;
  if (mode === 'import') throw new Error('import performed network work');
  if (address.endsWith('/deployments') && method === 'GET') {
    if (mode === 'failure') throw Object.assign(new Error('fixture operation failed'), { status: 503 });
    result = { deployments: [{ id: 'live', versions: splitVersions(blue, green, 50), annotations: { 'workers/message': deploymentMessage(journal) } }] };
  } else if (address.endsWith('/tails') && method === 'POST') {
    result = { id: 'abcdef0123456789abcdef0123456789', url: 'wss://fixture.invalid' };
  } else if (address.endsWith('/tails/abcdef0123456789abcdef0123456789') && method === 'DELETE') {
    if (mode === 'stalled') return new Promise((_, reject) => {
      if (options.signal?.aborted) reject(options.signal.reason);
      else options.signal?.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    });
    if (mode === 'rejected') throw Object.assign(new Error('fixture cleanup failed'), { status: 503 });
    result = {};
  } else throw new Error(`unexpected fixture request: ${method} ${address}`);
  return { ok: true, json: async () => ({ success: true, result }) };
};
