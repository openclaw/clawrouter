import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const clients = [];
export function nativeCodexClient(_limits, _binary, home) {
  const child = spawn(process.execPath, [new URL('idle-peer.mjs', import.meta.url).pathname], { stdio: ['pipe', 'ignore', 'ignore'] });
  const closed = new Promise(resolve => child.once('exit', resolve));
  const mode = process.env.NATIVE_PROBE_MODE, notifications = [], events = [];
  const value = { child, notifications, errors: [], events, closed: false, async close() {
    if (!value.closed) { child.kill('SIGTERM'); await closed; value.closed = true; }
  }, async rpc(method, args) {
    events.push(method);
    if ((mode === 'initialize-failure' && method === 'initialize') || (mode === 'resume-failure' && method === 'thread/resume')
      || (mode === 'turn-failure' && method === 'turn/start')) throw Object.assign(Error('PRIVATE_FIXTURE_ERROR_MUST_NOT_LEAK'), { status: 503 });
    if (method === 'initialize') return {};
    if (method === 'thread/resume' || method === 'thread/start') return { thread: { id: args.threadId || 'saved-thread' } };
    if (method === 'turn/start') {
      const text = args.input[0].text, match = text.match(/NATIVE_REHEARSAL_CASE:([^:]+):([^:]+):([^\n]+)/);
      const local = JSON.parse(readFileSync(new URL('../session.json', 'file://' + home + '/'), 'utf8'));
      const answer = createHash('sha256').update(local.seed + ':' + match[3] + ':' + match[1]).digest('hex');
      const turn = { id: 'fixture-turn-' + events.length, status: 'completed' };
      notifications.push({ method: 'turn/completed', params: { turn } }, { method: 'item/completed', params: { turnId: turn.id, item: { type: 'agentMessage', text: answer } } });
      return { turn };
    }
    throw Error('unexpected fixture RPC');
  } };
  clients.push(value); return value;
}
export const createdClients = () => [...clients];
export async function closeAllClients() { await Promise.all(clients.map(client => client.close())); }
