import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('../benchmarks/fusion/rollback-hunk.py', import.meta.url));

function inputs(t, parent, draft) {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-rollback-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const original = join(dir, 'parent');
  const current = join(dir, 'draft');
  writeFileSync(original, parent);
  writeFileSync(current, draft);
  return {
    current,
    run: (...args) => spawnSync('python3', [script, original, current, ...args], {encoding: 'utf8'}),
  };
}

test('a rollback keeps distant edits, CRLF, Unicode and the missing final newline', t => {
  const middle = Array.from({length: 14}, (_, i) => `unchanged ${i}\r\n`).join('');
  const parent = 'one\r\n' + middle + 'last';
  const draft = '🦊\r\n' + middle + 'new last';
  const input = inputs(t, parent, draft);
  const list = input.run();
  assert.equal(list.status, 0, list.stderr);
  const {hunks} = JSON.parse(list.stdout);
  assert.equal(hunks.length, 2);
  assert.equal(input.run('--restore', hunks[0].id).stdout, 'one\r\n' + middle + 'new last');
  assert.equal(input.run('--restore', hunks[1].id).stdout, '🦊\r\n' + middle + 'last');
  writeFileSync(input.current, draft + '!');
  const stale = input.run('--restore', hunks[0].id);
  assert.notEqual(stale.status, 0);
  assert.equal(stale.stdout, '');
  assert.match(stale.stderr, /unknown hunk ID/);
});

test('whole-file insertions and deletions can be reversed', t => {
  for (const [parent, draft] of [['', 'new\n'], ['deleted', '']]) {
    const input = inputs(t, parent, draft);
    const list = input.run();
    assert.equal(list.status, 0, list.stderr);
    const {hunks} = JSON.parse(list.stdout);
    assert.equal(hunks.length, 1);
    const restored = input.run('--restore', hunks[0].id);
    assert.equal(restored.status, 0, restored.stderr);
    assert.equal(restored.stdout, parent);
  }
});

test('unchanged sources have no proposals and binary data is rejected', t => {
  const input = inputs(t, 'identical', 'identical');
  assert.deepEqual(JSON.parse(input.run().stdout).hunks, []);
  writeFileSync(input.current, Buffer.from([0]));
  const invalid = input.run();
  assert.notEqual(invalid.status, 0);
  assert.equal(invalid.stdout, '');
});
