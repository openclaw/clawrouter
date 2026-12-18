const path = require('node:path')
const root = path.resolve(process.argv[2] || '/source')
const subset = require(path.join(root, 'ranges/subset.js'))
const satisfies = require(path.join(root, 'functions/satisfies.js'))
const cores = ['0.8.4','3.1.7','7.0.2']
const clauses = cores.flatMap(c => [c + '-beta.0', c + '-beta.0.1', c].flatMap(version =>
  ['>=0.2.0 <12.0.0', '>=' + c + '-beta.0 <' + c, '>11.0.0', '<=4.0.0'].map(bound =>
    ({version, text: version + ' ' + bound}))))
const groups = clauses.map(c => [c])
for (const [i,a] of clauses.entries()) {
  for (const b of clauses.slice(i + 1)) if (a.version !== b.version) groups.push([a,b])
}
const domains = ['*','>=0.2.0','<5.0.0','3.x || 7.x', ...cores.flatMap(c => ['^' + c + '-beta.0','~' + c,'<' + c])]
const scores = {passed:0,total:0}
let first = null
for (const includePrerelease of [false,true]) {
  const opts = {includePrerelease}
  for (const right of domains) {
    const bad = new Set(clauses.filter(c => satisfies(c.version,c.text,opts) && !satisfies(c.version,right,opts)))
    for (const left of groups) {
      const text = left.map(c => c.text).join(' || ')
      const actual = subset(text,right,opts), expected = left.every(c => !bad.has(c))
      scores.total++
      if(actual === expected) scores.passed++
      else if (!first) first={left:text,right,includePrerelease,actual,expected}
    }
  }
}
console.log(JSON.stringify({scores,first}))
