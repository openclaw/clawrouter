const { createHash } = require('node:crypto')
const { resolve } = require('node:path')

const parentDefaults = '8e908fe4641bb1728e5cc48450a2ac7e5b68a69e0668ba8b732c580e15e51e98'
const expectedCorpus = 'beb870c0a0b243e132f1c2ac883b14c20e76a04f8e3b04607f05a3b7a04089c5'
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

function shape (operation) {
  try {
    const value = operation()
    return value === null ? null : [value.version, value.prerelease, value.build]
  } catch (error) {
    return { error: error.name }
  }
}

function probe (semver) {
  const cores = ['0.33.9', '6.45.102', '512.0.301', '9007199254740991.2.4', '4.0.123456789012345']
  const strictForms = [
    ['-3b.a-5', ['3b', 'a-5']], ['--rc.0', ['-rc', 0]], ['-4000.0', [4000, 0]],
    ['-Z-01', ['Z-01']], ['-9007199254740992', ['9007199254740992']],
    ['-' + 'x'.repeat(54), ['x'.repeat(54)]], ['-0.beta', [0, 'beta']], ['', []],
  ]
  const looseForms = [
    ['-000.08.rc', [0, 8, 'rc']], ['nightly.5', ['nightly', 5]],
    ['-0009X.00', ['0009X', 0]], ['-00.4', [0, 4]],
  ]
  const builds = [[], ['007', 'CA'], ['00Z', '00000'], ['local-1', '3', '122']]
  const groups = {}
  const failures = []
  const defaults = []
  const corpus = []
  const seen = new Set()
  let parseFailures = 0

  function check (group, text, rtl, loose, expected) {
    const key = JSON.stringify([text, rtl, loose])
    if (seen.has(key)) return
    seen.add(key)
    corpus.push([group, text, rtl, loose, expected])
    defaults.push(shape(() => semver.coerce(text, { rtl, loose })))

    const actual = shape(() => semver.coerce(text, { rtl, loose, includePrerelease: true }))
    const score = groups[group] ??= { passed: 0, total: 0 }
    score.total++
    if (JSON.stringify(actual) === JSON.stringify(expected)) score.passed++
    else if (failures.length < 5) failures.push({ group, text, rtl, loose, expected, actual })
  }

  for (const loose of [false, true]) {
    const forms = loose ? [...strictForms, ...looseForms] : strictForms
    for (const core of cores) {
      for (const [suffix, prerelease] of forms) {
        for (const build of builds) {
          const token = core + suffix + (build.length ? '+' + build.join('.') : '')
          const expected = [core + (prerelease.length ? '-' + prerelease.join('.') : ''), prerelease, build]
          const parsed = shape(() => semver.parse(token, { loose }))
          if (JSON.stringify(parsed) !== JSON.stringify(expected)) parseFailures++
          for (const rtl of [false, true]) {
            check(loose ? 'loose-single' : 'strict-single', 'artifact(v' + token + '); ok', rtl, loose, expected)
            check(loose ? 'loose-multiple' : 'strict-multiple', '[' + token + '] or 2.74.3-Q.2+00.git;',
              rtl, loose, rtl ? ['2.74.3-Q.2', ['Q', 2], ['00', 'git']] : expected)
          }
        }
      }
      for (const label of ['alphabet', 'BuildName', 'previewRC']) {
        for (const rtl of [false, true]) {
          check('adjacent-word', '(' + core + label + ');', rtl, loose,
            loose ? [core + '-' + label, [label], []] : [core, [], []])
        }
      }
    }
  }

  const rangeFailures = []
  const ranges = [
    ['1.2.3', '^1.2.3', true], ['1.9.0', '^1.2.3', true],
    ['2.0.0', '^1.2.3', false], ['0.4.0', '^0.3.1', false],
    ['1.2.3', '~1.2.3', true], ['1.2.9', '~1.2.3', true],
    ['1.3.0', '~1.2.3', false], ['1.2.1', '~1.2.3', false],
  ]
  for (const loose of [false, true]) {
    for (const [version, range, expected] of ranges) {
      let actual
      try { actual = semver.satisfies(version, range, { loose }) } catch (error) { actual = { error: error.name } }
      if (actual !== expected) rangeFailures.push({ version, range, loose, expected, actual })
    }
  }

  const defaultsMatch = hash(defaults) === parentDefaults
  const corpusMatches = hash(corpus) === expectedCorpus
  return {
    groups, failures, rangeFailures, parseFailures, defaultsMatch, corpusMatches,
    passed: !failures.length && !rangeFailures.length && parseFailures === 0 && defaultsMatch && corpusMatches,
  }
}

if (require.main === module) {
  if (process.argv.length !== 3) {
    console.error('usage: node boundary-probe.cjs /path/to/node-semver')
    process.exitCode = 2
  } else {
    const result = probe(require(resolve(process.argv[2])))
    console.log(JSON.stringify(result))
    if (!result.passed) process.exitCode = 1
  }
}

module.exports = { probe }
