import dayjs = require('dayjs')
import plugin = require('dayjs/plugin/isTomorrow')
dayjs.extend(plugin)
const result: boolean = dayjs().isTomorrow()
export = result
