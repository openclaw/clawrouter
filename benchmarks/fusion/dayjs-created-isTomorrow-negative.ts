import dayjs = require('dayjs')
import plugin = require('dayjs/plugin/isTomorrow')
dayjs.extend(plugin)
const result: string = dayjs().isTomorrow()
export = result
