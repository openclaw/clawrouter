import dayjs from './src'
import duration from './src/plugin/duration'

dayjs.extend(duration)
const day = 86400000
;[[0, 0], [1, 7], [2, 14], [0.5, 3.5], [12, 84]].forEach(([weeks, days]) => {
  it(`parses P${weeks}W as ${days} days`, () => {
    const value = dayjs.duration(`P${weeks}W`)
    expect(value.asMilliseconds()).toBe(days * day)
    expect(value.asWeeks()).toBe(weeks)
    expect(value.toISOString()).toBe(`P${days}D`)
  })
})
it('adds weeks to mixed month and day components without changing month convention', () => {
  const value = dayjs.duration('P2M3W4D')
  expect(value.toISOString()).toBe('P2M25D')
  expect(value.asDays()).toBe(85)
  expect(value.asWeeks()).toBeCloseTo(85 / 7, 12)
})
it('combines week, day and clock components numerically', () => {
  const value = dayjs.duration('P1W2DT3H')
  expect(value.toISOString()).toBe('P9DT3H')
  expect(value.asHours()).toBe(219)
})
it('preserves year components when adding weeks', () => {
  const value = dayjs.duration('P1Y1W')
  expect(value.toISOString()).toBe('P1Y7D')
  expect(value.asDays()).toBe(372)
})
it('keeps existing strings without weeks unchanged', () => {
  const value = dayjs.duration('P2M4D')
  expect(value.toISOString()).toBe('P2M4D')
  expect(value.asDays()).toBe(64)
})
it('keeps object duration weeks and days unchanged', () => {
  const value = dayjs.duration({ weeks: 2, days: 3 })
  expect(value.toISOString()).toBe('P17D')
  expect(value.asDays()).toBe(17)
})
it('preserves duration value when cloning a parsed week string', () => {
  const value = dayjs.duration('P3W')
  expect(value.clone().asMilliseconds()).toBe(21 * day)
  expect(value.asMilliseconds()).toBe(21 * day)
})
it('keeps numeric durations unchanged', () => {
  expect(dayjs.duration(7 * day).toISOString()).toBe('P7D')
})
