import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  evaluateTask,
  report,
  trigger,
  verifyCoverage,
} from '../benchmarks/fusion/fixtures/livecodebench-frontier-retries/branch-replay.mjs';

test('unexercised outcomes use an inclusive positive cutoff and fail open for review', () => {
  const cutoff = { numerator: 1, denominator: 4 };
  const trace = { decisions: 2, covered: 3, checks: ['pass'] };
  assert.equal(trigger(trace, cutoff), true);
  assert.equal(trigger({ ...trace, covered: 4 }, cutoff), false);
  assert.equal(trigger({ ...trace, decisions: 0, covered: 0 }, cutoff), false);
  assert.equal(trigger({ ...trace, decisions: null, checks: null }, cutoff), true);
  assert.equal(trigger({ ...trace, covered: 4, checks: ['wrong'] }, cutoff), true);
});

test('uniform review uses the same per-problem budget when the failure signal is informative', () => {
  const lead = Array.from({ length: 10 }, (_, i) => ({ sig: i === 0 ? 'bad' : 'good', full: i !== 0 }));
  const peer = lead.map(() => ({ sig: 'good', full: true }));
  const s = evaluateTask(lead, peer, lead.map((d) => !d.full), false);
  assert.equal(s.coverage.full, 1);
  assert.ok(s.coverage.full > s.random.full);
  assert.ok(Math.abs(s.coverage.scheduledCalls - 1.2) < 1e-9);
  assert.ok(Math.abs(s.random.scheduledCalls - 1.2) < 1e-9);
});

test('frozen branch measurements reproduce both frontier panels and equal-call controls', () => {
  const result = JSON.parse(
    readFileSync(
      new URL(
        '../benchmarks/fusion/fixtures/livecodebench-frontier-retries/branch-results.json',
        import.meta.url,
      ),
    ),
  );
  assert.deepEqual(report(), result);
});

test('complementary anchor gates partition review outcomes and call costs', () => {
  const signatures = ['a', 'b', null];
  const lead = Array.from({ length: 10 }, (_, i) => ({ sig: signatures[i % signatures.length], full: i % 2 === 0 }));
  const other = lead.slice().reverse();
  for (const peer of [lead, other]) {
    for (let count = 0; count <= lead.length; count++) {
      const gate = lead.map((_, i) => i < count);
      const { coverage, random, direct, always } = evaluateTask(lead, peer, gate, peer === lead);
      const complement = evaluateTask(lead, peer, gate.map((v) => !v), peer === lead).coverage;
      const rate = count / lead.length;
      for (const field of Object.keys(direct)) {
        assert.ok(Math.abs(coverage[field] + complement[field] - direct[field] - always[field]) < 1e-9, field);
        assert.ok(Math.abs(random[field] - ((1 - rate) * direct[field] + rate * always[field])) < 1e-9, field);
      }
    }
  }
});

test('absent traces retain the anchor for review and available traces must match the public checks', () => {
  const noTrace = { codeSha256: '0'.repeat(64), decisions: null, covered: null, checks: null };
  const draws = Array(10).fill(noTrace);
  const reference = [{ id: 'task', models: { r1: Array(10).fill({ checks: ['pass'] }) } }];
  verifyCoverage([{ id: 'task', draws }], reference);
  const mismatch = { ...noTrace, decisions: 1, covered: 1, checks: ['wrong'] };
  assert.throws(
    () => verifyCoverage([{ id: 'task', draws: [mismatch, ...draws.slice(1)] }], reference),
    /changed the public grade/,
  );
});
