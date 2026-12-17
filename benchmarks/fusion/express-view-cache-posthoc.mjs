import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const express = require(process.env.FUSION_SOURCE_ROOT);
for (const key of ['constructor', 'toString', '__proto__']) {
  test('reserved cache key remains a usable own entry: ' + key, async () => {
    const app = express(); let created = 0;
    function View(name) {this.name = name; this.path = '/virtual/' + name; this.id = ++created;}
    View.prototype.render = function(options, callback) {callback(null, this.id);};
    app.set('view', View);
    const prototype = Object.getPrototypeOf(app.cache);
    const render = () => new Promise((resolve, reject) => app.render('ordinary.tpl', {cache: true, cacheKey: key}, (error, value) => error ? reject(error) : resolve(value)));
    assert.equal(await render(), await render()); assert.equal(created, 1);
    assert.equal(Object.getPrototypeOf(app.cache), prototype);
  });
}
