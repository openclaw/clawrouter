import assert from 'node:assert/strict';
import test from 'node:test';
import { ballot, peers, plan } from './peer_vote.mjs';

test('order changes only the anonymous records, leaving original labels and evidence attached', () => {
  const row = { qwen: { answer: '2', support: 'The event takes place at noon.' }, llama: { answer: '1', support: 'The text says sunrise.' } };
  const item = { prompt: 'Which time fits?', choices: ['1', '2'] };
  assert.deepEqual(peers(row, false, false), [{ answer: '2' }, { answer: '1' }]);
  const reversed = peers(row, true, true);
  assert.deepEqual(reversed, [row.llama, row.qwen]);
  const request = ballot(item, 'llama', reversed, 96);
  assert.deepEqual(request.response_format.json_schema.schema.properties.answer.enum, ['1', '2', null]);
  assert.deepEqual(request.messages.map(m => m.role), ['system', 'user']);
  assert.ok(request.messages[1].content.endsWith(JSON.stringify(reversed)));
  assert.doesNotMatch(request.messages[1].content, /qwen|llama/i);
  assert.equal(ballot(item, 'llama', null, 96).messages[1].content, item.prompt);
});

test('selection audits three agreements per workload and counterbalances each stratum', () => {
  const items = [], rows = new Map();
  for (const task of ['first', 'second']) {
    for (let i = 0; i < 9; i++) {
      const id = task + i;
      items.push({ id, task });
      rows.set(id, { qwen: { answer: 'A' }, llama: { answer: i < 5 ? 'A' : i === 8 ? null : 'B' } });
    }
  }
  const ordered = plan(items, rows);
  assert.deepEqual(new Map([...ordered].sort()), new Map([...plan([...items].reverse(), rows)].sort()));
  for (const task of ['first', 'second']) {
    const selected = [...ordered].filter(([id]) => id.startsWith(task));
    assert.equal(selected.length, 7);
    assert.equal(selected.filter(([, slot]) => slot.audit).length, 3);
    assert.equal(selected.filter(([, slot]) => !slot.audit && slot.swap).length, 2);
    assert.ok(ordered.has(task + 8));
  }
});
