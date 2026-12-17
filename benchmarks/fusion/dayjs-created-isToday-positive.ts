import dayjs = require('dayjs')
import plugin = require('dayjs/plugin/isToday')
dayjs.extend(plugin)
const result: boolean = dayjs().isToday()
export = result
