import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/fusion-swe-patch-fallback.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const row = (instance_id, model_patch, source) => ({ instance_id, model_patch, source, model_name_or_path: source });
const jsonl = rows => rows.map(value => JSON.stringify(value)).join('\n') + '\n';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'swe-fallback-'));
  t.after(() => rm(dir, { recursive: true }));
  return [join(dir, 'primary.jsonl'), join(dir, 'fallback.jsonl')];
}

test('plan and apply use both SWE-bench empty representations in primary order', async t => {
  const [primary, fallback] = await fixture(t);
  const patch = 'diff --git a/a.js b/a.js\n@@ -1 +1 @@\n-old\n+new\n';
  const rows = [row('a', patch, 'first'), row('b', '', 'first'), row('c', ' \n', 'first'), row('d', null, 'first')];
  const retry = row('b', patch, 'second');
  await writeFile(primary, jsonl(rows).replaceAll('\n', '\r\n'));
  const nullRetry = row('d', '', 'second');
  await writeFile(fallback, jsonl([nullRetry, row('a', 'discard', 'second'), retry]));
  const planned = run('plan', primary);
  assert.equal(planned.status, 0, planned.stderr);
  assert.deepEqual(JSON.parse(planned.stdout), ['b', 'd']);
  const applied = run('apply', primary, fallback, 'fused');
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(applied.stdout.trimEnd().split('\n').map(text => JSON.parse(text)),
    [rows[0], retry, rows[2], nullRetry].map(value => ({ ...value, model_name_or_path: 'fused' })));
});

test('incomplete, malformed and ambiguous predictions fail before output', async t => {
  const [primary, fallback] = await fixture(t);
  await writeFile(primary, jsonl([row('a', 'kept', 'first'), row('b', '', 'first')]));
  for (const [input, message] of [
    ['', /missing fallback/], ['{BROKEN PRIVATE PATCH', /invalid prediction JSON/],
    [jsonl([{ instance_id: 'b' }]), /invalid prediction fields/],
    [jsonl([row('b', '', 'second'), row('b', '', 'second')]), /duplicate prediction/],
  ]) {
    await writeFile(fallback, input);
    const result = run('apply', primary, fallback, 'fused');
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stderr, /PRIVATE PATCH/);
  }
  await writeFile(fallback, jsonl([row('b', '', 'second')]));
  assert.equal(run('apply', primary, fallback, 'fused').status, 0);
});

test('apply preserves exact numeric metadata and rejects malformed UTF-8', async t => {
  const [primary, fallback] = await fixture(t);
  await writeFile(primary, '{"instance_id":"exact","model_patch":"x","extra":[9007199254740993,1e999]}\n');
  await writeFile(fallback, '');
  const applied = run('apply', primary, fallback, 'fused');
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /"extra":\[9007199254740993,1e999\]/);
  await writeFile(primary, Buffer.concat([Buffer.from('{"instance_id":"bad","model_patch":"'),
    Buffer.from([0xff]), Buffer.from('"}\n')]));
  const invalid = run('apply', primary, fallback, 'fused');
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
});
