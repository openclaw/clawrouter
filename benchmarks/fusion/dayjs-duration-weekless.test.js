import dayjs from './src'
import duration from './src/plugin/duration'
dayjs.extend(duration)

const inputs = ['P2M0D', 'P1Y0D', 'P0DT3H', 'P02D', 'P2M04D', 'P2M4D', 'P3DT3H', 'P0D', 'PT3H']
for (const input of inputs) {
  it(input, () => {
    expect(dayjs.duration(input).toISOString()).toBe(input)
  })
}
