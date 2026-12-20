import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { boundedAdviserHistory } from '../../../../shared/fusion-context.ts';
import { translationRequest } from '../../../../scripts/fusion-terminology.mjs';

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
  const modes = { example_budget_only: {}, fixed_20000: { historyCharacterBudget: 20_000 },
    adviser_budget: { adviserMaxInputChars } };
  const row = {};
  for (const [mode, options] of Object.entries(modes)) {
    const { messages } = translationRequest({ ...input, ...options });
    const bounded = boundedAdviserHistory(messages, adviserMaxInputChars);
    row[mode] = { client: completePairs(messages), adviser: completePairs(bounded),
      source: isDeepStrictEqual(messages.at(-1), bounded.at(-1)),
      instruction: isDeepStrictEqual(messages[0], bounded[0]), conversation: isDeepStrictEqual(messages, bounded) };
  }
  return row;
});
process.stdout.write(JSON.stringify(result));
