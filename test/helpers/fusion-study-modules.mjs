import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const studyRevision = '94f3ab0ecc707a76463701154e02e2d43e26f875';

export function assertPublishedModules(modules) {
  const entries = Object.entries(modules);
  assert.ok(entries.length, 'missing published module identities');
  for (const [name, expected] of entries) {
    assert.match(name, /^fusion-[a-z0-9-]+\.(?:mjs|go)$/);
    let source;
    try {
      source = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', `${studyRevision}:scripts/${name}`], {
        cwd: new URL('../../', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (cause) {
      throw new Error(`Cannot read scripts/${name} at ${studyRevision}. For a shallow checkout, run git fetch --no-tags origin ${studyRevision}`, { cause });
    }
    assert.equal(createHash('sha256').update(source).digest('hex'), expected, `${name} at ${studyRevision}`);
  }
}
