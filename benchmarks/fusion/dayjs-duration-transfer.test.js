import dayjs from './src'
import duration from './src/plugin/duration'
dayjs.extend(duration)

for (const weeks of [0, 0.5, 1, 2, 4, 12]) {
  for (const days of [0, 1, 4, 12]) {
    for (const months of [0, 2]) {
      for (const hours of [0, 3]) {
        for (const minutes of [0, 5]) {
          it([weeks, days, months, hours, minutes].join('/'), () => {
            const part = (n, unit) => n ? String(n) + unit : ''
            const clock = hours || minutes ? 'T' + part(hours, 'H') + part(minutes, 'M') : ''
            const input = 'P' + part(months, 'M') + weeks + 'W' + part(days, 'D') + clock
            const components = part(months, 'M') + part(7 * weeks + days, 'D') + clock
            const expected = 'P' + (components || '0D')
            const millis = ((months * 30 + 7 * weeks + days) * 24 * 60 + hours * 60 + minutes) * 60000
            const value = dayjs.duration(input)
            expect(value.asMilliseconds()).toBe(millis)
            expect(value.toISOString()).toBe(expected)
            expect(dayjs.duration({ weeks, days, months, hours, minutes }).toISOString()).toBe(expected)
          })
        }
      }
    }
  }
}
