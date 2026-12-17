import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const root = process.env.FUSION_SOURCE_ROOT;
assert(root);
const require = createRequire(import.meta.url);
const Layer = require(path.join(root, 'lib/router/layer.js'));
const childCode = String.raw`
const Layer = require(process.env.FUSION_SOURCE_ROOT + '/lib/router/layer.js');
const kind = process.argv[1];
const marker = new Error('handler failure');
const seen = [], unhandled = [];
let escaped = null;
process.on('unhandledRejection', error => unhandled.push(error === marker ? 'marker' : String(error)));
const next = error => seen.push(error === marker ? 'marker' : error ? String(error.message || error) : null);
let fn, errorMode = false;
switch (kind) {
 case 'async-request': fn = async function(req, res, next) { throw marker; }; break;
 case 'promise-request': fn = function(req, res, next) { return Promise.reject(marker); }; break;
 case 'async-error': errorMode = true; fn = async function(error, req, res, next) { throw marker; }; break;
 case 'resolve-request': fn = function(req, res, next) { return Promise.resolve('done'); }; break;
 case 'resolve-error': errorMode = true; fn = function(error, req, res, next) { return Promise.resolve('done'); }; break;
 case 'legacy-thenable': global.Promise = undefined; fn = function(req, res, next) { return {then(resolve, reject) { reject(marker); }}; }; break;
 case 'then-getter': fn = function(req, res, next) { return Object.defineProperty({}, 'then', {get() { throw marker; }}); }; break;
 default: throw new Error('unknown case');
}
try {
 const layer = new Layer('/', {}, fn);
 if (errorMode) layer.handle_error(new Error('original error'), {}, {}, next);
 else layer.handle_request({}, {}, next);
} catch (error) { escaped = String(error.message || error); }
setTimeout(() => process.stdout.write(JSON.stringify({seen, unhandled, escaped})), 30);
`;
function run(kind) {
  const child = spawnSync(process.execPath, ['-e', childCode, kind], {encoding: 'utf8', timeout: 3000});
  assert.equal(child.error, undefined); assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}
function accepted(kind, expected) {
  const result = run(kind);
  assert.equal(result.escaped, null); assert.deepEqual(result.unhandled, []); assert.deepEqual(result.seen, expected);
}
test('async request exceptions reach next without unhandled rejection', () => accepted('async-request', ['marker']));
test('returned rejected promises reach next', () => accepted('promise-request', ['marker']));
test('async error-handler exceptions reach next', () => accepted('async-error', ['marker']));
test('resolved request promises do not automatically advance the router', () => accepted('resolve-request', []));
test('resolved error-handler promises do not automatically advance the router', () => accepted('resolve-error', []));
test('thenable rejection works without a global Promise constructor', () => accepted('legacy-thenable', ['marker']));
test('throwing then getters reach next through the synchronous error path', () => accepted('then-getter', ['marker']));
test('synchronous request exceptions retain their identity', () => {
  const marker = new Error('sync'); const seen = [];
  new Layer('/', {}, function(req, res, next) {throw marker;}).handle_request({}, {}, error => seen.push(error));
  assert.deepEqual(seen, [marker]);
});
test('synchronous error-handler exceptions retain their identity', () => {
  const marker = new Error('sync error'); const seen = [];
  new Layer('/', {}, function(error, req, res, next) {throw marker;}).handle_error(new Error('original'), {}, {}, error => seen.push(error));
  assert.deepEqual(seen, [marker]);
});
test('request dispatch skips four-argument error handlers', () => {
  let called = false; const seen = [];
  new Layer('/', {}, function(error, req, res, next) {called = true;}).handle_request({}, {}, error => seen.push(error));
  assert.equal(called, false); assert.deepEqual(seen, [undefined]);
});
test('error dispatch skips non-error handlers and preserves the error', () => {
  let called = false; const marker = new Error('original'); const seen = [];
  new Layer('/', {}, function(req, res, next) {called = true;}).handle_error(marker, {}, {}, error => seen.push(error));
  assert.equal(called, false); assert.deepEqual(seen, [marker]);
});
test('ordinary return values do not automatically call next', () => {
  const seen = []; new Layer('/', {}, function(req, res, next) {return 42;}).handle_request({}, {}, error => seen.push(error));
  assert.deepEqual(seen, []);
});
test('callback-only handlers advance once', () => {
  const seen = []; new Layer('/', {}, function(req, res, next) {next();}).handle_request({}, {}, error => seen.push(error));
  assert.deepEqual(seen, [undefined]);
});
test('layer matching and decoded parameters remain intact', () => {
  const layer = new Layer('/users/:name', {}, function() {});
  assert.equal(layer.match('/users/hello%20world'), true); assert.equal(layer.params.name, 'hello world');
  assert.equal(layer.match('/other'), false);
});
