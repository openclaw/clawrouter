const dayjs = require(process.env.FUSION_SOURCE_ROOT + '/src').default
dayjs.locale('test-week-sunday', { ...dayjs.en, weekStart: 0 }, true)
dayjs.locale('test-week-monday', { ...dayjs.en, weekStart: 1 }, true)
const dates = ['2019-12-29', '2019-12-30', '2019-12-31', '2020-01-01', '2020-01-02', '2020-01-03', '2020-01-04']
;[0, 1].forEach(start => {
  dates.forEach((date, index) => {
    it('weekStart ' + start + ' on ' + date, () => {
      const name = start ? 'test-week-monday' : 'test-week-sunday'
      const value = dayjs(date + 'T12:34:56.789').locale(name), before = value.valueOf()
      const first = start ? (index ? '2019-12-30' : '2019-12-23') : '2019-12-29'
      const last = start ? (index ? '2020-01-05' : '2019-12-29') : '2020-01-04'
      expect(value.startOf('week').format('YYYY-MM-DD HH:mm:ss.SSS')).toBe(first + ' 00:00:00.000')
      expect(value.endOf('week').format('YYYY-MM-DD HH:mm:ss.SSS')).toBe(last + ' 23:59:59.999')
      expect(value.valueOf()).toBe(before)
    })
  })
})
it('missing weekStart retains Sunday and week aliases agree', () => {
  const value = dayjs('2020-01-01T12:00:00').locale('en')
  expect(value.startOf('week').format('YYYY-MM-DD')).toBe('2019-12-29')
  expect(value.startOf('w').valueOf()).toBe(value.startOf('week').valueOf())
})
it('week aliases use the instance locale', () => {
  const value = dayjs('2020-01-01T12:00:00').locale('test-week-monday')
  expect(value.startOf('w').format('YYYY-MM-DD')).toBe('2019-12-30')
  expect(value.endOf('weeks').format('YYYY-MM-DD')).toBe('2020-01-05')
})
