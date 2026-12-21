import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { chartPanelRequest, chartQuestionRequest, createChartReader, fitChartFieldProfile } from '../scripts/fusion-chart-reader.mjs';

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

test('concurrent scouts finish out of order without mixing notes or duplicating the shared table', async () => {
  const { promise: firstStarted, resolve: startFirst } = Promise.withResolvers();
  const { promise: releaseFirst, resolve: finishFirst } = Promise.withResolvers();
  const scoutRequests = [];
  const finalRequests = [];
  let tables = 0;
  const ask = createChartReader({
    imageUrl, model: 'reader', scoutModel: 'scout',
    extractTable: () => { tables++; return 'shared table'; },
    complete: async body => {
      const parts = body.messages[1].content;
      const question = parts.at(-1).text;
      if (body.model === 'scout') {
        scoutRequests.push(body);
        if (question === 'Where is revenue?') {
          startFirst();
          await releaseFirst;
        }
        return answer(question === 'Where is revenue?' ? 'top left' : 'bottom right');
      }
      finalRequests.push(body);
      return answer(question);
    },
  });
  const first = ask('Where is revenue?');
  await firstStarted;
  const second = await ask('Where are margins?');
  finishFirst();
  assert.deepEqual(await first, answer('Where is revenue?'));
  assert.deepEqual(second, answer('Where are margins?'));
  assert.equal(tables, 1);
  const inputs = [['Where is revenue?', 'top left'], ['Where are margins?', 'bottom right']];
  for (const [i, [question, notes]] of inputs.entries()) {
    const expectedScout = chartPanelRequest({ model: 'scout', imageUrl, question });
    assert.deepEqual(scoutRequests[i], expectedScout);
    assert.deepEqual(expectedScout.messages[1].content, [
      { type: 'image_url', image_url: { url: imageUrl } }, { type: 'text', text: question },
    ]);
    const final = finalRequests[1 - i];
    assert.equal(final.model, 'reader');
    assert.deepEqual(final.messages[1].content, [
      { type: 'text', text: 'Machine-extracted chart table:\nshared table' },
      { type: 'text', text: 'Suggested panel evidence:\n' + notes },
      { type: 'image_url', image_url: { url: imageUrl } }, { type: 'text', text: question },
    ]);
  }
});

test('incomplete scouts stop the answer call and can be retried with the same question', async () => {
  const incomplete = [
    answer('  '),
    { choices: [{ finish_reason: 'stop', message: { refusal: 'no' } }] },
    { choices: [{ finish_reason: 'length', message: { content: 'partial' } }] },
    { choices: [{ finish_reason: 'stop', message: { tool_calls: [{}] } }] },
  ];
  let answers = 0;
  const ask = createChartReader({ imageUrl, model: 'reader', scoutModel: 'scout', complete: async body => {
    if (body.model === 'scout') return incomplete.shift() ?? answer('left');
    answers++;
    return answer('done');
  } });
  await assert.rejects(ask(' '), /question/);
  assert.equal(incomplete.length, 4);
  while (incomplete.length) await assert.rejects(ask('Q'), /panel notes|did not finish/);
  assert.equal(answers, 0);
  assert.deepEqual(await ask('Q'), answer('done'));
  assert.equal(answers, 1);
  assert.throws(() => createChartReader({ imageUrl, model: 'reader', scoutModel: ' ', complete() {} }), /scout model/);
});

test('a calibrated field selects one answer model and unseen fields fall back', async () => {
  const models = ['reader-version-a', 'reader-version-b'];
  const examples = [
    { field: 'legend', scores: { [models[0]]: false, [models[1]]: true } },
    { field: 'title', scores: { [models[0]]: 1, [models[1]]: 1 } },
    { field: '__proto__', scores: { [models[0]]: 0, [models[1]]: 1 } },
  ];
  const profile = fitChartFieldProfile(models, examples);
  const calls = [];
  const ask = createChartReader({ ...profile, imageUrl, complete: async body => {
    calls.push(body);
    return answer(body.model);
  } });
  profile.modelByField.legend = 'later-edit';
  const names = ['legend', 'title', 'new field', '__proto__', 'toString'];
  for (const field of names) await ask('Read this chart.', { field });
  await ask('Read this chart.');
  assert.deepEqual(calls.map(c => c.model), [models[1], models[0], models[0], models[1], models[0], models[0]]);
  const expected = chartQuestionRequest({ model: models[0], imageUrl, question: 'Read this chart.' });
  for (const body of calls) assert.deepEqual(body.messages, expected.messages);
  assert.throws(() => fitChartFieldProfile(models, [{ field: 'x', scores: {} }]), /binary score/);
  assert.throws(() => fitChartFieldProfile([models[0], models[0]], []), /distinct/);
  assert.deepEqual(fitChartFieldProfile(models, []), { model: models[0], modelByField: {} });
});

test('field selection changes only the final model and preserves extraction sharing', async () => {
  const calls = [];
  const ask = createChartReader({ imageUrl, model: 'fallback', extractorModel: 'table', scoutModel: 'scout',
    modelByField: { legend: 'legend-reader' }, complete: async body => {
      calls.push(body.model);
      return answer('evidence');
    } });
  await ask('Which series are present?', { field: 'legend' });
  await ask('Which panel shows the peak?');
  assert.deepEqual(calls, ['table', 'scout', 'legend-reader', 'scout', 'fallback']);
  assert.throws(() => createChartReader({ imageUrl, model: 'fallback', complete() {}, modelByField: new Map() }), /plain object/);
});

test('calibrates on native partial credit only when requested', async () => {
  const models = ['exact', 'near'];
  const records = [{ field: 'estimate', scores: { exact: 1, near: 0.9 } }, { field: 'estimate', scores: { exact: 0, near: 0.8 } }];
  assert.throws(() => fitChartFieldProfile(models, records), /binary score/);
  const profile = fitChartFieldProfile(models, records, { allowPartialCredit: true });
  const ask = createChartReader({ ...profile, imageUrl, complete: async body => body.model });
  assert.equal(await ask('Read the plotted value.', { field: 'estimate' }), 'near');
  const tied = [{ field: 'tick', scores: { exact: 0.3, near: 0.1 } }, { field: 'tick', scores: { exact: false, near: 0.2 } }];
  assert.equal(fitChartFieldProfile(models, tied, { allowPartialCredit: true }).modelByField.tick, 'exact');
  for (const score of [-0.1, 1.1, NaN, Infinity, '0.2', null, undefined]) {
    assert.throws(() => fitChartFieldProfile(models, [{ field: 'x', scores: { exact: 1, near: score } }], { allowPartialCredit: true }), /between zero and one/);
  }
  assert.throws(() => fitChartFieldProfile(models, [], { allowPartialCredit: 'yes' }), /must be boolean/);
});
