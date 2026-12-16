import assert from 'node:assert/strict';
import test from 'node:test';
import { command, sandbox, sandboxArgs } from '../scripts/fusion-workloads.mjs';

test('caller cancellation rejects before dispatch and retires its active subprocess', async () => {
  const abort = new AbortController(); abort.abort();
  await assert.rejects(command(process.execPath, ['-e', 'process.exit(2)'], { signal: abort.signal }), { name: 'AbortError' });
  await assert.rejects(command(process.execPath, ['-e', 'setInterval(() => {}, 1000)'],
    { timeout: 5000, signal: AbortSignal.timeout(30) }), { name: 'TimeoutError' });
});

test('sandbox creation never implicitly downloads an absent image', () => {
  assert.ok(sandboxArgs(`sha256:${'a'.repeat(64)}`).includes('--pull=never'));
});

test('failed bounded create cleans only its generated container name', async () => {
  const calls = [];
  await assert.rejects(sandbox(`sha256:${'a'.repeat(64)}`, async (_program, args) => {
    calls.push(args); throw new Error('command_timeout');
  }, { cleanupRun: async (_program, args, options) => {
    calls.push(args); assert.equal(options.allowFailure, true);
    return { code: 0, stdout: Buffer.from(''), stderr: Buffer.from('') };
  } }), /command_timeout/);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], '--name');
  assert.match(calls[0][2], /^fusion-sandbox-[a-f0-9-]+$/);
  assert.deepEqual(calls[1], ['rm', '-f', calls[0][2]]);
});

test('failed cleanup retains the exact generated name for reconciliation', async () => {
  let name;
  await assert.rejects(sandbox(`sha256:${'a'.repeat(64)}`, async (_program, args) => {
    name = args[2]; throw new Error('command_timeout');
  }, { cleanupRun: async () => { throw new Error('command_timeout'); } }), error => error.message === `sandbox_cleanup_failed:${name}`);
});

test('only an exact missing-container response may excuse rejected cleanup', async () => {
  for (const absent of [true, false]) {
    let name;
    await assert.rejects(sandbox(`sha256:${'a'.repeat(64)}`, async (_program, args) => {
      name = args[2]; throw new Error('command_timeout');
    }, { cleanupRun: async () => ({ code: 1, stdout: Buffer.from(''), stderr: Buffer.from(absent
      ? `Error response from daemon: No such container: ${name}\n` : 'daemon unavailable') }) }),
    error => error.message === (absent ? 'command_timeout' : `sandbox_cleanup_failed:${name}`));
  }
});

test('default runner owns a unique named container before create returns', async () => {
  const names = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const calls = [], failure = new Error('lost create response');
    await assert.rejects(sandbox(`sha256:${'a'.repeat(64)}`, async (_program, args, options) => {
      calls.push(args);
      if (args[0] === 'create') {
        const name = args[args.indexOf('--name') + 1];
        assert.match(name, /^fusion-sandbox-[a-f0-9-]+$/);
        assert.equal(args[args.indexOf('--label') + 1], `org.openclaw.fusion.sandbox=${name}`);
        names.push(name);
        throw failure;
      }
      assert.equal(options.allowFailure, true);
      return { code: 0, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
    }), error => error === failure);
    assert.deepEqual(calls[1], ['rm', '-f', names.at(-1)]);
    assert.equal(calls.length, 2);
  }
  assert.notEqual(names[0], names[1]);
});

test('default cleanup failure identifies the exact container and original cause', async () => {
  let name;
  const failure = new Error('lost create response');
  await assert.rejects(sandbox(`sha256:${'a'.repeat(64)}`, async (_program, args) => {
    if (args[0] === 'create') { name = args[2]; throw failure; }
    throw new Error('cleanup unavailable');
  }), error => error.message === `sandbox_cleanup_failed:${name}` && error.cause === failure);
});

test('default cleanup rejects absence for a different container name', async () => {
  let name;
  await assert.rejects(sandbox(`sha256:${'a'.repeat(64)}`, async (_program, args) => {
    if (args[0] === 'create') { name = args[2]; throw new Error('lost create response'); }
    return { code: 1, stdout: Buffer.alloc(0), stderr: Buffer.from('Error response from daemon: No such container: unrelated') };
  }), error => error.message === `sandbox_cleanup_failed:${name}`);
});

test('native lost create response removes the container through the default runner', {
  skip: !process.env.FUSION_NATIVE_IMAGE,
}, async () => {
  let name, id, removed = false;
  const failure = new Error('fixture lost create response');
  try {
    await assert.rejects(sandbox(process.env.FUSION_NATIVE_IMAGE, async (program, args, options) => {
      if (args[0] === 'create') name = args[args.indexOf('--name') + 1];
      const result = await command(program, args, options);
      if (args[0] === 'create') {
        id = result.stdout.toString().trim();
        assert.match(id, /^[a-f0-9]{64}$/);
        throw failure;
      }
      return result;
    }), error => error === failure);
    const found = await command('docker', ['inspect', name], { allowFailure: true });
    assert.equal(found.code, 1);
    assert.deepEqual(JSON.parse(found.stdout.toString()), []);
    removed = true;
  } finally {
    if (id && !removed) await command('docker', ['rm', '-f', id], { allowFailure: true });
  }
});
