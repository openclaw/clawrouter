import dayjs from './src'
import moment from 'moment'
import MockDate from 'mockdate'
import badMutable from './src/plugin/badMutable'
import relativeTime from './src/plugin/relativeTime'

dayjs.extend(relativeTime)
dayjs.extend(badMutable)
beforeEach(() => MockDate.set('2020-08-22T00:00:00.000Z'))
afterEach(() => MockDate.reset())

const cases = [
  ['month forward', '2020-08-22', '2020-05-01', 'month', true],
  ['month reverse', '2020-05-01', '2020-08-22', 'month', true],
  ['month ends', '2020-01-31', '2020-02-29', 'month', true],
  ['year leap', '2020-02-29', '2019-02-28', 'year', true],
  ['quarters', '2020-08-22', '2019-01-10', 'quarter', true],
  ['days', '2020-08-22', '2020-05-01', 'day', false],
  ['hours', '2020-08-22T13:12:00', '2020-05-01T06:00:00', 'hour', false],
  ['weeks', '2020-08-22', '2020-05-01', 'week', true]
]
cases.forEach(([name, a, b, unit, floating]) => {
  it(`diff matches the established value without mutation: ${name}`, () => {
    const left = dayjs(a)
    const right = dayjs(b)
    const before = [left.valueOf(), right.valueOf()]
    expect(left.diff(right, unit, floating)).toBeCloseTo(moment(a).diff(moment(b), unit, floating), 10)
    expect([left.valueOf(), right.valueOf()]).toEqual(before)
  })
})
it('returns the reported relative time and preserves the queried instance', () => {
  const value = dayjs('2020-05-01')
  const before = value.valueOf()
  expect(value.fromNow()).toBe('4 months ago')
  expect(value.valueOf()).toBe(before)
})
it('repeated diff queries are stable', () => {
  const a = dayjs('2020-08-22')
  const b = dayjs('2020-05-01')
  const expected = moment('2020-08-22').diff(moment('2020-05-01'), 'month', true)
  expect(a.diff(b, 'month', true)).toBeCloseTo(expected, 10)
  expect(a.diff(b, 'month', true)).toBeCloseTo(expected, 10)
})
it('relative from and to preserve both arguments', () => {
  const a = dayjs('2020-08-22')
  const b = dayjs('2020-05-01')
  const before = [a.valueOf(), b.valueOf()]
  expect(a.from(b)).toBe(moment('2020-08-22').from(moment('2020-05-01')))
  expect(a.to(b)).toBe(moment('2020-08-22').to(moment('2020-05-01')))
  expect([a.valueOf(), b.valueOf()]).toEqual(before)
})
it('keeps the intentional mutable operations mutable', () => {
  const value = dayjs('2020-05-01T12:34:56')
  expect(value.add(1, 'day')).toBe(value)
  expect(value.format('YYYY-MM-DD')).toBe('2020-05-02')
  expect(value.startOf('day')).toBe(value)
  expect(value.hour()).toBe(0)
  expect(value.set('year', 2021)).toBe(value)
  expect(value.year()).toBe(2021)
})
