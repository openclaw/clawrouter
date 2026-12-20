import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareTrajectoryCheckpointPair as prepare } from '../scripts/fusion-trajectory-checkpoint-pair.mjs';
import { nativeModels, nativeRequest } from '../scripts/fusion-native-provider.mjs';
import { priceBound } from '../scripts/fusion-benchmark-accounting.mjs';

const primary = 'openai/gpt-6.1-sol', peer = 'openai/gpt-6-luna';
function fixture({ split = false, passed = true } = {}) {
  const task = 'Return a label.', tools = [{ name: 'edit_source' }, { name: 'run_tests' }];
  const files = [{ path: 'label.js', content: 'const label = "done" ' }], context = [];
  const segment = [], revision = 1, publicCheck = { passed, feedback: 'one public assertion' };
  const history = [
    { action: { type: 'tool', name: 'edit_source' }, observation: { applied: true } },
    { action: { type: 'tool', name: 'run_tests' }, observation: { passed, feedbackRef: 'workspace.publicCheck.feedback' } },
  ];
  const sections = split ? [{ task, tools, workspace: { context } }, { workspace: { files } },
    { segment, history, workspace: { revision, publicCheck } }]
    : [{ task, tools, segment, history, workspace: { context, files, revision, publicCheck } }];
  const { body } = nativeRequest(primary, { max_tokens: 8192,
    messages: [{ role: 'system', content: 'Take one step.' }, ...sections.map((s, i) => ({ role: 'user',
      content: split && i === 1 ? [{ type: 'input_text', text: JSON.stringify(s),
        prompt_cache_breakpoint: { mode: 'explicit' } }] : JSON.stringify(s) }))],
    response_format: { type: 'json_schema', json_schema: { name: 'trajectory_action', strict: true,
      schema: { type: 'object', properties: {}, required: [], additionalProperties: false } } },
  }, {}, 'responses');
  if (split) body.prompt_cache_options = { mode: 'explicit', ttl: '30m' };
  return { id: 'example', model: primary, body };
}

test('isolates two native turns and preserves every wire field except the model', () => {
  for (const split of [false, true]) for (const passed of [false, true]) {
    const record = fixture({ split, passed }), original = structuredClone(record);
    const { summary, requests } = prepare(record, peer);
    assert.deepEqual(requests.map(r => r.model), [primary, peer]);
    assert.deepEqual(requests[0].body, record.body);
    assert.deepEqual(requests[1].body, { ...record.body, model: nativeModels[peer].upstream });
    assert.deepEqual(summary.checkpoint, { revision: 1, editableFiles: 1, passed });
    assert.equal(summary.pairReservationMicros, requests.reduce((sum, r) => {
      const price = nativeModels[r.model].price;
      return sum + priceBound(r.body, { ...price, input: Math.max(price.input, price.write) });
    }, 0));
    requests[1].body.input[0].content = 'branch-only';
    assert.deepEqual(record, original);
    assert.deepEqual(requests[0].body, original.body);
    assert.equal(prepare(requests[0], peer).summary.settingsSha256, summary.settingsSha256);
  }
});

test('requires a committed edit followed by a matching public check and a self-contained action request', () => {
  for (const mutate of [s => { s.history[0].observation.applied = false; },
    s => { s.history.reverse(); }, s => { s.segment.push({}); }, s => { s.workspace.revision = 0; },
    s => { s.workspace.files = []; }, s => { s.workspace.context.push(s.workspace.files[0]); },
    s => { s.workspace.publicCheck.passed = false; }, s => { s.history[1].observation.feedback = 'different'; },
    s => { s.history[1].observation.feedbackRef = 'stale'; }]) {
    const r = fixture(), m = r.body.input[1], section = JSON.parse(m.content);
    mutate(section); m.content = JSON.stringify(section);
    assert.throws(() => prepare(r, peer), /invalid_trajectory_checkpoint/);
  }
  for (const mutate of [b => { b.input.push(b.input[1]); }, b => { b.previous_response_id = 'opaque'; },
    b => { b.input[1].role = 'assistant'; }, b => { b.tools = []; }, b => { b.model = 'different'; },
    b => { b.text.format.name = 'trajectory_verdict'; }, b => { b.max_output_tokens = 0; }]) {
    const r = fixture(); mutate(r.body);
    assert.throws(() => prepare(r, peer), /invalid_trajectory_checkpoint/);
  }
  assert.throws(() => prepare({ ...fixture(), model: [primary] }, primary), /invalid_checkpoint_models/);
  for (const other of [[peer], primary, 'unknown', 'anthropic/claude-sonnet-5.5']) {
    assert.throws(() => prepare(fixture(), other), /invalid_checkpoint_models/);
  }
});

test('CLI prints a content-free estimate, exports only on request and preserves an existing file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'checkpoint-pair-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const stage = join(dir, 'stage.json'), out = join(dir, 'pair.json'), record = fixture({ split: true });
  writeFileSync(stage, JSON.stringify({ requests: [record] }));
  const args = ['scripts/fusion-trajectory-checkpoint-pair.mjs', stage, peer];
  const { requests, summary } = prepare(record, peer);
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, args)), summary);
  assert.deepEqual(JSON.parse(execFileSync(process.execPath, [...args, '--write-requests', out])), summary);
  assert.deepEqual(JSON.parse(readFileSync(out)), requests);
  if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o077, 0);
  writeFileSync(out, 'existing'); assert.notEqual(spawnSync(process.execPath, [...args, '--write-requests', out]).status, 0);
  assert.equal(readFileSync(out, 'utf8'), 'existing');
  writeFileSync(stage, 'private-marker');
  const invalid = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.notEqual(invalid.status, 0);
  assert.equal(invalid.stdout, '');
  assert.equal(invalid.stderr.trim(), 'invalid_trajectory_checkpoint');
});
