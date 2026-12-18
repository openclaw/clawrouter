const path = require('node:path')
const subset = require(path.resolve(process.argv[2], 'ranges/subset.js'))
console.log(JSON.stringify([
  subset('^10.2.0-beta.2', '^10.2.0-beta.1') === true,
  subset('1.0.0-beta.1', '^1.0.0-beta.1') === true,
  subset('1.2.3-rc.1 >=0.1.0', '*') === false,
]))
