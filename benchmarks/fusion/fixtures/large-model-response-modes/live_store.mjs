import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { models } from '../live-ordinal-instructions/cases.mjs';

export const server = 'http://127.0.0.1:11434';
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const exclusive = { flag: 'wx', mode: 0o600, flush: true };
export const encode = data => JSON.stringify(data) + '\n';

export async function pinnedJson(path, digest) {
  const bytes = await readFile(path);
  assert.equal(hash(bytes), digest, 'input checksum mismatch');
  return JSON.parse(bytes);
}

export async function optionalFile(path) {
  try { return await readFile(path, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function bind(path, value) {
  const expected = encode(value);
  const saved = await optionalFile(path);
  if (saved === null) await writeFile(path, expected, exclusive);
  else assert.equal(saved, expected, 'existing study binding differs');
}

export async function inventory(folder) {
  const [tags, version] = await Promise.all(['/api/tags', '/api/version'].map(async path => {
    const res = await fetch(server + path, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    assert.ok(res.ok);
    return res.json();
  }));
  for (const { tag, digest } of Object.values(models)) {
    assert.equal(tags.models.find(row => row.name === tag)?.digest, digest, 'local model missing or changed');
  }
  await bind(join(folder, 'inventory.json'), { models, version: version.version });
}
