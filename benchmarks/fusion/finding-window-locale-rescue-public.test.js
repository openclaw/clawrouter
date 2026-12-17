const dayjs = require(process.env.FUSION_SOURCE_ROOT + '/src').default
const relativeTime = require(process.env.FUSION_SOURCE_ROOT + '/src/plugin/relativeTime').default
dayjs.extend(relativeTime)
const locales = ['ar-ly', 'mr', 'sl', 'lv', 'de-ch', 'it-ch']
locales.forEach(name => require(process.env.FUSION_SOURCE_ROOT + '/src/locale/' + name))
const base = dayjs('2020-06-15T12:00:00')
const amounts = [[1, 'minute'], [2, 'hour'], [3, 'day'], [3, 'month'], [2, 'year']]
locales.forEach(name => {
  ;['future', 'past', 'bare'].forEach(kind => {
    it(name + ' localized relative time ' + kind, () => {
      amounts.forEach(([amount, unit]) => {
        const delta = kind === 'past' ? -amount : amount
        const target = base.add(delta, unit)
        const actual = target.locale(name).from(base, kind === 'bare')
        const english = target.locale('en').from(base, kind === 'bare')
        expect(typeof actual).toBe('string')
        expect(actual.trim().length).toBeGreaterThan(0)
        expect(actual).not.toBe(english)
        expect(actual).not.toMatch(/undefined|NaN/)
        if (name === 'ar-ly') expect(actual).toMatch(/[\u0600-\u06ff]/)
        if (name === 'mr') expect(actual).toMatch(/[\u0900-\u097f]/)
      })
    })
  })
})
