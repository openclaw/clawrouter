const dayjs = require(process.env.FUSION_SOURCE_ROOT + '/src').default
const customParseFormat = require(process.env.FUSION_SOURCE_ROOT + '/src/plugin/customParseFormat').default
const utc = require(process.env.FUSION_SOURCE_ROOT + '/src/plugin/utc').default
const MockDate = require('mockdate')
dayjs.extend(customParseFormat)
dayjs.extend(utc)
beforeEach(() => MockDate.set(new Date('2020-06-15T12:00:00Z')))
afterEach(() => MockDate.reset())
const zones = [['+08:00', 480], ['-05:30', -330], ['+00:00', 0]]
const dates = [['2001', 'YYYY', 0, 1], ['2001-04', 'YYYY-MM', 3, 1], ['2001-04-02', 'YYYY-MM-DD', 3, 2]]
zones.forEach(([zone, minutes]) => {
  dates.forEach(([text, format, month, day]) => {
    it(format + ' with offset ' + zone, () => {
      const input = text + ' ' + zone, pattern = format + ' Z'
      const expected = Date.UTC(2001, month, day) - minutes * 60000
      expect(dayjs(input, pattern).isValid()).toBe(true)
      expect(dayjs(input, pattern).valueOf()).toBe(expected)
      expect(dayjs.utc(input, pattern).valueOf()).toBe(expected)
    })
  })
})
it('a bare year starts at January 1 rather than the current month', () => {
  expect(dayjs('2001', 'YYYY').format('YYYY-MM-DD HH:mm:ss')).toBe('2001-01-01 00:00:00')
})
it('a bare year and month start on day 1', () => {
  expect(dayjs('2001-04', 'YYYY-MM').format('YYYY-MM-DD HH:mm:ss')).toBe('2001-04-01 00:00:00')
})
it('UTC year parsing defaults to January 1', () => {
  expect(dayjs.utc('2001', 'YYYY').valueOf()).toBe(Date.UTC(2001, 0, 1))
})
