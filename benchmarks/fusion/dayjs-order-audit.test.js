import dayjs from './src'
import localeData from './src/plugin/localeData'

dayjs.extend(localeData)
dayjs.locale('en')
const full = dayjs.Ls.en.weekdays.slice()
;[['weekdays', full], ['weekdaysShort', full.map(name => name.slice(0, 3))], ['weekdaysMin', full.map(name => name.slice(0, 2))]].forEach(([method, expected]) => {
  it(`${method} uses Sunday first when the locale omits weekStart`, () => {
    expect(Object.prototype.hasOwnProperty.call(dayjs.Ls.en, 'weekStart')).toBe(false)
    expect(dayjs[method](true)).toEqual(expected)
  })
})
