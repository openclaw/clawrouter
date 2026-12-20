import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { boundedAdviserHistory, pairedAdviserHistory } from '../../../../shared/fusion-context.ts';
import { translationPanelRequest, translationRequest } from '../../../../scripts/fusion-terminology.mjs';

const { examples, documents, adviserMaxInputChars } = JSON.parse(readFileSync(0, 'utf8'));
const ids = new Map(examples.map((e, i) => [JSON.stringify([e.source, e.target]), i]));
function completePairs(messages) {
  const selected = [];
  for (let i = 0; i + 1 < messages.length; i++) {
    if (messages[i].role !== 'user' || messages[i + 1].role !== 'assistant') continue;
    const key = JSON.stringify([messages[i].content, messages[i + 1].content]);
    if (ids.has(key)) selected.push(ids.get(key));
  }
  return selected;
}
const result = documents.map(source => {
  const input = { model: 'clawrouter/fusion', product: 'example', from: 'Chinese', to: 'English',
    glossary: [], examples, source, exampleMode: 'relevant-history' };
  const original = translationRequest(input).messages;
  const ranked = translationPanelRequest(input);
  const modes = { example_budget_only: original, fixed_20000: translationRequest({ ...input, historyCharacterBudget: 20_000 }).messages,
    adviser_budget: translationRequest({ ...input, adviserMaxInputChars }).messages, paired_adviser: original, ranked_adviser: ranked.body.messages };
  const row = {};
  for (const [mode, messages] of Object.entries(modes)) {
    const priority = { paired_adviser: 'recent', ranked_adviser: ranked.headers['x-clawrouter-fusion-examples'] }[mode];
    const projection = priority ? pairedAdviserHistory(messages, adviserMaxInputChars, priority) : { messages };
    if (projection.error) throw new Error(projection.error);
    const bounded = projection.skip ? [] : boundedAdviserHistory(projection.messages, adviserMaxInputChars);
    row[mode] = { original: isDeepStrictEqual(messages, original),
      adviserUnits: bounded.reduce((total, message) => total + message.content.length, 0), client: completePairs(messages), adviser: completePairs(bounded),
      source: isDeepStrictEqual(messages.at(-1), bounded.at(-1)),
      instruction: isDeepStrictEqual(messages[0], bounded[0]), conversation: isDeepStrictEqual(messages, bounded) };
  }
  return row;
});
process.stdout.write(JSON.stringify(result));
