import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { nativeControlFiles, nativeControlDigest } from '../scripts/deploy-native-qualification.mjs';
async function actions() {
  const module = await import('../scripts/native-rehearsal-actions.mjs');
  assert.equal(typeof module.exerciseActions, 'function'); return module.exerciseActions;
}
const ids = { blue: 'blue-fixture', green: 'green-fixture', blueVersion: 'blue-fixture', greenVersion: 'green-fixture', recovery: 'recovery-fixture', recoveryVersion: 'recovery-fixture' };
function clientArgs(argv) {
  assert(Array.isArray(argv));
  return ['native-rehearsal-client.mjs', 'scripts/native-rehearsal-client.mjs'].includes(argv[0]) ? argv.slice(1) : argv;
}
function deadline(work) {
  let timer;
  return Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('coordinator exceeded fixture deadline')), 1000); })]).finally(() => clearTimeout(timer));
}
function launchChecked(program) {
  const child = spawn(process.execPath, ['--input-type=module', '--eval', program], { stdio: ['pipe', 'ignore', 'ignore'] });
  const closed = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const done = closed.then(({ code, signal }) => { if (code !== 0 || signal) throw Error('public fixture client exited unsuccessfully'); });
  done.catch(() => {});
  return { child, done, closed };
}
for (const code of [0, 1]) {
  test('actions stop early overlap exit ' + code + ' before any controller dispatch', async () => {
    const exercise = await actions(), client = launchChecked('process.exit(' + code + ')'); let dispatched = 0;
    try {
      await assert.rejects(deadline(exercise({ ids, launch: async () => client, held: () => new Promise(() => {}),
        dispatch: async () => { dispatched++; }, greenReady: async () => {}, save: async () => {} })),
      error => error instanceof Error && error.message !== 'coordinator exceeded fixture deadline');
      assert.equal(dispatched, 0); assert.equal(client.child.exitCode, code);
    } finally { if (client.child.exitCode === null) client.child.kill('SIGTERM'); await client.closed; }
  });
}
test('actions wait for held checkpoints and completed clients in both directions', async () => {
  const exercise = await actions(), active = [], events = []; let dispatched = 0, observed = 0, ready = 0, finishController;
  const controllerDone = new Promise(resolve => { finishController = resolve; });
  try {
    await deadline(exercise({ ids, launch: async (...args) => {
      events.push(['launch', ...args]); if (active.length) assert.equal(active[0].child.exitCode, 0); const client = launchChecked("process.stdin.once('data', () => process.exit(0)); process.stdin.resume();");
      active.push({ ...client, held: false }); return client;
    }, held: async (...args) => {
      events.push(['held', ...args]); observed++; const client = active.at(-1); assert.equal(client.child.exitCode, null); client.held = true;
      if (active.length === 2) { client.child.stdin.end('finish'); finishController(); } return { active: true };
    }, dispatch: async (...args) => {
      events.push(['dispatch', ...args]); assert.equal(active.at(-1).held, true); dispatched++; active.at(-1).child.stdin.end('finish'); return { done: controllerDone };
    }, greenReady: async () => { events.push(['greenReady']); ready++; }, save: async () => {} }))
      .catch(error => { throw Error(error.message + ' events=' + JSON.stringify(events)); });
    assert.equal(dispatched, 1); assert.equal(observed, 2); assert.equal(ready, 1); assert.equal(active.length, 2);
    assert.deepEqual(events.filter(row => row[0] === 'launch').map(row => clientArgs(row[2])), [['overlap', 'forward', ids.blue, ids.green], ['overlap', 'recovery', ids.green, ids.recovery]]);
    assert.deepEqual(events.filter(row => row[0] === 'held').map(row => row[1]), ['forward', 'recovery']);
    assert(events.findIndex(row => row[0] === 'greenReady') < events.findLastIndex(row => row[0] === 'launch')); assert(active.every(client => client.child.exitCode === 0));
  } finally {
    for (const client of active) if (client.child.exitCode === null) client.child.kill('SIGTERM');
    await Promise.all(active.map(client => client.closed));
  }
});
test('qualification digest includes the new coordinator module', () => {
  assert(nativeControlFiles.includes('native-rehearsal-actions.mjs'));
  assert.match(nativeControlDigest(), /^[a-f0-9]{64}$/);
});
test('actions close the owned live client when held observation fails', async () => {
  const exercise = await actions(), client = launchChecked('process.stdin.resume();');
  try {
    await assert.rejects(deadline(exercise({ ids, launch: async () => client,
      held: async () => { throw Error('public held observation failed'); },
      dispatch: async () => assert.fail('must not dispatch'), greenReady: async () => assert.fail('must not advance'),
      save: async () => {} })), /public held observation failed/);
    assert(client.child.exitCode !== null || client.child.signalCode !== null, 'owned client must have exited');
  } finally { if (client.child.exitCode === null && client.child.signalCode === null) client.child.kill('SIGTERM'); await client.closed; }
});
test('actions bound shutdown when their owned child ignores SIGTERM', async () => {
  const exercise = await actions();
  const child = spawn(process.execPath, ['--input-type=module', '--eval', "process.on('SIGTERM', () => {}); process.stdout.write('ready'); setInterval(() => {}, 1000);"], { stdio: ['ignore', 'pipe', 'ignore'] });
  const closed = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const done = closed.then(({ code, signal }) => { if (code !== 0 || signal) throw Error('fixture child stopped'); }); done.catch(() => {});
  try {
    await new Promise(resolve => child.stdout.once('data', resolve));
    await assert.rejects(deadline(exercise({ ids, launch: async () => ({ child, done }),
      held: async () => { throw Error('public held observation failed'); },
      dispatch: async () => assert.fail('must not dispatch'), greenReady: async () => assert.fail('must not advance'), save: async () => {} })), /public held observation failed/);
    assert.equal(child.signalCode, 'SIGKILL');
  } finally { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await closed; }
});
