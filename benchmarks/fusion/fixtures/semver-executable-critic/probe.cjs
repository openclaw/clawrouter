'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

function returned(value) {
  if (value === null || typeof value === 'string' && !value.startsWith('!')) return value;
  if (typeof value === 'object' || typeof value === 'function' || typeof value === 'symbol') {
    return {unsupportedReturn: typeof value};
  }
  return '!return:' + typeof value + ':' + String(value);
}

function answer(root, task, witness) {
  const {entry, version, level} = witness;
  try {
    const api = require(root);
    if (task === 'truncate') {
      const fn = entry.startsWith('direct') ? require(path.join(root, 'functions/truncate.js')) : api.truncate;
      const value = entry.endsWith('Object') ? Object.freeze(new api.SemVer(version)) : version;
      return returned(Object.hasOwn(witness, 'options') ? fn(value, level, witness.options) : fn(value, level));
    }
    if (entry === 'help' || entry === 'cli' || entry === 'cliLong' || entry === 'cliNoBump') {
      const args = entry === 'help' ? ['--help'] : [entry === 'cliLong' ? '--increment' : '-i', level, version];
      const child = spawnSync(process.execPath, [path.join(root, 'bin/semver.js'), ...args],
        {encoding: 'utf8', timeout: 2500, maxBuffer: 32768});
      if (entry === 'cliNoBump') {
        if (child.error || child.signal || !Number.isInteger(child.status)) return '!cli-process-error';
        const output = child.stdout.trim();
        if (child.status !== 0 || output === 'null') return 'rejected';
        if (output === 'rejected') return '!stdout:rejected';
        return returned(output);
      }
      if (child.error || child.status !== 0) return '!cli-error';
      if (entry === 'help') {
        const levels = child.stdout.match(/^\s*-i\b[^\n]*(?:\n[ \t]+[^\n]+)*/m);
        return levels && /(?:^|[\s,])release(?:$|[,.\s])/.test(levels[0]) ? 'listed' : 'missing';
      }
      return returned(child.stdout.trim());
    }
    if (entry === 'instance' || entry === 'raw') {
      const instance = new api.SemVer(version);
      instance.inc(level);
      return returned(entry === 'raw' ? instance.raw : instance.version);
    }
    const value = entry === 'rootObject' ? Object.freeze(new api.SemVer(version)) : version;
    const inc = entry === 'direct' ? require(path.join(root, 'functions/inc.js')) : api.inc;
    return returned(inc(value, level));
  } catch (error) {
    return '!' + (error?.name ?? 'UnknownError');
  }
}

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const root = path.resolve(process.argv[2]);
console.log(JSON.stringify(input.cases.map(c => answer(root, input.task, c))));
