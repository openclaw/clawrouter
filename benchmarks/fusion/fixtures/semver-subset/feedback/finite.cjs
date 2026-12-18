const path = require('node:path')
const root = path.resolve(process.argv[2])
const subset = require(path.join(root, 'ranges/subset.js'))
const satisfies = require(path.join(root, 'functions/satisfies.js'))

function check() {
  let examples
  try {
    examples = [subset('^10.2.0-beta.2', '^10.2.0-beta.1'), subset('1.0.0-beta.1', '^1.0.0-beta.1')]
  } catch (error) {
    return { error: error.name }
  }
  const cores = ['0.3.7', '0.3.8', '3.4.5', '3.5.0']
  const versions = cores.flatMap(core => ['-rc.0', '-rc.1', '-rc.2', ''].map(s => core + s))
  const ranges = ['*', '0.x || 3.x', '0.3.x || 3.4.x']
  for (const c of cores) {
    ranges.push('^' + c + '-rc.0', '~' + c + '-rc.1', '>=' + c + '-rc.0 <' + c,
      c + '-rc.1 || ' + c, '>=' + c + '-rc.1 <= ' + c + '-rc.2', '^' + c + '-rc.0 || 3.4.x')
  }
  const sets = []
  for (const [i, a] of versions.entries()) {
    sets.push([a])
    for (let j = i + 1; j < versions.length; j++) {
      sets.push([a, versions[j]])
      for (const c of versions.slice(j + 1)) sets.push([a, versions[j], c])
    }
  }
  const passed = [0, 0, 0]
  const totals = [0, 0, 0]
  for (const includePrerelease of [false, true]) {
    const options = { includePrerelease }
    for (const range of ranges) {
      const members = new Set(versions.filter(v => satisfies(v, range, options)))
      for (const set of sets) {
        const size = set.length - 1
        totals[size]++
        if (subset(set.join(' || '), range, options) === set.every(v => members.has(v))) passed[size]++
      }
    }
  }
  return { examples, passed, totals }
}
console.log(JSON.stringify(check()))
