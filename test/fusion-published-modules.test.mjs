import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {readPublishedModule} from './helpers/fusion-published-modules.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const anchoredSha = 'e032f3e9f25e2533d75f65e5451c4eb67bc63cd4edb767ee50b5ee5af4f1e94f';

test('historical anchored-edit pin resolves to its exact archived source', async () => {
  assert.equal(hash(await readPublishedModule('fusion-anchored-edits.mjs', anchoredSha)), anchoredSha);
});

test('a different pin still reads current source so mismatches stay visible', async () => {
  const current = await readFile(new URL('../scripts/fusion-anchored-edits.mjs', import.meta.url));
  assert.deepEqual(await readPublishedModule('fusion-anchored-edits.mjs', '0'.repeat(64)), current);
});

test('existing historical workflow and review pins keep their snapshots', async () => {
  for (const [name, sha] of [
    ['fusion-verified-workflow.mjs', 'ce10ffe437e351229bb3469591a8e7868f49ba23c68ad47c603fa18d9522308d'],
    ['fusion-review-comparison.mjs', 'f56eb031c18a47ea48a4c2f5953a298b1fe0d5111e34215cda69b5141770f206'],
  ]) assert.equal(hash(await readPublishedModule(name, sha)), sha);
});
