import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { nativeControlDigest } from '../scripts/deploy-native-qualification.mjs';
import { runClient } from '../scripts/native-rehearsal-client.mjs';
import { createdClients, closeAllClients } from './fixtures/native-client.mjs';
const blue = '11111111-1111-1111-1111-111111111111', green = '22222222-2222-2222-2222-222222222222';
const origin = 'https://clawrouter-native-qualification-012345abcdef.fixture.workers.dev';
function fixture() {
  const root = fs.mkdtempSync(path.resolve('.artifacts/resumed-'));
  fs.mkdirSync(path.join(root, 'codex'), { mode: 0o700 });
  const controlSha256 = nativeControlDigest();
  const preparation = path.join(root, 'preparation.json');
  fs.writeFileSync(preparation, JSON.stringify({ schema: 1, qualified: false, controlSha256, worker: 'clawrouter-native-qualification-012345abcdef', origin,
    source: 'a'.repeat(40), blueRuntimeSha: 'b'.repeat(64), greenRuntimeSha: 'g'.repeat(64) }));
  fs.writeFileSync(path.join(root, 'session.json'), JSON.stringify({ schema: 1, origin, seed: 'fixture-seed', secret: 'fixture-secret', pending: null, threadId: 'saved-thread' }));
  fs.writeFileSync(path.join(root, 'evidence.json'), JSON.stringify({ schema: 1, qualified: false, controlSha256, steps: [] }));
  return { root, preparation, env: { NATIVE_REHEARSAL_ACCOUNT_ID: 'a'.repeat(32), NATIVE_REHEARSAL_ADMIN_TOKEN: 'fixture-only', CLAWROUTER_CODEX_BINARY: 'fixture-only' } };
}
async function isolated(mode, action) {
  const f = fixture(), before = createdClients().length, oldFetch = globalThis.fetch;
  process.env.NATIVE_PROBE_MODE = mode;
  globalThis.fetch = async () => Response.json({});
  try { await action(f, () => createdClients().slice(before)); }
  finally { globalThis.fetch = oldFetch; delete process.env.NATIVE_PROBE_MODE; await closeAllClients(); fs.rmSync(f.root, { recursive: true }); }
}
for (const direction of ['forward', 'recovery']) {
  for (const [mode, stage] of [['initialize-failure', /initialize/], ['resume-failure', /thread|resume/], ['turn-failure', /turn_start/], ['readiness-failure', /readiness/]]) {
    test('resumed ' + direction + ' retains private stage evidence for ' + mode, async () => isolated(mode, async (f, clients) => {
      await assert.rejects(runClient('followup', f.preparation, f.root, [direction, direction === 'forward' ? green : blue], f.env));
      const file = path.join(f.root, 'followup-' + direction + '-diagnostic.json'), raw = fs.readFileSync(file, 'utf8'), receipt = JSON.parse(raw);
      assert.equal(receipt.command, 'followup'); assert.equal(receipt.direction, direction); assert.equal(receipt.outcome, 'failed'); assert.match(receipt.stage, stage);
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
      assert(!raw.includes('PRIVATE_FIXTURE_ERROR') && !raw.includes('fixture-secret') && !raw.includes('fixture-only'));
      assert(clients().every(client => client.closed));
      const count = clients().length;
      await assert.rejects(runClient('followup', f.preparation, f.root, [direction, direction === 'forward' ? green : blue], f.env));
      assert.equal(clients().length, count); assert.equal(fs.readFileSync(file, 'utf8'), raw);
    }));
  }
  for (const command of ['followup', 'overlap']) {
    test(command + ' ' + direction + ' closes its resumed child when saving the pending journal fails', async () => isolated('journal-failure', async (f, clients) => {
      fs.mkdirSync(path.join(f.root, 'session.json.next'));
      const args = command === 'followup' ? [direction, direction === 'forward' ? green : blue] : direction === 'forward' ? [direction, blue, green] : [direction, green, blue];
      await assert.rejects(runClient(command, f.preparation, f.root, args, f.env));
      assert.equal(clients().length, 1); assert.equal(clients()[0].closed, true);
      assert(!clients()[0].events.includes('turn/start'));
      const raw = fs.readFileSync(path.join(f.root, command + '-' + direction + '-diagnostic.json'), 'utf8'), receipt = JSON.parse(raw);
      assert.equal(receipt.outcome, 'failed'); assert.equal(receipt.stage, 'session_save'); assert.equal(receipt.failure.kind, 'filesystem');
      assert(!fs.existsSync(path.join(f.root, 'owner')));
      await assert.rejects(runClient(command, f.preparation, f.root, args, f.env));
      assert.equal(clients().length, 1);
    }));
  }
  test('resumed ' + direction + ' success records completion and closes the child', async () => isolated('success', async (f, clients) => {
    const result = await runClient('followup', f.preparation, f.root, [direction, direction === 'forward' ? green : blue], f.env);
    assert.equal(result.resumed, true); assert.equal(result.qualified, false); assert.equal(clients()[0].closed, true);
    const receipt = JSON.parse(fs.readFileSync(path.join(f.root, 'followup-' + direction + '-diagnostic.json'), 'utf8'));
    assert.equal(receipt.outcome, 'completed'); assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, 'session.json'))).pending, null);
  }));
}
for (const direction of ['forward', 'recovery']) {
  test('overlap ' + direction + ' records turn-start failure before dispatch', async () => isolated('turn-failure', async (f, clients) => {
    const args = direction === 'forward' ? [direction, blue, green] : [direction, green, blue];
    await assert.rejects(runClient('overlap', f.preparation, f.root, args, f.env));
    const raw = fs.readFileSync(path.join(f.root, 'overlap-' + direction + '-diagnostic.json'), 'utf8');
    const receipt = JSON.parse(raw); assert.equal(receipt.outcome, 'failed'); assert.match(receipt.stage, /turn_start/);
    assert(!raw.includes('PRIVATE_FIXTURE_ERROR') && !raw.includes('fixture-secret'));
    assert(clients().every(client => client.closed));
  }));
}
