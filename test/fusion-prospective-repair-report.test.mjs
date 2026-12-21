import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const folder = new URL('../benchmarks/fusion/fixtures/prospective-writer-critic/', import.meta.url);
const read = name => readFileSync(new URL(name, folder));
const load = name => JSON.parse(read(name));
const solved = checks => checks.upstream.complete && Object.values(checks).every(g => g.passed === g.total);

test('nine prospective four-call paths retain their frozen sources, draft pairing, outcomes and token accounts', () => {
  const result = load('results.json');
  const score = load('scores.json');
  const qualified = load('qualification.json');
  assert.deepEqual(score.parents, qualified);
  assert.deepEqual(Object.keys(result.cases).sort(), ['indent-string', 'parse-ms', 'round-to']);
  for (const name of ['PROTOCOL.md', 'sources.json', 'corpus.py', 'run.py']) {
    assert.equal(createHash('sha256').update(read(name)).digest('hex'), result.registration_sha256[name]);
  }
  const qwen = 'qwen3-coder-next:q4_K_M', llama = 'llama3.3:70b-instruct-q4_K_M';
  const roles = {mixed: [llama, qwen, qwen, qwen], qwen: Array(4).fill(qwen), llama: Array(4).fill(llama)};
  const used = new Set();
  for (const [task, policies] of Object.entries(result.cases)) {
    assert.deepEqual(Object.keys(policies).sort(), Object.keys(roles).sort());
    assert.equal(policies.mixed.ids[0], policies.llama.ids[0]);
    assert.equal(policies.mixed.draft, policies.llama.draft);
    for (const [policy, row] of Object.entries(policies)) {
      const s = score.paths[task][policy];
      const receipts = row.ids.map(id => result.usage[id]);
      assert.deepEqual(receipts.map(r => r.model), roles[policy]);
      assert.equal(s.logical_reads, receipts.length);
      assert.equal(s.input_tokens, receipts.reduce((n, r) => n + r.prompt_tokens, 0));
      assert.equal(s.output_tokens, receipts.reduce((n, r) => n + r.output_tokens, 0));
      assert.equal(s.raw_solved, solved(s.raw));
      assert.equal(s.guarded_solved, solved(s.guarded));
      assert.deepEqual(s.guarded, s.guard_accepts ? s.raw : s.before_final);
      assert.equal(s.selected_before_final, row.selected);
      for (const id of row.ids) used.add(id);
      for (const group of ['upstream', 'transfer', 'feedback', 'public']) {
        assert.equal(s.raw[group].total, qualified[task][group].total);
      }
    }
  }
  assert.deepEqual(used, new Set(Object.keys(result.usage)));
  assert.equal(used.size, result.distinct_calls);
  assert.ok(used.size <= 33);
});
