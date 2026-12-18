'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {mkdtempSync, rmSync, writeFileSync} = require('node:fs');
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
