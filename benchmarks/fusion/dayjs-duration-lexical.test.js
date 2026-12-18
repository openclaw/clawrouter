import dayjs from './src'
import duration from './src/plugin/duration'
dayjs.extend(duration)

for (const prefix of ['', '2M', '1Y2M']) {
  for (const days of ['0', '00', '000', '4', '04', '10', '+4', '-4', '0.5', '3.00']) {
    for (const clock of ['', 'T3H', 'T15M', 'T2H5M']) {
      const input = 'P' + prefix + days + 'D' + clock
      it(input, () => {
        expect(dayjs.duration(input).toISOString()).toBe(input)
      })
    }
  }
}
