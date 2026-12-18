import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const driver = fileURLToPath(new URL('./cases.cjs', import.meta.url));
export const hash = data => createHash('sha256').update(data).digest('hex');

export function evaluate({root, suitesRoot = root, source, task, suites, cases, modules}) {
  const scratch = mkdtempSync(join(tmpdir(), 'public-test-selection-'));
  try {
    const pkg = join(scratch, 'pkg');
    cpSync(root, pkg, {recursive: true});
    if (suitesRoot !== root) cpSync(join(suitesRoot, 'test'), join(pkg, 'test'), {recursive: true});
    writeFileSync(join(pkg, 'index.js'), source);
    function node(args, input) {
      return spawnSync(process.execPath, args, {cwd: pkg, input, encoding: 'utf8', timeout: 12000, maxBuffer: 1048576,
        env: {PATH: process.env.PATH, NODE_PATH: modules}});
    }
    const child = node([driver, pkg], JSON.stringify({task, cases}));
    let observed = null;
    if (!child.error && child.status === 0) {
      try {
        const values = JSON.parse(child.stdout);
        if (Array.isArray(values) && values.length === cases.length) observed = values;
      } catch { /* An unreadable probe cannot qualify a patch. */ }
    }
    const verdicts = {};
    for (const name of suites) {
      assert.match(name, /^test\/[a-z.-]+\.js$/);
      const run = task === 'format'
        ? node(['-e', "require(process.argv[1]);console.log('assertions finished')", join(pkg, name)])
        : node([join(pkg, name)]);
      const ok = !run.error && run.status === 0;
      if (task === 'format') verdicts[name] = ok && run.stdout.split(/\r?\n/).filter(s => s === 'assertions finished').length === 1;
      else {
        const plan = [...run.stdout.matchAll(/^1\.\.(\d+)\s*$/gm)];
        const records = [...run.stdout.matchAll(/^(not ok|ok) (\d+)([^\n]*)/gm)];
        verdicts[name] = ok && plan.length === 1 && records.length === Number(plan[0][1]) && records.length > 0 &&
          records.every((m, i) => m[1] === 'ok' && Number(m[2]) === i + 1 && !/#\s*(?:SKIP|TODO)\b/i.test(m[3]));
      }
    }
    return {observed, verdicts};
  } finally {
    rmSync(scratch, {recursive: true, force: true});
  }
}

export function sourceAt(root, expected) {
  const source = readFileSync(join(root, 'index.js'), 'utf8');
  assert.equal(hash(source), expected);
  return source;
}
