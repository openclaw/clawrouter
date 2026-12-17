const dayjs = require(process.env.FUSION_SOURCE_ROOT + '/src').default
const advancedFormat = require(process.env.FUSION_SOURCE_ROOT + '/src/plugin/advancedFormat').default
require(process.env.FUSION_SOURCE_ROOT + '/src/locale/sv')
dayjs.extend(advancedFormat)
;[1, 2, 3, 10, 20, 21, 22, 23, 30, 31].forEach(day => {
  ;[1, 13].forEach(hour => {
    it('Swedish ordinal day ' + day + ' at hour ' + hour, () => {
      const input = '2019-01-' + String(day).padStart(2, '0') + 'T' + String(hour).padStart(2, '0') + ':00:00'
      const expected = String(day) + ([1, 2].includes(day % 10) ? 'a' : 'e')
      expect(dayjs(input).locale('sv').format('Do')).toBe(expected)
    })
  })
})
;[['2019-01-01', 'tisdag 1a januari'], ['2019-01-02', 'onsdag 2a januari'], ['2019-01-03', 'torsdag 3e januari']].forEach(([input, expected]) => {
  it('Swedish ordinal in a natural date ' + input, () => {
    expect(dayjs(input).locale('sv').format('dddd Do MMMM')).toBe(expected)
  })
})
