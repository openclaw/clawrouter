'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const root = path.resolve(process.argv[2]);
const {task, cases, repeat, suites} = JSON.parse(fs.readFileSync(0, 'utf8'));
function run(args, input) {
  const child = spawnSync(process.execPath, args, {cwd: root, encoding: 'utf8', input,
    timeout: 30000, maxBuffer: 1024 * 1024});
  if (child.error || child.signal) throw child.error ?? Error('child signal ' + child.signal);
  return child;
}
function probe() {
  const child = run([path.join(__dirname, 'probe.cjs'), root], JSON.stringify({task, cases}));
  if (child.status !== 0) throw Error('probe exited ' + child.status);
  const results = JSON.parse(child.stdout);
  if (!Array.isArray(results) || results.length !== cases.length) throw Error('incomplete case results');
  return results;
}
function suite(name) {
  const child = run([path.join(root, 'test', 'functions', name + '.js')]);
  const plan = [...child.stdout.matchAll(/^1\.\.(\d+)\s*$/gm)];
  const tests = [...child.stdout.matchAll(/^(not ok|ok) (\d+)[^\n]*/gm)];
  const complete = plan.length === 1 && Number(plan[0][1]) === tests.length && tests.length > 0 &&
    tests.every((test, i) => Number(test[2]) === i + 1 && !/#\s*(?:SKIP|TODO)\b/i.test(test[0]));
  return {pass: child.status === 0 && complete && tests.every(test => test[1] === 'ok'),
    complete, passingGroups: tests.filter(test => test[1] === 'ok').length, groups: tests.length};
}
const observed = probe();
console.log(JSON.stringify({observed, repeat: repeat ? probe() : null,
  suites: Object.fromEntries(suites.map(name => [name, suite(name)]))}));
