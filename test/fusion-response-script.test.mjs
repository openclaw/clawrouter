import assert from 'node:assert/strict';
import test from 'node:test';
import { createGatewayTransport } from '../scripts/fusion-gateway-transport.mjs';
import { responseScriptCounts, selectResponseScript } from '../scripts/fusion-response-script.mjs';

const english = 'would you like more tea?';
const unused = () => assert.fail('unexpected peer call');

test('keeps short, mixed, empty and unsupported answers without dispatching', async () => {
  for (const first of ['', 'do you drink tea?', 'a {{first_name}} b do you drink tea?', english + ' 茶']) {
    assert.deepEqual(await selectResponseScript('Jpan', first, unused), { text: first, outcome: 'first', peerRequested: false });
  }
  for (const script of ['Latn', 'unknown']) {
    assert.deepEqual(await selectResponseScript(script, english, unused), { text: english, outcome: 'unsupported', peerRequested: false });
  }
});

test('counts normalized letters, Latin word runs and supported writing systems', () => {
  assert.deepEqual(responseScriptCounts('Hans', 'cafe\u0301 {{name}} 中1文'), { targetLetters: 2, latinWords: 1, letters: 6 });
  for (const [script, value] of Object.entries({ Arab: 'شاي', Armn: 'այո', Cyrl: 'чай', Deva: 'नमक', Hant: '茶葉',
    Hang: '차를', Jpan: '御茶カナかな', Thai: 'ไทย' })) {
    assert.ok(responseScriptCounts(script, value).targetLetters >= 2);
  }
});

test('accepts a strict majority and at least two target letters on one attempt', async () => {
  for (const [peer, accepted] of [['中文 a', true], ['中文 ab', false], ['中', false], ['中文 and more words', false],
    ['', false], [null, false], ['{{brand}} 中文', true]]) {
    let calls = 0;
    const result = await selectResponseScript('Jpan', english, async () => { calls++; return peer; });
    assert.equal(calls, 1);
    assert.deepEqual(result, { text: accepted ? peer : english, peerRequested: true, outcome: accepted ? 'peer' : 'unresolved' });
  }
  await assert.rejects(selectResponseScript('Deva', english, async () => { throw new Error('peer unavailable'); }), /peer unavailable/);
});

test('uses normal gateway request and receipt handling with at most one peer', async () => {
  const messages = [{ role: 'user', content: 'Please describe tea in Japanese.' }];
  for (const first of [english, '緑茶です。']) {
    const calls = [];
    const receipts = [];
    const gateway = createGatewayTransport({ baseUrl: 'https://gateway.example/v1', apiKey: 'test-key',
      fetcher: async (_, options) => {
        const { model, messages: sent } = JSON.parse(options.body);
        assert.deepEqual(sent, messages);
        calls.push(model);
        return Response.json({ model, choices: [{ message: { role: 'assistant', content: calls.length === 1 ? first : '日本のお茶です。' },
          finish_reason: 'stop' }], usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 } });
      } });
    async function invoke(model) {
      const reply = await gateway.send(gateway.prepare({ model, messages, max_completion_tokens: 30 }));
      receipts.push(reply);
      return reply.content;
    }
    const selection = await selectResponseScript('Jpan', await invoke('example/primary'), () => invoke('example/peer'));
    assert.equal(selection.text, first === english ? '日本のお茶です。' : first);
    assert.deepEqual(calls, first === english ? ['example/primary', 'example/peer'] : ['example/primary']);
    assert.equal(receipts.reduce((n, r) => n + r.usage.total_tokens, 0), calls.length * 28);
  }
});

test('lets the caller require an explicit format before replacing an answer', async () => {
  const first = 'name of show\tname of curator\nexample art show\tanother curator';
  const acceptPeer = text => text.includes('\t');
  const denied = await selectResponseScript('Hang', first, () => '표를 제공할 수 없습니다.', { acceptPeer });
  assert.deepEqual(denied, { text: first, outcome: 'unresolved', peerRequested: true });
  const table = '전시명\t기획자\n미술전\t홍길동';
  const accepted = await selectResponseScript('Hang', first, () => table, { acceptPeer });
  assert.equal(accepted.text, table);
  await selectResponseScript('Hang', first, () => 'no Korean letters', { acceptPeer: unused });
  await assert.rejects(selectResponseScript('Hang', first, () => table, { acceptPeer: async () => { throw new Error('invalid contract'); } }), /invalid contract/);
});
