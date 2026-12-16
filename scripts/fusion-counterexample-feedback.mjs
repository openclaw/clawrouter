import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const hash = text => createHash('sha256').update(text).digest('hex');
function snapshot(record) {
  assert.ok(record && typeof record.snapshot === 'string' && Buffer.byteLength(record.snapshot) <= 65536,
    'invalid_counterexample_snapshot');
  assert.match(record.sha256, /^[a-f0-9]{64}$/);
  assert.equal(hash(record.snapshot), record.sha256, 'counterexample_snapshot_hash_mismatch');
  return JSON.parse(record.snapshot);
}
function preview(present, value) {
  if (!present) return { present: false };
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { present: true, truncated: true, reason: 'preview-depth-limit',
      type: Array.isArray(value) ? 'array' : 'object' };
  }
  if (Buffer.byteLength(encoded) <= 256) return { present: true, value };
  return { present: true, preview: Buffer.from(encoded).subarray(0, 128).toString('utf8'),
    truncated: true, sha256: hash(encoded) };
}

// Diagnostics only. Admission still requires the complete behavior comparison.
export function counterexampleFeedback({ id, baseline, candidate, maxDifferences = 8, maxBytes = 8192 }) {
  assert.ok(typeof id === 'string' && id.trim() && id.length <= 128, 'invalid_counterexample_id');
  assert.ok(Number.isSafeInteger(maxDifferences) && maxDifferences >= 1 && maxDifferences <= 16,
    'invalid_counterexample_difference_limit');
  assert.ok(Number.isSafeInteger(maxBytes) && maxBytes >= 2048 && maxBytes <= 16384,
    'invalid_counterexample_byte_limit');
  const expected = snapshot(baseline), actual = snapshot(candidate);
  const result = { id, baselineSha256: baseline.sha256, candidateSha256: candidate.sha256,
    equal: baseline.sha256 === candidate.sha256, differences: [], truncated: false };
  if (result.equal) return result;
  let visited = 0;
  const add = (path, ep, ev, ap, av) => {
    const difference = { path: path.length <= 512 ? path : path.slice(0, 512),
      ...(path.length > 512 ? { pathTruncated: true, pathSha256: hash(path) } : {}),
      expected: preview(ep, ev), observed: preview(ap, av) };
    if (result.differences.length >= maxDifferences || Buffer.byteLength(JSON.stringify({ ...result,
      differences: [...result.differences, difference], truncated: true })) > maxBytes) {
      result.truncated = true; return;
    }
    result.differences.push(difference);
  };
  const walk = (ev, av, path, depth) => {
    if (result.truncated) return;
    if (++visited > 10000 || depth > 64) { result.truncated = true; return; }
    if (Object.is(ev, av)) return;
    const eo = ev !== null && typeof ev === 'object', ao = av !== null && typeof av === 'object';
    if (!eo || !ao || Array.isArray(ev) !== Array.isArray(av)) { add(path, true, ev, true, av); return; }
    for (const key of [...new Set([...Object.keys(ev), ...Object.keys(av)])].sort()) {
      const ep = Object.hasOwn(ev, key), ap = Object.hasOwn(av, key);
      const next = path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
      if (!ep || !ap) add(next, ep, ev[key], ap, av[key]);
      else walk(ev[key], av[key], next, depth + 1);
      if (result.truncated) break;
    }
  };
  walk(expected, actual, '', 0);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= maxBytes, 'counterexample_feedback_overflow');
  return result;
}
