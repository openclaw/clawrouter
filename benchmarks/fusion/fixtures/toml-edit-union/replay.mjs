import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyAnchoredEdits } from '../../../../scripts/fusion-anchored-edits.mjs';
import { mergeVerifiedEdits } from '../../../../scripts/fusion-verified-edit-union.mjs';
import { hash } from '../../../../scripts/fusion-workloads.mjs';

const fixture = JSON.parse(readFileSync(new URL('./pairs.json', import.meta.url), 'utf8'));
const [base, ...options] = process.argv.slice(2);
const emit = options.length !== 0;
if (!base || (emit && (options.length !== 3 || options[0] !== '--emit'
    || !/^[1-4]$/.test(options[1]) || !['cheap', 'strong', 'union'].includes(options[2])))) {
  throw new Error('usage: node replay.mjs <original-marshaler.go> [--emit <1..4> <cheap|strong|union>]');
}

const path = 'marshaler.go';
const originals = [{ path, content: readFileSync(base, 'utf8') }];
assert.equal(hash(originals[0].content), fixture.baseSha256, 'unexpected upstream source');
const task = { editPaths: [path] };
const expectedDigests = { [path]: fixture.baseSha256 };

for (const [index, pair] of fixture.pairs.entries()) {
  const trial = index + 1;
  if (emit && trial !== Number(options[1])) continue;
  const sources = new Map();
  for (const candidate of pair.candidates) {
    const [file] = applyAnchoredEdits(task, originals, expectedDigests, candidate.edits);
    sources.set(candidate.id, file.content);
  }
  const checked = new Set();
  const union = await mergeVerifiedEdits({
    task, originals, expectedDigests, candidates: pair.candidates,
    verify: ([file]) => {
      const digest = hash(file.content);
      assert.ok(Object.hasOwn(pair.public, digest), 'unrecorded public check');
      checked.add(digest);
      return pair.public[digest];
    },
  });
  assert.equal(union.checks, Object.keys(pair.public).length);
  assert.equal(checked.size, union.checks);
  assert.deepEqual(union.contributors, ['cheap', 'strong']);
  sources.set('union', union.files[0].content);

  // Full-suite records are consulted only after the operator returns its source.
  const outcomes = {};
  for (const [name, content] of sources) {
    assert.equal(hash(content), pair.full[name].sha256, 'full-suite source mismatch');
    outcomes[name] = pair.full[name].passed;
  }
  if (emit) process.stdout.write(sources.get(options[2]));
  else console.log(JSON.stringify({ trial, publicChecks: union.checks, recordedFullSuite: outcomes }));
}
