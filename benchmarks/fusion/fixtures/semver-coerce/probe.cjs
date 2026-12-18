'use strict'

const { isDeepStrictEqual } = require('node:util')
const { resolve } = require('node:path')

function probe(semver) {
  const rows = []
  const left = { includePrerelease: true }
  const right = { includePrerelease: true, rtl: true }

  function record(group, name, expected, get) {
    try {
      const actual = get()
      rows.push({ group, name, expected, actual, passed: isDeepStrictEqual(actual, expected) })
    } catch (error) {
      rows.push({ group, name, expected, error: String(error), passed: false })
    }
  }

  function check(group, name, input, options, core, prerelease = [], build = []) {
    const version = core && (core + (prerelease.length ? '-' + prerelease.join('.') : ''))
    const expected = core === null ? null : [version, prerelease, build]
    record(group, name, expected, () => {
      const result = semver.coerce(input, options)
      return result === null ? null : [result.version, result.prerelease, result.build]
    })
  }

  const publicCase = (...args) => check('public', ...args)
  const literal = 'release 1.2.3-beta.4+ci.9'
  const twoVersions = '1.2.3-a and 4.5.6+end'
  publicCase('full suffix', literal, left, '1.2.3', ['beta', 4], ['ci', '9'])
  publicCase('default full suffix', literal, undefined, '1.2.3')
  publicCase('numeric prerelease', '10.20.30-40', left, '10.20.30', [40])
  publicCase('build only', 'version=1.2.3+job.013', left, '1.2.3', [], ['job', '013'])
  publicCase('prerelease only', '2.0.0-rc.1', left, '2.0.0', ['rc', 1])
  publicCase('stable unchanged', 'prefix v3.4.5', left, '3.4.5')
  publicCase('first candidate', twoVersions, left, '1.2.3', ['a'])
  publicCase('last candidate', twoVersions, right, '4.5.6', [], ['end'])
  publicCase('repeat rtl', twoVersions, right, '4.5.6', [], ['end'])
  publicCase('number', 7, left, '7.0.0')
  publicCase('invalid input', 'no version', left, null)
  record('public', 'SemVer instance preserved', true, () => {
    const version = new semver.SemVer('1.2.3-a+b')
    return semver.coerce(version, left) === version
  })
  publicCase('mixed identifier in complete version', '1.2.3-1a', left, '1.2.3', ['1a'])
  publicCase('numeric build in surrounding text', 'release=1.2.3+007.build; done', right, '1.2.3', [], ['007', 'build'])

  for (const core of ['0.0.0', '1.2.3', '17.4.22']) {
    for (const [suffix, prerelease, build] of [
      ['-alpha.0', ['alpha', 0], []],
      ['+007.build', [], ['007', 'build']],
      ['-r.2+x.3', ['r', 2], ['x', '3']],
    ]) {
      for (const rtl of [false, true]) {
        for (const includePrerelease of [false, true]) {
          // Legacy RTL can select trailing numbers as independent versions.
          const tail = rtl && !includePrerelease ? suffix.replace(/[.0-9]/g, '') : suffix
          const name = JSON.stringify([core, suffix, rtl, includePrerelease])
          check('development', name, 'release=' + core + tail + '; done', { rtl, includePrerelease },
            core, includePrerelease ? prerelease : [], includePrerelease ? build : [])
        }
      }
    }
  }

  const variants = [
    ['0.2.9', '-2q.3+009.job', ['2q', 3], ['009', 'job']],
    ['7.0.1', '+042.alpha', [], ['042', 'alpha']],
    ['12.4.0', '-12rc+git.018', ['12rc'], ['git', '018']],
    ['4.3.2', '-5x.0+23.final', ['5x', 0], ['23', 'final']],
  ]
  for (const [i, [core, suffix, pre, build]] of variants.entries()) {
    const [other, otherSuffix, otherPre, otherBuild] = variants[(i + 1) % variants.length]
    const version = core + suffix
    const alternative = other + otherSuffix
    for (const [j, args] of [
      ['value=' + version + '; closed', left, core, pre, build],
      ['value=' + version + '; closed', right, core, pre, build],
      [version + ' or ' + alternative + '; done', left, core, pre, build],
      [version + ' or ' + alternative + '; done', right, other, otherPre, otherBuild],
      ['no suffix:' + core + '; value=' + alternative + ';', left, core, [], []],
      ['previous=' + alternative + '; end=' + core + ';', right, core, [], []],
    ].entries()) {
      check('transfer', 'variant-' + i + '-' + j, ...args)
    }
  }
  return rows
}

if (require.main === module) {
  if (process.argv.length !== 3) {
    console.error('usage: node probe.cjs /path/to/node-semver')
    process.exitCode = 2
  } else {
    const rows = probe(require(resolve(process.argv[2])))
    const groups = {}
    for (const { group, passed } of rows) {
      const score = groups[group] ??= { passed: 0, total: 0 }
      score.total++
      if (passed) score.passed++
    }
    console.log(JSON.stringify({ groups, failures: rows.filter(row => !row.passed) }, null, 2))
    if (rows.some(row => !row.passed)) process.exitCode = 1
  }
}

module.exports = { probe }
