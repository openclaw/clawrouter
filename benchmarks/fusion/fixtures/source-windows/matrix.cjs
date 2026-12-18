const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const [pkg, candidate] = process.argv.slice(2)
const implementation = require(candidate)
const observations = []
const checks = []

function check(test) {
  try {
    test()
    checks.push(true)
  } catch (error) {
    if (error.code !== 'ERR_ASSERTION') throw error
    checks.push(false)
  }
}

function observe(group, key, run) {
  let value
  try {
    value = ['return', run()]
  } catch (error) {
    value = ['throw', error.name]
  }
  observations.push({
    group, key, digest: createHash('sha256').update(JSON.stringify(value)).digest('hex'),
  })
}

function formatter() {
  const objectDirectives = ['%o', '%O', '%j']
  for (const directive of objectDirectives) {
    for (const prefix of ['test: ', '[record] ']) {
      const pattern = prefix + directive + ' done'
      check(() => assert.equal(implementation(pattern, [undefined]), pattern))
    }
  }
  for (const [pattern, args, expected] of [
    ['data: %o', [{ x: 1 }], 'data: {"x":1}'], ['data: %i', [4], 'data: 4'],
    ['message: %s', ['ok'], 'message: ok'], ['message: %o', [], 'message: %o'],
  ]) check(() => assert.equal(implementation(pattern, args), expected))

  for (const prefix of ['', 'msg: ', '[%s] ']) {
    for (const suffix of ['', ' rest', ' + %s']) {
      for (const directive of [...objectDirectives, '%s', '%d', '%%']) {
        for (const [tag, value] of [['unset', undefined], ['object', { n: 2 }], ['string', 'x'], ['null', null]]) {
          const args = [...(prefix === '[%s] ' ? ['tag'] : []), value, ...(suffix === ' + %s' ? ['end'] : [])]
          const target = tag === 'unset' && objectDirectives.includes(directive)
          observe(target ? 'target' : 'other', [prefix, directive, suffix, tag],
            () => implementation(prefix + directive + suffix, args))
        }
      }
    }
  }
}

function graph(kind) {
  const child = { leaf: 1 }
  const root = kind === 'array' ? [{ z: child }, { q: 2 }, [child]] : { b: { inner: child }, a: child, c: [child] }
  if (kind === 'cycle') child.back = root
  return root
}

function fingerprint(root) {
  const seen = new Map()
  function encode(value) {
    if (!value || typeof value !== 'object') return value
    if (seen.has(value)) return { ref: seen.get(value) }
    seen.set(value, seen.size)
    return [Array.isArray(value), Object.keys(value).map(key => [key, encode(value[key])])]
  }
  return JSON.stringify(encode(root))
}

function stringify() {
  const modes = [['normal', implementation], ['stable', implementation.stable]]
  for (const [, fn] of modes) {
    check(() => {
      const value = { a: { b: { c: { d: { e: 7 } } } } }
      const before = JSON.stringify(value)
      const result = fn(value, null, 0, { depthLimit: 1, edgesLimit: 20 })
      assert(result.includes('"[...]"'))
      assert(!result.includes('"e"'))
      assert.equal(JSON.stringify(value), before)
    })
    check(() => {
      const value = { a: { n: 1 }, b: { n: 2 }, c: { n: 3 } }
      const actual = JSON.parse(fn(value, null, 0, { depthLimit: 10, edgesLimit: 1 }))
      assert.deepEqual(actual.a, { n: 1 })
      assert.equal(actual.c, '[...]')
      assert.deepEqual(value.c, { n: 3 })
    })
    check(() => {
      const value = { a: { b: { c: 1 } }, d: [1, 2, 3] }
      assert.deepEqual(JSON.parse(fn(value)), value)
    })
    check(() => {
      const value = { label: 'root' }
      value.self = value
      assert.equal(JSON.parse(fn(value)).self, '[Circular]')
      assert.equal(value.self, value)
    })
  }

  const options = [undefined, {}, { depthLimit: 1 }, { edgesLimit: 1 }]
  for (const depthLimit of [1, 2, 4]) {
    for (const edgesLimit of [1, 2, 4]) options.push({ depthLimit, edgesLimit })
  }
  for (const kind of ['array', 'object', 'cycle']) {
    for (const [mode, fn] of modes) {
      for (const limits of options) {
        const group = limits && Object.keys(limits).length ? 'explicit' : 'legacy'
        observe(group, [kind, mode, limits], () => {
          const value = graph(kind)
          const before = fingerprint(value)
          const result = limits === undefined ? fn(value, null, 0) : fn(value, null, 0, limits)
          return [result, before === fingerprint(value)]
        })
      }
    }
  }
}

if (pkg === 'quick-format-unescaped') formatter()
else if (pkg === 'fast-safe-stringify') stringify()
else throw Error('unknown package')

process.stdout.write(JSON.stringify({ checks, observations }))
