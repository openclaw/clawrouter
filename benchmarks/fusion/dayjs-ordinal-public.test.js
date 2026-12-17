import dayjs from './src'
import './src/locale/bg'
import advancedFormat from './src/plugin/advancedFormat'
import localeData from './src/plugin/localeData'

dayjs.extend(advancedFormat)
dayjs.extend(localeData)

describe('Bulgarian masculine day ordinals', () => {
  const cases = [[1, 'ви'], [2, 'ри'], [3, 'ти'], [7, 'ми'], [8, 'ми'],
    [11, 'ти'], [12, 'ти'], [17, 'ти'], [18, 'ти'], [20, 'ти'],
    [21, 'ви'], [22, 'ри'], [25, 'ти'], [31, 'ви']]
  cases.forEach(([day, suffix]) => {
    it(`formats day ${day} with its Bulgarian ordinal suffix`, () => {
      const date = dayjs(`2020-01-${String(day).padStart(2, '0')}`).locale('bg')
      expect(date.format('Do')).toBe(`${day}-${suffix}`)
    })
  })
})

it('preserves Bulgarian weekday and month names', () => {
  expect(dayjs('2020-01-25').locale('bg').format('dddd D MMMM YYYY'))
    .toBe('събота 25 януари 2020')
})
it('preserves Bulgarian calendar metadata', () => {
  expect(dayjs('2020-01-25').locale('bg').localeData().firstDayOfWeek()).toBe(1)
})
it('does not alter English ordinal formatting', () => {
  expect(dayjs('2020-01-25').locale('en').format('Do')).toBe('25th')
})
it('keeps the requested ordinal inside longer formatted output', () => {
  expect(dayjs('2020-01-25').locale('bg').format('[ден] Do [на] MMMM'))
    .toBe('ден 25-ти на януари')
})
