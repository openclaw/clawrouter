import dayjs from './src'
import localeData from './src/plugin/localeData'

dayjs.extend(localeData)
const full = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const short = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const min = ['S', 'M', 'T', 'W', 'R', 'F', 'A']
const rotate = (values, start) => values.slice(start).concat(values.slice(0, start))
function select(start, fallback = false) {
  dayjs.locale({ ...dayjs.Ls.en, name: `fixture-${start}-${fallback}`, weekStart: start,
    weekdays: full.slice(), weekdaysShort: fallback ? undefined : short.slice(), weekdaysMin: fallback ? undefined : min.slice() })
}
afterEach(() => dayjs.locale('en'))

;[['weekdays', full], ['weekdaysShort', short], ['weekdaysMin', min]].forEach(([method, values]) => {
  ;[0, 1, 6].forEach(start => {
    it(`${method} respects explicit locale order with weekStart ${start}`, () => {
      select(start)
      expect(dayjs[method]()).toEqual(values)
      expect(dayjs[method](false)).toEqual(values)
      expect(dayjs[method](true)).toEqual(rotate(values, start))
      expect(dayjs[method](true)).toEqual(rotate(values, start))
      expect(dayjs[method]()).toEqual(values)
    })
  })
})
;[['weekdaysShort', 3], ['weekdaysMin', 2]].forEach(([method, length]) => {
  it(`${method} rotates fallback names without explicit short arrays`, () => {
    select(1, true)
    expect(dayjs[method](true)).toEqual(rotate(full.map(name => name.slice(0, length)), 1))
    expect(dayjs[method]()).toEqual(full.map(name => name.slice(0, length)))
  })
})
it('keeps localeData default lists and month access unchanged', () => {
  select(1)
  expect(dayjs.localeData().weekdays()).toEqual(full)
  expect(dayjs.localeData().weekdaysShort()).toEqual(short)
  expect(dayjs.months()).toEqual(dayjs.Ls.en.months)
  expect(dayjs.monthsShort()).toEqual(dayjs.Ls.en.months.map(name => name.slice(0, 3)))
})
it('keeps instance date-name lookup unchanged', () => {
  select(1)
  const date = dayjs('2020-01-08')
  expect(date.localeData().weekdaysShort(date)).toBe('We')
  expect(date.localeData().weekdaysMin(date)).toBe('W')
})
