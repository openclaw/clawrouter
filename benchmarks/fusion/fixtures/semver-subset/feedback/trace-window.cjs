// Trace two public examples in a trusted node-semver checkout with Node's V8 inspector.
const { Session } = require('node:inspector/promises')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

async function main() {
  const file = path.resolve(process.argv[2], 'ranges/subset.js')
  const subset = require(file)
  const lines = readFileSync(file, 'utf8').split('\n')
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.startPreciseCoverage', {callCount: true, detailed: true})
  async function trace(left, right) {
    const verdict = subset(left, right)
    const { result } = await session.post('Profiler.takePreciseCoverage')
    const script = result.find(item => item.url === pathToFileURL(file).href)
    if (!script) throw Error('missing subset coverage')
    const ranges = script.functions.flatMap(fn => fn.ranges)
    let offset = 0
    const covered = lines.map(line => {
      const first = line.search(/\S/)
      const pos = offset + first
      offset += line.length + 1
      if (first < 0 || /^\s*(\/\/|[{}]+\s*$)/.test(line)) return false
      const covering = ranges.filter(r => r.startOffset <= pos && pos < r.endOffset)
      covering.sort((a,b) => (a.endOffset - a.startOffset) - (b.endOffset - b.startOffset))
      return (covering[0]?.count ?? 0) > 0
    })
    return { verdict, covered }
  }
  try {
    const failing = await trace('1.0.0-beta.1', '^1.0.0-beta.1')
    const passing = await trace('^10.2.0-beta.2', '^10.2.0-beta.1')
    if (failing.verdict !== false || passing.verdict !== true) throw Error('expected a failed singleton and passing caret')
    const unique = failing.covered.flatMap((hit,i) => hit && !passing.covered[i] ? [i+1] : [])
    if (unique.length === 0) throw Error('no distinguishing lines')
    // Join nearby hits across braces and blank lines. Prefer the cluster with most hits.
    const clusters = []
    for (const line of unique) {
      const last = clusters.at(-1)
      if (last && line - last.at(-1) <= 4) last.push(line)
      else clusters.push([line])
    }
    clusters.sort((a,b) => b.length - a.length || a[0] - b[0])
    const hits = clusters[0]
    const startLine = Math.max(1,hits[0] - 8)
    const endLine = Math.min(lines.length,hits.at(-1) + 8)
    console.log(JSON.stringify({unique, sourceWindows:[{startLine,endLine}]}))
  } finally {
    await session.post('Profiler.stopPreciseCoverage')
    session.disconnect()
  }
}
main().catch(error => {console.error(error.message); process.exitCode = 1})
