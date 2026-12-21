import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { chartQuestionRequest, createChartReader } from '../scripts/fusion-chart-reader.mjs';

const imageUrl = 'data:image/png;base64,iVBORw0KGgo=';
const answer = content => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] });

test('one extraction feeds two concurrent wire requests with their original image and question', async t => {
  const received = [];
  const server = createServer(async (request, response) => {
    assert.equal(request.url, '/v1/chat/completions');
    assert.equal(request.method, 'POST');
    const body = JSON.parse(await text(request));
    received.push(body);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify(answer(body.model === 'chart-extractor' ? 'Month | Count\nMay | 17' : '17')));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/v1`;
  const complete = async body => {
    const result = await fetch(base + '/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return result.json();
  };
  const ask = createChartReader({ model: 'chart-answerer', extractorModel: 'chart-extractor', imageUrl, complete });
  const questions = ['How many in May?', 'Which month has 17?'];
  const results = await Promise.all(questions.map(ask));
  assert.deepEqual(results, [answer('17'), answer('17')]);
  assert.deepEqual(received.map(r => r.model), ['chart-extractor', 'chart-answerer', 'chart-answerer']);
  assert.deepEqual(received[0].messages[1].content, [{ type: 'image_url', image_url: { url: imageUrl } }]);
  assert.deepEqual(received.slice(1).map(r => r.messages[1].content.at(-1).text).sort(), questions.sort());
  for (const r of received.slice(1)) {
    assert.equal(r.messages[1].content[1].image_url.url, imageUrl);
    assert.match(r.messages[1].content[0].text, /May \| 17/);
  }
});

test('incomplete or refused extraction can be retried and final failures retain successful evidence', async () => {
  let extracts = 0;
  let answers = 0;
  const ask = createChartReader({ model: 'final', extractorModel: 'vision', imageUrl, complete: async body => {
    if (body.model === 'vision') {
      extracts++;
      if (extracts === 1) return { choices: [{ finish_reason: 'length', message: { content: 'part' } }] };
      if (extracts === 2) return { choices: [{ finish_reason: 'stop', message: { refusal: 'unavailable' } }] };
      return answer('complete');
    }
    if (++answers === 1) throw new Error('final request failed');
    return answer('done');
  } });
  await assert.rejects(ask('  '), /question/);
  await assert.rejects(ask('Q1'), /did not finish/);
  await assert.rejects(ask('Q1'), /did not finish/);
  await assert.rejects(ask('Q1'), /final request failed/);
  assert.deepEqual(await ask('Q1'), answer('done'));
  assert.deepEqual([extracts, answers], [3, 2]);
});

test('supports image alone, an archived table and an external extractor scoped to one image', async () => {
  const common = { model: 'reader', imageUrl, complete: async body => body };
  const ask = createChartReader(common);
  assert.deepEqual(await ask('Q'), chartQuestionRequest({ ...common, question: 'Q' }));
  const supplied = await createChartReader({ ...common, table: 'A | B' })('Q');
  assert.match(supplied.messages[1].content[0].text, /A \| B/);
  const images = [];
  const extractTable = url => { images.push(url); return 'A | B'; };
  for (const url of ['https://example.org/a.png', 'https://example.org/b.png']) {
    const read = createChartReader({ ...common, imageUrl: url, extractTable });
    await Promise.all([read('Q1'), read('Q2')]);
  }
  assert.deepEqual(images, ['https://example.org/a.png', 'https://example.org/b.png']);
  assert.throws(() => createChartReader({ ...common, table: 't', extractorModel: 'extract' }), /one table source/);
});
