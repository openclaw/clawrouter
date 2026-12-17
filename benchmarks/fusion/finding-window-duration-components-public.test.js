const dayjs = require(process.env.FUSION_SOURCE_ROOT + '/src').default
const duration = require(process.env.FUSION_SOURCE_ROOT + '/src/plugin/duration').default
dayjs.extend(duration)
const cases = [
  [0, [0, 0, 0, 0, 0, 0, 0]],
  [500, [0, 0, 0, 0, 0, 0, 500]],
  [1500, [0, 0, 0, 0, 0, 1, 500]],
  [61000, [0, 0, 0, 0, 1, 1, 0]],
  [3601000, [0, 0, 0, 1, 0, 1, 0]],
  [90061001, [0, 0, 1, 1, 1, 1, 1]],
  [2592001000, [0, 1, 0, 0, 0, 1, 0]],
  [31536061000, [1, 0, 0, 0, 1, 1, 0]]
]
cases.forEach(([ms, expected]) => {
  it('numeric component getters at ' + ms, () => {
    const value = dayjs.duration(ms)
    expect([value.years(), value.months(), value.days(), value.hours(), value.minutes(), value.seconds(), value.milliseconds()]).toEqual(expected)
    expect(value.asMilliseconds()).toBe(ms)
  })
})
it('get unit aliases return components', () => {
  const value = dayjs.duration(90061001)
  expect(['s', 'second', 'seconds'].map(unit => value.get(unit))).toEqual([1, 1, 1])
  expect(['m', 'minute', 'minutes'].map(unit => value.get(unit))).toEqual([1, 1, 1])
  expect(['h', 'hour', 'hours'].map(unit => value.get(unit))).toEqual([1, 1, 1])
})
it('as getters retain totals', () => {
  const value = dayjs.duration(90061001)
  expect(value.asSeconds()).toBe(90061.001)
  expect(value.asMinutes()).toBe(90061001 / 60000)
  expect(value.asHours()).toBe(90061001 / 3600000)
  expect(value.asDays()).toBe(90061001 / 86400000)
})
it('weeks retain elapsed whole weeks across month boundaries', () => {
  expect(dayjs.duration(2592001000).weeks()).toBe(4)
  expect(dayjs.duration(31536061000).weeks()).toBe(52)
})
it('getters preserve the duration and clone totals', () => {
  const value = dayjs.duration(90061001), before = value.toISOString()
  value.seconds(); value.minutes(); value.hours(); value.days()
  expect(value.toISOString()).toBe(before)
  expect(value.clone().asMilliseconds()).toBe(90061001)
})
