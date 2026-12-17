import dayjs from './src'
import ku from './src/locale/ku'

;[0, 1, 11, 12, 13, 23].forEach((hour) => {
  ;['a', 'A'].forEach((token) => {
    it(`localized period for hour ${hour} and token ${token}`, () => {
      const value = dayjs('2020-01-02').hour(hour).minute(7).locale('ku')
      expect(value.format(token)).toBe(hour < 12 ? 'پ.ن' : 'د.ن')
    })
  })
})
it('switches period at noon independently of minute', () => {
  expect(dayjs('2020-01-02T11:59:00').locale('ku').format('A')).toBe('پ.ن')
  expect(dayjs('2020-01-02T12:00:00').locale('ku').format('A')).toBe('د.ن')
})
it('preserves the English period', () => {
  expect(dayjs('2020-01-02T11:00:00').locale('en').format('A')).toBe('AM')
  expect(dayjs('2020-01-02T12:00:00').locale('en').format('a')).toBe('pm')
})
it('preserves existing Kurdish locale format metadata', () => {
  expect(ku.weekStart).toBe(6)
  expect(ku.formats.LT).toBe('HH:mm')
  expect(ku.formats.L).toBe('DD/MM/YYYY')
})
