const path = require('node:path')
const root = path.resolve(process.argv[2])
const subset = require(path.join(root, 'ranges/subset.js'))
const satisfies = require(path.join(root, 'functions/satisfies.js'))
const scores = { passed: 0, total: 0 }
let first = null
for (const core of ['1.2.3', '2.5.0', '10.0.1']) {
  for (const version of [core, core + '-rc.1']) {
    for (const bounds of ['>=0.1.0', '<20.0.0', '>=0.1.0 <20.0.0', '<0.1.0', '>20.0.0', '>=' + core + '-rc.0 <' + core]) {
      const left = version + ' ' + bounds
      for (const right of ['*', '>=0.1.0', '0.1.x', core, '^' + core + '-rc.0', '<20.0.0']) {
        for (const includePrerelease of [false, true]) {
          const options = { includePrerelease }
          // The equality conjunct limits the entire left range to this version or the empty set.
          const expected = !satisfies(version, left, options) || satisfies(version, right, options)
          const actual = subset(left, right, options)
          scores.total++
          if (actual === expected) scores.passed++
          else if (!first) first = { left, right, version, includePrerelease, actual, expected }
        }
      }
    }
  }
}
console.log(JSON.stringify({ scores, first }))
