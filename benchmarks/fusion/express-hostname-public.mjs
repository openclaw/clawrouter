import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import {createRequire} from 'node:module';
const root = process.env.FUSION_SOURCE_ROOT;
assert(root);
const require = createRequire(import.meta.url);
const request = require(path.join(root, 'lib/request.js'));
function inspect({host, forwarded, trust = true}) {
  const req = Object.create(request);
  req.headers = {};
  if (host !== undefined) req.headers.host = host;
  if (forwarded !== undefined) req.headers['x-forwarded-host'] = forwarded;
  Object.defineProperty(req, 'connection', {value: {remoteAddress: '127.0.0.1'}});
  const calls = [];
  req.app = {get(name) {
    assert.equal(name, 'trust proxy fn');
    return (address, index) => {calls.push([address, index]); return typeof trust === 'function' ? trust(address, index) : trust;};
  }};
  return {value: req.hostname, req, calls};
}
test('first forwarded hostname is selected from a comma-separated list', () => {
  assert.equal(inspect({host: 'origin.example', forwarded: 'first.example, second.example'}).value, 'first.example');
});
test('first forwarded hostname retains ordinary port stripping', () => {
  assert.equal(inspect({forwarded: 'first.example:3000, second.example:4000'}).value, 'first.example');
});
test('a later forwarded port cannot contaminate the first hostname', () => {
  assert.equal(inspect({forwarded: 'first.example, second.example:4000'}).value, 'first.example');
});
test('whitespace before the first comma is trimmed', () => {
  assert.equal(inspect({forwarded: 'first.example \t, second.example'}).value, 'first.example');
});
test('only the first of three forwarded hosts is selected', () => {
  assert.equal(inspect({forwarded: 'first.example, second.example, third.example'}).value, 'first.example');
});
test('first forwarded IPv6 literal without a port is preserved', () => {
  assert.equal(inspect({forwarded: '[2001:db8::1], other.example'}).value, '[2001:db8::1]');
});
test('first forwarded IPv6 literal with a port is preserved', () => {
  assert.equal(inspect({forwarded: '[2001:db8::1]:3000, other.example'}).value, '[2001:db8::1]');
});
test('untrusted forwarded hosts do not replace the Host header', () => {
  assert.equal(inspect({host: 'origin.example:8080', forwarded: 'first.example, second.example', trust: false}).value, 'origin.example');
});
test('missing forwarded host keeps the ordinary Host behavior', () => {
  assert.equal(inspect({host: 'origin.example:8080'}).value, 'origin.example');
});
test('missing headers still yield undefined', () => {
  assert.equal(inspect({}).value, undefined);
});
test('a trusted forwarded list works without an ordinary Host header', () => {
  assert.equal(inspect({forwarded: 'first.example, second.example'}).value, 'first.example');
});
test('an untrusted list without Host still yields undefined', () => {
  assert.equal(inspect({forwarded: 'first.example, second.example', trust: false}).value, undefined);
});
test('a single forwarded hostname remains compatible', () => {
  assert.equal(inspect({forwarded: 'single.example:9000'}).value, 'single.example');
});
test('ordinary IPv6 Host behavior remains compatible', () => {
  assert.equal(inspect({host: '[2001:db8::2]:8080'}).value, '[2001:db8::2]');
});
test('trust proxy still receives the socket peer at index zero', () => {
  const result = inspect({forwarded: 'first.example, second.example', trust: (address, index) => address === '127.0.0.1' && index === 0});
  assert.equal(result.value, 'first.example'); assert.deepEqual(result.calls, [['127.0.0.1', 0]]);
});
test('reading the hostname does not mutate forwarded headers', () => {
  const raw = 'first.example, second.example'; const result = inspect({forwarded: raw});
  assert.equal(result.req.hostname, 'first.example'); assert.equal(result.req.headers['x-forwarded-host'], raw);
});
