import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [repository, suite = 'node'] = process.argv.slice(2);
if (!repository || !['node', 'package'].includes(suite)) {
  throw new Error('usage: node replay.mjs <safe-stable-stringify source directory> [node|package]');
}
const dir = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
const sourceFiles = [
  'package.json', 'index.js', 'index.d.ts', 'wrapper.cjs', 'esm/package.json', 'esm/wrapper.mjs',
  'test-modules.js', 'test-fixtures/modules.cjs', 'test-fixtures/consumer.cjs',
  'test-fixtures/consumer.mjs', 'test-fixtures/types.cts', 'test-fixtures/types.mts',
];
const wrapperPaths = ['wrapper.cjs', 'esm/wrapper.mjs'];
const upstreamChecks = [
  'module entry points share exports across consumers and load orders',
  'module re-evaluation reuses the retained export',
  'bundlers preserve the side effect and exports',
  'TypeScript resolves both module formats',
];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-entry-replay-'));
try {
  const originals = new Map(sourceFiles.map(file => {
    const bytes = fs.readFileSync(path.join(repository, file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), fixture.sourceHashes[file], file + ' differs from the pinned revision');
    return [file, bytes];
  }));
  const seed = [originals.get(wrapperPaths[0]), fixture.oldEsmWrapper];
  const source = (value, index) => value === null ? seed[index] : fixture.sources[value];
  for (const [label, artifact] of Object.entries(fixture.artifacts)) {
    if (artifact[suite] === null) continue;
    const checkout = fs.mkdtempSync(path.join(temp, 'case-'));
    for (const [file, bytes] of originals) {
      const dest = path.join(checkout, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, bytes);
    }
    wrapperPaths.forEach((file, i) => fs.writeFileSync(path.join(checkout, file), source(artifact.files[i], i)));
    const args = suite === 'node' ? [path.join(dir, 'probe.cjs'), checkout, 'extended'] : [path.join(checkout, 'test-modules.js')];
    const dependencyPaths = [process.env.NODE_PATH, path.resolve(repository, 'node_modules')].filter(Boolean);
    const run = spawnSync(process.execPath, args, {
      cwd: checkout, encoding: 'utf8', timeout: 85000, env: { ...process.env, NODE_PATH: dependencyPaths.join(path.delimiter) },
    });
    if (run.error || run.signal || ![0, 1].includes(run.status)) {
      throw run.error || new Error(label + ' did not complete: ' + (run.signal || run.status));
    }
    let observed;
    if (suite === 'node') {
      const rows = JSON.parse(run.stdout);
      assert.deepEqual(rows.map(row => row.name), fixture.nodeChecks);
      observed = rows.map(row => row.passed);
    } else {
      const matches = [...run.stdout.matchAll(/^(not ok|ok) (\d+) - (.+)$/gm)];
      assert.deepEqual(run.stdout.match(/^1\.\.\d+\s*$/gm)?.map(line => line.trim()), ['1..4'], run.stderr);
      assert.doesNotMatch(run.stdout, /^Bail out!|^(?:not ok|ok) \d+ - .* #\s*(?:SKIP|TODO)\b/im);
      assert.deepEqual(matches.map(m => Number(m[2])), [1, 2, 3, 4]);
      assert.deepEqual(matches.map(m => m[3].split(' #')[0]), upstreamChecks, run.stderr);
      observed = matches.map(m => m[1] === 'ok');
    }
    assert.deepEqual(observed, artifact[suite], label + ' outcome changed');
    assert.equal(run.status, observed.every(Boolean) ? 0 : 1);
    console.log(label, observed.map(ok => ok ? 'pass' : 'fail').join(' '));
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
