import dayjs = require('dayjs')
import plugin = require('dayjs/plugin/isYesterday')
dayjs.extend(plugin)
const result: boolean = dayjs().isYesterday()
export = result
