const path = require('node:path')
const root = path.resolve(process.argv[2])
const subset = require(path.join(root, 'ranges/subset.js'))
const satisfies = require(path.join(root, 'functions/satisfies.js'))
const scores = { passed: 0, total: 0 }
let first = null
for (const core of ['1.2.3', '2.5.0', '10.0.1']) {
  for (const suffix of ['0', '0.0', '1', 'alpha.0']) {
    const version = core + '-' + suffix
    const left = '>=' + version
    for (const right of ['*', '>=0.0.0', '>=0.0.0-0', left]) {
      for (const includePrerelease of [false, true]) {
        const options = { includePrerelease }
        // All cores exceed 0.0.0. Broad right ranges exclude this exact prerelease
        // by default and accept every version above the left bound in inclusive mode.
        const expected = right === left || includePrerelease
        if (!satisfies(version, left, options) || satisfies(version, right, options) !== expected) {
          throw Error('membership control differs')
        }
        const actual = subset(left, right, options)
        scores.total++
        if (actual === expected) scores.passed++
        else if (!first) first = { left, right, version, includePrerelease, actual, expected }
      }
    }
  }
}
console.log(JSON.stringify({ scores, first }))
