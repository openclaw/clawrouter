import dayjs from './src'
import updateLocale from './src/plugin/updateLocale'
import './src/locale/de'

dayjs.extend(updateLocale)
const originalInvalidDate = dayjs.Ls.en.invalidDate
beforeEach(() => {
  dayjs.locale('en')
  if (originalInvalidDate === undefined) delete dayjs.Ls.en.invalidDate
  else dayjs.Ls.en.invalidDate = originalInvalidDate
})
afterEach(() => {
  dayjs.locale('en')
  if (originalInvalidDate === undefined) delete dayjs.Ls.en.invalidDate
  else dayjs.Ls.en.invalidDate = originalInvalidDate
})
it('preserves the default invalid-date text when no override exists', () => {
  expect(dayjs(null).format()).toBe('Invalid Date')
})
;[['null', () => null], ['bad string', () => 'not-a-date'], ['NaN', () => NaN], ['invalid Date', () => new Date(NaN)]].forEach(([name, input]) => {
  it(`formats ${name} with the updated locale text`, () => {
    dayjs.updateLocale('en', { invalidDate: '-' })
    expect(dayjs(input()).format()).toBe('-')
    expect(dayjs(input()).format('YYYY-MM-DD')).toBe('-')
  })
})
it('applies a later locale update to an existing invalid instance', () => {
  const invalid = dayjs(null)
  dayjs.updateLocale('en', { invalidDate: 'unavailable' })
  expect(invalid.format()).toBe('unavailable')
})
it('uses a per-instance locale override', () => {
  dayjs.locale({ ...dayjs.Ls.en, name: 'fixture-invalid', invalidDate: 'missing' }, null, true)
  expect(dayjs(null).locale('fixture-invalid').format()).toBe('missing')
})
it('does not leak the English override into another locale', () => {
  dayjs.updateLocale('en', { invalidDate: '-' })
  expect(dayjs(null).locale('de').format()).toBe('Invalid Date')
  expect(dayjs(null).locale('en').format()).toBe('-')
})
it('does not change valid-date formatting', () => {
  dayjs.updateLocale('en', { invalidDate: '-' })
  expect(dayjs('2020-01-25').format('YYYY-MM-DD')).toBe('2020-01-25')
})
it('preserves other locale fields when updating invalid-date text', () => {
  const months = dayjs.Ls.en.months.slice()
  dayjs.updateLocale('en', { invalidDate: '-' })
  expect(dayjs.Ls.en.months).toEqual(months)
  expect(dayjs('2020-01-25').format('MMMM')).toBe('January')
})
