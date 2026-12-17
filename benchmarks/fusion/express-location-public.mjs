import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import http from 'node:http';
import {once} from 'node:events';
import {createRequire} from 'node:module';
const root = process.env.FUSION_SOURCE_ROOT;
assert(root);
const require = createRequire(import.meta.url);
const response = require(path.join(root, 'lib/response.js'));
const express = require(root);
function location(value, referrer) {
  const headers = {};
  const receiver = {req: {get() {return referrer;}}, set(name, content) {headers[name] = String(content); return this;}};
  assert.equal(response.location.call(receiver, value), receiver);
  return headers.Location;
}
async function redirect(value, status) {
  const app = express();
  app.get('/', (req, res) => status === undefined ? res.redirect(value) : res.redirect(status, value));
  app.use((error, req, res, next) => res.status(500).end('handler failed'));
  const server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return await new Promise((resolve, reject) => {
      const req = http.get({host: '127.0.0.1', port: server.address().port, path: '/', agent: false}, res => {
        res.resume(); res.on('end', () => resolve({status: res.statusCode, location: res.headers.location})); res.on('error', reject);
      });
      req.setTimeout(2000, () => req.destroy(new Error('request timeout'))); req.on('error', reject);
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}
test('location accepts a URL instance', () => {
  const url = new URL('https://example.test/path?x=1#fragment');
  assert.equal(location(url), url.href);
});
test('location retains URL instance encoding for spaces and unicode', () => {
  const url = new URL('https://example.test/snow/☃?q=two words');
  assert.equal(location(url), url.href);
});
test('location accepts a stringifiable object as before', () => {
  assert.equal(location({toString() {return '/custom path';}}), '/custom%20path');
});
test('ordinary relative string encoding is unchanged', () => {
  assert.equal(location('/a path?q=two words#part'), '/a%20path?q=two%20words#part');
});
test('ordinary absolute string handling is unchanged', () => {
  assert.equal(location('https://example.test/path'), 'https://example.test/path');
});
test('back alias still uses the referrer', () => {
  assert.equal(location('back', '/previous path'), '/previous%20path');
});
test('back alias without a referrer still uses root', () => {
  assert.equal(location('back'), '/');
});
test('redirect accepts a URL instance with default status', async () => {
  const url = new URL('https://example.test/redirect?q=two words');
  assert.deepEqual(await redirect(url), {status: 302, location: url.href});
});
test('redirect accepts a URL instance with explicit status', async () => {
  const url = new URL('https://example.test/moved');
  assert.deepEqual(await redirect(url, 301), {status: 301, location: url.href});
});
test('redirect preserves relative string behavior', async () => {
  assert.deepEqual(await redirect('/next path'), {status: 302, location: '/next%20path'});
});
test('location stringifies a non-HTTP URL instance', () => {
  const url = new URL('mailto:reader@example.test');
  assert.equal(location(url), url.href);
});
