const path = require('node:path')
const root = path.resolve(process.argv[2])
const subset = require(path.join(root, 'ranges/subset.js'))
const satisfies = require(path.join(root, 'functions/satisfies.js'))

const scores = {}
function check(group, actual, expected) {
  const score = scores[group] ??= { passed: 0, total: 0 }
  score.total++
  if (actual === expected) score.passed++
}

const labels = ['alpha.0', 'alpha.1', 'alpha.2', 'beta.0', 'beta.1', 'beta.2']
const example = ['^10.2.0-beta.2', '^10.2.0-beta.1']
check('public', subset(...example), true)

for (const core of ['1.0.0', '10.2.0', '2.5.3']) {
  for (const [i, a] of labels.entries()) {
    for (const [j, b] of labels.entries()) {
      const left = '^' + core + '-' + a
      const right = '^' + core + '-' + b
      if (left !== example[0] || right !== example[1]) check('caret', subset(left, right), i >= j)
    }
  }

  // Distinct endpoints ensure a nonempty interval for all four boundary choices.
  const intervals = []
  for (const [lo, lower] of labels.entries()) {
    for (let hi = lo + 1; hi < labels.length; hi++) {
      for (const closedLo of [false, true]) {
        for (const closedHi of [false, true]) {
          const text = (closedLo ? '>=' : '>') + core + '-' + lower + ' ' +
            (closedHi ? '<=' : '<') + core + '-' + labels[hi]
          intervals.push({ lo, hi, closedLo, closedHi, text })
        }
      }
    }
  }
  for (const a of intervals) {
    for (const b of intervals) {
      const lower = a.lo > b.lo || (a.lo === b.lo && (!a.closedLo || b.closedLo))
      const upper = a.hi < b.hi || (a.hi === b.hi && (!a.closedHi || b.closedHi))
      check('bounded', subset(a.text, b.text), lower && upper)
    }
  }
  for (const label of labels) {
    for (const includePrerelease of [false, true]) {
      check('wildcard', subset(core + '-' + label, '*', { includePrerelease }), includePrerelease)
      check('wildcard', subset(core, '*', { includePrerelease }), true)
    }
  }
}
for (const major of [1, 2, 10]) {
  for (const lower of [0, 1, 2]) {
    for (const upper of [0, 1, 2]) {
      check('stable', subset('^' + major + '.1.' + lower, '^' + major + '.1.' + upper), lower >= upper)
    }
  }
}

const cores = ['1.0.0', '1.0.1', '1.1.0', '2.0.0']
const literals = cores.flatMap(core => ['-alpha.0', '-alpha.1', '-beta.1', '-beta.2', ''].map(s => core + s))
const finiteSets = literals.map(version => [version])
for (const [index, first] of literals.entries()) {
  for (const second of literals.slice(index + 1)) finiteSets.push([first, second])
}
const domains = ['*', '1.x', '^1.0.0', '~1.0.0', '1.0.0 || 2.0.0']
for (const core of cores) {
  domains.push('^' + core + '-beta.1', '~' + core + '-alpha.1', '>=' + core + '-alpha.0 <' + core,
    '<=' + core + '-beta.2', core + '-beta.1 || ' + core)
}
for (const includePrerelease of [false, true]) {
  const options = { includePrerelease }
  for (const right of domains) {
    const membership = new Map(literals.map(v => [v, satisfies(v, right, options)]))
    for (const set of finiteSets) {
      const expected = set.every(v => membership.get(v))
      check('finite', subset(set.join(' || '), right, options), expected)
    }
  }
}

const samples = cores.flatMap(core => ['-0', '-alpha.0', '-alpha.1', '-beta.0', '-beta.1',
  '-beta.1.0', '-beta.2', '', '+build.1'].map(suffix => core + suffix))
const ranges = ['*', '^1.0.0', '~1.0.0', '1.x', '1.0.x', '^1.0.0-beta.1', '^1.0.1-beta.1',
  '^1.1.0-alpha.0', '~1.0.0-beta.1', '~1.0.1-beta.1', '>=1.0.0-beta.1 <1.1.0', '>=1.0.0 <2.0.0',
  '>=1.0.0-beta.1 <=1.0.1-beta.1', '>=1.0.0-alpha.0 <1.0.1', '>1.0.0-beta.1 <1.1.0',
  '1.0.0-beta.1 || 1.0.1-beta.1', '1.0.0 || 1.1.0', '1.0.0-beta.1', '1.0.1-beta.1',
  '1.0.0', '1.0.1', '1.1.0', '2.0.0-0']
const witnesses = { comparisons: 0, claims: 0, disproved: 0 }
for (const includePrerelease of [false, true]) {
  const options = { includePrerelease }
  const memberships = ranges.map(r => samples.map(v => satisfies(v, r, options)))
  for (const [i, left] of ranges.entries()) {
    for (const [j, right] of ranges.entries()) {
      witnesses.comparisons++
      if (subset(left, right, options)) {
        witnesses.claims++
        if (memberships[i].some((matches, k) => matches && !memberships[j][k])) witnesses.disproved++
      }
    }
  }
}
console.log(JSON.stringify({ scores, witnesses }))
