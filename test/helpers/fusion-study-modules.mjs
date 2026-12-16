import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const archived = new Set(['fusion-verified-workflow.mjs']);

export function assertPublishedModules(modules) {
  const entries = Object.entries(modules);
  assert.ok(entries.length, 'missing published module identities');
  for (const [name, expected] of entries) {
    assert.match(name, /^fusion-[a-z0-9-]+\.(?:mjs|go)$/);
    const path = archived.has(name) ? `../fixtures/fusion/study-source/${name}.txt` : `../../scripts/${name}`;
    const source = readFileSync(new URL(path, import.meta.url));
    assert.equal(createHash('sha256').update(source).digest('hex'), expected, name);
  }
}
