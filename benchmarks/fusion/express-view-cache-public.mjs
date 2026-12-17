import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {createRequire} from 'node:module';
const root = process.env.FUSION_SOURCE_ROOT;
assert(root);
const require = createRequire(import.meta.url);
const express = require(root);
function fixture(cache = true) {
  const app = express(); const created = [];
  function View(name) {this.name = name; this.path = '/virtual/' + name; this.id = created.length + 1; created.push(this);}
  View.prototype.render = function(options, callback) {callback(null, {id: this.id, name: this.name, value: options.value, cacheKey: options.cacheKey});};
  app.set('view', View); app.set('view cache', cache);
  return {app, created, render(name, options = {}) {return new Promise((resolve, reject) => app.render(name, options, (error, value) => error ? reject(error) : resolve(value)));}};
}
test('different custom keys create separate cached views for one template', async () => {
  const f = fixture(); const a = await f.render('page.tpl', {cacheKey: 'variant-a'}); const b = await f.render('page.tpl', {cacheKey: 'variant-b'});
  assert.notEqual(a.id, b.id); assert.equal(f.created.length, 2);
});
test('a repeated custom key reuses its own cached view', async () => {
  const f = fixture(); const a = await f.render('page.tpl', {cacheKey: 'variant-a'}); await f.render('page.tpl', {cacheKey: 'variant-b'});
  const again = await f.render('page.tpl', {cacheKey: 'variant-a'}); assert.equal(again.id, a.id); assert.equal(f.created.length, 2);
});
test('omitting custom keys preserves filename caching', async () => {
  const f = fixture(); const a = await f.render('page.tpl'); const b = await f.render('page.tpl');
  assert.equal(a.id, b.id); assert.equal(f.created.length, 1);
});
test('different filenames remain separate without custom keys', async () => {
  const f = fixture(); const a = await f.render('one.tpl'); const b = await f.render('two.tpl');
  assert.notEqual(a.id, b.id); assert.equal(f.created.length, 2);
});
test('custom keys do not enable disabled caching', async () => {
  const f = fixture(false); const a = await f.render('page.tpl', {cacheKey: 'same'}); const b = await f.render('page.tpl', {cacheKey: 'same'});
  assert.notEqual(a.id, b.id); assert.equal(f.created.length, 2);
});
test('per-render cache false overrides enabled app caching', async () => {
  const f = fixture(); const primed = await f.render('page.tpl', {cacheKey: 'same'});
  const a = await f.render('page.tpl', {cacheKey: 'same', cache: false}); const b = await f.render('page.tpl', {cacheKey: 'same', cache: false});
  assert.notEqual(a.id, primed.id); assert.notEqual(a.id, b.id);
  assert.equal((await f.render('page.tpl', {cacheKey: 'same'})).id, primed.id); assert.equal(f.created.length, 3);
});
test('per-render cache true supports custom keys when app caching is disabled', async () => {
  const f = fixture(false); const a = await f.render('page.tpl', {cacheKey: 'a', cache: true}); const b = await f.render('page.tpl', {cacheKey: 'b', cache: true});
  assert.notEqual(a.id, b.id); assert.equal((await f.render('page.tpl', {cacheKey: 'a', cache: true})).id, a.id);
});
test('reusing a view still renders current locals', async () => {
  const f = fixture(); const a = await f.render('page.tpl', {cacheKey: 'same', value: 'first'}); const b = await f.render('page.tpl', {cacheKey: 'same', value: 'second'});
  assert.equal(a.id, b.id); assert.equal(a.value, 'first'); assert.equal(b.value, 'second');
});
test('cache key reaches the view renderer without mutating caller options', async () => {
  const f = fixture(); const options = {cacheKey: 'theme:dark/home', value: 'data'}; const before = {...options};
  assert.equal((await f.render('page.tpl', options)).cacheKey, options.cacheKey); assert.deepEqual(options, before);
});
test('apps keep custom-key caches independent', async () => {
  const a = fixture(), b = fixture(); await a.render('page.tpl', {cacheKey: 'same'}); await b.render('page.tpl', {cacheKey: 'same'});
  assert.equal(a.created.length, 1); assert.equal(b.created.length, 1); assert.notEqual(a.created[0], b.created[0]);
});
