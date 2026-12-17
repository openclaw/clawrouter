import dayjs from './src'

function dateWithYear(year) {
  const date = new Date(2000, 0, 2, 3, 4, 5, 6)
  date.setFullYear(year)
  return dayjs(date)
}

;[0, 1, 12, 202, 999].forEach((year) => {
  it(`YYYY pads nonnegative year ${year} to four digits`, () => {
    expect(dateWithYear(year).format('YYYY')).toBe(String(year).padStart(4, '0'))
  })
})

;[1000, 2024, 10000].forEach((year) => {
  it(`YYYY preserves year ${year} without truncation`, () => {
    expect(dateWithYear(year).format('YYYY')).toBe(String(year))
  })
})

it('formats the reported string input with a padded year', () => {
  expect(dayjs('0202-01-01').format('YYYY-MM-DD')).toBe('0202-01-01')
})
it('keeps surrounding date and clock tokens', () => {
  expect(dateWithYear(202).format('YYYY/MM/DD HH:mm:ss.SSS')).toBe('0202/01/02 03:04:05.006')
})
it('pads every unescaped YYYY occurrence', () => {
  expect(dateWithYear(12).format('YYYY [year] YYYY')).toBe('0012 year 0012')
})
it('preserves escaped YYYY literals', () => {
  expect(dateWithYear(12).format('[YYYY] YYYY')).toBe('YYYY 0012')
})
it('preserves existing YY semantics', () => {
  expect(dateWithYear(202).format('YY')).toBe('02')
})
it('preserves invalid-date output', () => {
  expect(dayjs('invalid').format('YYYY')).toBe('Invalid Date')
})
it('formatting does not mutate its input', () => {
  const value = dateWithYear(202)
  const before = value.valueOf()
  value.format('YYYY')
  expect(value.valueOf()).toBe(before)
  expect(value.year()).toBe(202)
})
