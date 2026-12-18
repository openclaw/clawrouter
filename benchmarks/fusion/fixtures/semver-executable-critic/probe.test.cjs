'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {mkdirSync, mkdtempSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const test = require('node:test');

test('invalid returns and thrown errors stay distinct from null through JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-probe-'));
  try {
    writeFileSync(join(dir, 'index.js'), `exports.truncate = (v, level) => {
      if (level === 'throws') throw Error();
      return ({nil: null, nan: NaN, literal: '!Error'})[level];
    };`);
    const cases = ['nil', 'missing', 'nan', 'literal', 'throws'].map(level => ({entry: 'root', version: '1.2.3', level}));
    const child = spawnSync(process.execPath, [join(__dirname, 'probe.cjs'), dir],
      {input: JSON.stringify({task: 'truncate', cases}), encoding: 'utf8'});
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), [null, '!return:undefined:undefined', '!return:number:NaN',
      '!return:string:!Error', '!Error']);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('stable release rejection requires normal CLI termination', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fusion-cli-probe-'));
  try {
    writeFileSync(join(dir, 'index.js'), '');
    mkdirSync(join(dir, 'bin'));
    writeFileSync(join(dir, 'bin', 'semver.js'), `
      switch (process.argv.at(-1)) {
        case '1.0.0': console.log('null'); break;
        case '2.0.0': process.exitCode = 1; break;
        case '3.0.0': console.log('rejected'); break;
        case '4.0.0': setTimeout(() => {}, 30000); break;
        default: console.log('1.2.4');
      }
    `);
    const cases = ['1.0.0', '2.0.0', '3.0.0', '4.0.0', '1.2.3'].map(version =>
      ({entry: 'cliNoBump', version, level: 'release'}));
    const child = spawnSync(process.execPath, [join(__dirname, 'probe.cjs'), dir],
      {input: JSON.stringify({task: 'release', cases}), encoding: 'utf8'});
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), ['rejected', 'rejected', '!stdout:rejected', '!cli-process-error', '1.2.4']);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
