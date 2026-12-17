const fs = require('fs')
const path = require('path')
const source = process.env.FUSION_SOURCE_ROOT
const MockDate = require(path.join(process.env.FUSION_DEPENDENCIES_ROOT, 'mockdate'))
const helpers = [['isToday', 0], ['isTomorrow', 1], ['isYesterday', -1]]
const clocks = [['ordinary', 2020, 5, 15], ['leap', 2020, 1, 29], ['year', 2020, 11, 31], ['spring DST', 2020, 2, 8], ['fall DST', 2020, 10, 1]]
function instance(name, date) {
  jest.resetModules()
  const dayjs = require(path.join(source, 'src')).default
  const file = path.join(source, 'src/plugin', name, 'index.js')
  if (fs.existsSync(file)) dayjs.extend(require(file).default)
  return dayjs(date)
}
afterEach(() => MockDate.reset())
clocks.forEach(([label, year, month, day]) => {
  helpers.forEach(([name, target]) => {
    ;[-1, 0, 1].forEach((offset) => {
      it(`${name} ${label} end-of-day offset ${offset}`, () => {
        MockDate.set(new Date(year, month, day, 12))
        const value = instance(name, new Date(year, month, day + offset, 23, 59, 59, 999))
        expect(typeof value[name]).toBe('function')
        const before = value.valueOf()
        expect(value[name]()).toBe(offset === target)
        expect(value.valueOf()).toBe(before)
      })
    })
    it(`${name} ${label} start of matching day`, () => {
      MockDate.set(new Date(year, month, day, 12))
      const value = instance(name, new Date(year, month, day + target, 0))
      expect(typeof value[name]).toBe('function')
      const before = value.valueOf()
      expect(value[name]()).toBe(true)
      expect(value.valueOf()).toBe(before)
    })
  })
})
helpers.forEach(([name, target]) => {
  it(`${name} installs independently`, () => {
    MockDate.set(new Date(2020, 5, 15, 12))
    const value = instance(name, new Date(2020, 5, 15 + target, 12))
    expect(typeof value[name]).toBe('function')
    expect(value[name]()).toBe(true)
  })
  it(`${name} returns false for invalid dates`, () => {
    MockDate.set(new Date(2020, 5, 15, 12))
    const value = instance(name, 'invalid')
    expect(typeof value[name]).toBe('function')
    expect(value[name]()).toBe(false)
  })
})
