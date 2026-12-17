const dayjs = require(process.env.FUSION_SOURCE_ROOT + '/src').default
const customParseFormat = require(process.env.FUSION_SOURCE_ROOT + '/src/plugin/customParseFormat').default
require(process.env.FUSION_SOURCE_ROOT + '/src/locale/es')
dayjs.extend(customParseFormat)
const values = [['01:03 AM', 'hh:mm A', 1], ['12:03 AM', 'hh:mm A', 0], ['01:03 PM', 'hh:mm A', 13], ['12:03 PM', 'hh:mm A', 12], ['01:03 am', 'hh:mm a', 1], ['12:03 am', 'hh:mm a', 0], ['01:03 pm', 'hh:mm a', 13], ['12:03 pm', 'hh:mm a', 12]]
values.forEach(([time, suffix, hour]) => {
  it('strict meridiem ' + time, () => {
    const input = '2020-01-02 ' + time, format = 'YYYY-MM-DD ' + suffix
    const local = dayjs(input, format, true), explicit = dayjs(input, format, 'en', true)
    expect(local.isValid()).toBe(true)
    expect(local.hour()).toBe(hour)
    expect(explicit.isValid()).toBe(true)
    expect(explicit.valueOf()).toBe(local.valueOf())
  })
})
;['2020-13-02 01:03 PM', '2020-01-32 01:03 PM', '2020/01/02 01:03 PM', '2020-01-02 01:03 pm'].forEach(input => {
  it('strictly rejects ' + input, () => {
    expect(dayjs(input, 'YYYY-MM-DD hh:mm A', true).isValid()).toBe(false)
  })
})
it('interleaved explicit and default locales do not leave missing parser state', () => {
  expect(dayjs('2020 Enero 02 01:03 PM', 'YYYY MMMM DD hh:mm A', 'es', true).hour()).toBe(13)
  const value = dayjs('2020-01-02 01:03 PM', 'YYYY-MM-DD hh:mm A', true)
  expect(value.isValid()).toBe(true)
  expect(value.hour()).toBe(13)
})
it('strict no-locale parsing uses the current locale', () => {
  const before = dayjs.locale()
  try {
    dayjs.locale('es')
    const value = dayjs('2020 Enero 02 01:03 PM', 'YYYY MMMM DD hh:mm A', true)
    expect(value.isValid()).toBe(true)
    expect(value.hour()).toBe(13)
  } finally { dayjs.locale(before) }
})
