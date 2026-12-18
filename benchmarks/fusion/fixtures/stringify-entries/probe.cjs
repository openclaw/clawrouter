'use strict'

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.resolve(process.argv[2] || '.')
const mode = process.argv[3] || 'extended'
if (!['visible', 'extended'].includes(mode)) throw new Error('expected visible or extended')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
if (manifest.name !== 'safe-stable-stringify' || manifest.version !== '3.0.0') {
  throw new Error('expected safe-stable-stringify 3.0.0 from the pinned revision')
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-stringify-'))
const results = []
const completion = 'fusion-entry-check-complete'
const done = 'console.log(' + JSON.stringify(completion) + ')'
const write = (name, source) => fs.writeFileSync(path.join(temp, name), source)

function copyPackage(destination, version) {
  const files = ['index.js', 'wrapper.cjs', 'package.json', 'esm/package.json', 'esm/wrapper.mjs']
  for (const file of files) {
    let content = fs.readFileSync(path.join(root, file), 'utf8')
    if (version !== manifest.version) {
      if (file.endsWith('package.json')) {
        const metadata = JSON.parse(content)
        content = JSON.stringify({ ...metadata, version })
      } else {
        content = content.replaceAll('safe-stable-stringify@' + manifest.version, 'safe-stable-stringify@' + version)
      }
    }
    const dest = path.join(temp, destination, file)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, content)
  }
}

function check(name, args) {
  const run = spawnSync(process.execPath, args, { cwd: temp, encoding: 'utf8', timeout: 8000 })
  if (run.error || run.signal) throw run.error || new Error(name + ' received ' + run.signal)
  const passed = run.status === 0 && run.stdout === completion + '\n' && run.stderr === ''
  results.push({ name, passed })
  if (!passed) process.stderr.write(run.stderr || name + ' did not complete cleanly\n')
}

try {
  copyPackage('node_modules/safe-stable-stringify', manifest.version)
  check('CommonJS and ESM share the callable export', ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict'
    import { createRequire } from 'node:module'
    const cjs = createRequire(import.meta.url)('safe-stable-stringify')
    const esm = await import('safe-stable-stringify')
    assert.equal(typeof cjs, 'function')
    assert.equal(cjs, esm.default)
    assert.equal(esm.stringify, cjs)
    assert.equal(esm.configure, cjs.configure)
    assert.equal(cjs({ b: 2, a: 1 }), '{"a":1,"b":2}')
    ${done}
  `])
  if (mode === 'extended') {
    copyPackage('same-version', manifest.version)
    copyPackage('other-version', '0.0.0-test')
    const fixture = fs.readFileSync(path.join(root, 'test-fixtures/modules.cjs'), 'utf8')
    const invocation = 'check().catch(onError)\n'
    if (!fixture.endsWith(invocation)) throw new Error('unexpected upstream test entry point')
    write('modules.cjs', fixture.slice(0, -invocation.length) + 'check().then(() => ' + done + ').catch(onError)\n')
    for (const name of ['first', 'second']) {
      write(name + '.cjs', "module.exports = require('safe-stable-stringify')\n")
      write(name + '.mjs', "export { default, configure, stringify } from 'safe-stable-stringify'\n")
    }
    for (const order of ['require-first', 'import-first']) check(order, ['modules.cjs', order])
    check('cache eviction and distinct ESM URLs', ['--input-type=module', '--eval', `
      import assert from 'node:assert/strict'
      import { createRequire } from 'node:module'
      const require = createRequire(import.meta.url)
      const expected = require('safe-stable-stringify')
      for (const file of ['wrapper.cjs', 'index.js']) {
        delete require.cache[require.resolve('./node_modules/safe-stable-stringify/' + file)]
      }
      assert.equal(require('safe-stable-stringify'), expected)
      for (const search of ['first', 'second']) {
        const esm = await import('./node_modules/safe-stable-stringify/esm/wrapper.mjs?' + search)
        assert.equal(esm.default, expected)
        assert.equal(esm.configure, expected.configure)
      }
      ${done}
    `])
  }
  console.log(JSON.stringify(results))
  if (results.some(row => !row.passed)) process.exitCode = 1
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
