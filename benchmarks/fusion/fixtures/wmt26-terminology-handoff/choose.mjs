import { text } from 'node:stream/consumers';
import { checkTranslation, selectTranslation } from '../../../../scripts/fusion-terminology.mjs';

function entries(dictionary) {
  // Random glossaries include multiple spellings of a source with different approved targets.
  const merged = new Map();
  for (const [source, targets] of Object.entries(dictionary)) {
    const key = source.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
    if (!merged.has(key)) merged.set(key, { source, targets: [] });
    const entry = merged.get(key);
    entry.targets = [...new Set([...entry.targets, ...targets])];
  }
  return [...merged.values()];
}

const { proper, random, docs } = JSON.parse(await text(process.stdin));
const glossary = entries(proper);
const distractors = entries(random);
const plans = docs.map(({ source, gpt, opus }) => {
  const input = { source, glossary };
  const first = gpt.proper;
  const peer = opus.proper;
  const fixed = {};
  for (const [name, outputs] of Object.entries({ gpt, opus })) {
    for (const [mode, answer] of Object.entries(outputs)) {
      const { matched, applicable } = checkTranslation(input, answer);
      fixed[`${name}_${mode}`] = { matched, applicable };
    }
  }
  const paragraphs = source.split('\n');
  const primaryParts = first.split('\n');
  const peerParts = peer.split('\n');
  if (primaryParts.length !== paragraphs.length || peerParts.length !== paragraphs.length) {
    throw new Error('Paragraph boundaries differ from the released input.');
  }
  return {
    fixed,
    forward: selectTranslation(input, first, peer),
    reverse: selectTranslation(input, peer, first),
    distractor: selectTranslation({ source, glossary: distractors }, first, peer),
    paragraphs: paragraphs.map((s, i) => selectTranslation({ source: s, glossary }, primaryParts[i], peerParts[i])),
  };
});
process.stdout.write(JSON.stringify(plans));
