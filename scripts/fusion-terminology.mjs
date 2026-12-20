import { rankHistoryExamples } from './fusion-history-relevance.mjs';
import { translationExamples } from './fusion-translation-memory.mjs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

function label(value) {
  return typeof value === 'string' && value.length > 0 && value.trim() === value && !/[\r\n]/u.test(value);
}

function normalize(text) {
  return text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
}

function containsTerm(text, term) {
  const literal = normalize(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
  return new RegExp(`(?<!${word})${literal}(?!${word})`, 'u').test(text);
}

function applicableTerms(input) {
  if (typeof input?.source !== 'string' || !input.source.trim() || !Array.isArray(input.glossary)) {
    throw new Error('Provide source text and an array of glossary entries.');
  }
  const source = normalize(input.source);
  const unique = new Map();
  for (const entry of input.glossary) {
    const targets = entry?.targets === undefined ? [entry?.target] : entry.targets;
    if (!label(entry?.source) || !Array.isArray(targets) || !targets.length || !targets.every(label)
        || (entry.targets !== undefined && entry.target !== undefined)) {
      throw new Error('Each entry needs a source and target term or a nonempty array of targets.');
    }
    if (!containsTerm(source, entry.source)) continue;
    const key = normalize(entry.source);
    const previous = unique.get(key);
    const options = [...new Set(targets)];
    if (previous && (previous.targets.length !== options.length || !options.every(t => previous.targets.includes(t)))) {
      throw new Error('One source term has conflicting translations.');
    }
    if (!previous) unique.set(key, { source: entry.source, targets: options });
  }
  return [...unique.values()];
}

export function translationRequest(input) {
  const terms = applicableTerms(input);
  if (![input.product, input.from, input.to, input.model].every(label)) {
    throw new Error('Provide the product, source language, target language and model.');
  }
  const lines = terms.map(entry => `${entry.source} = ${entry.targets.join(' OR ')}`);
  const glossary = lines.length ? `${input.product} glossary: ${lines.join('\n')}\n\n` : '';
  const { textType = 'ui' } = input;
  if (textType !== 'ui' && textType !== 'document') throw new Error('textType must be ui or document.');
  const system = textType === 'document'
    ? `Translate ${input.product} documents from ${input.from} into ${input.to}. Preserve paragraph breaks, numerical values and markup. Output only the translated text.`
    : `Translate ${input.product} user-interface text from ${input.from} into ${input.to}. Preserve HTML tags and attributes exactly. Output only the translated text.`;
  const task = glossary + input.source;
  let exampleUnits;
  if (input.adviserMaxInputChars !== undefined) {
    if (!Number.isSafeInteger(input.adviserMaxInputChars) || input.adviserMaxInputChars < 0) {
      throw new RangeError('adviserMaxInputChars must be a nonnegative integer.');
    }
    if (input.adviserMaxInputChars > 200_000) {
      throw new RangeError('adviserMaxInputChars exceeds the Fusion Worker maximum of 200000.');
    }
    const singleSystemSeparatorUnits = "\n\n".length;
    exampleUnits = input.adviserMaxInputChars - system.length - task.length - singleSystemSeparatorUnits;
    if (exampleUnits < 0) throw new RangeError('Translation instructions, glossary and source exceed adviserMaxInputChars.');
  }
  const examples = translationExamples(input, exampleUnits);
  return {
    model: input.model,
    messages: [
      { role: 'system', content: system },
      ...examples.flatMap(({ source, target }) => [
        { role: 'user', content: source },
        { role: 'assistant', content: target },
      ]),
      { role: 'user', content: task },
    ],
  };
}

export function translationPanelRequest(input) {
  const body = translationRequest(input);
  const examples = body.messages.slice(1, -1).filter(message => message.role === 'user');
  const order = rankHistoryExamples(input.source, examples.map(({ content }) => ({ source: content })), [...examples.keys()]);
  return { body, headers: { 'x-clawrouter-fusion-examples': order.join(',') || 'recent' } };
}

function coveredTerms(terms, answer) {
  if (typeof answer !== 'string') throw new Error('Provide the translated text.');
  const text = normalize(answer);
  return terms.map(entry => entry.targets.some(target => containsTerm(text, target)));
}

export function checkTranslation(input, answer) {
  const terms = applicableTerms(input);
  const covered = coveredTerms(terms, answer);
  const missing = terms.filter((_, i) => !covered[i]).map(entry => entry.targets[0]);
  return { applicable: terms.length, matched: terms.length - missing.length, missing };
}

export function selectTranslation(input, first, peer) {
  const terms = applicableTerms(input);
  const before = coveredTerms(terms, first);
  const firstMatched = before.filter(Boolean).length;
  const needsPeer = firstMatched < terms.length;
  const base = { applicable: terms.length, firstMatched };
  if (peer === undefined) return { ...base, selected: needsPeer ? null : 'first', requestPeer: needsPeer };
  const after = coveredTerms(terms, peer);
  const peerMatched = after.filter(Boolean).length;
  const improves = peerMatched > firstMatched && before.every((ok, index) => !ok || after[index]);
  return { ...base, peerMatched, selected: improves ? 'peer' : 'first', requestPeer: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...files] = process.argv.slice(2);
  try {
    const valid = (['request', 'panel-request'].includes(command) && files.length === 1) || (command === 'check' && files.length === 2)
      || (command === 'select' && (files.length === 2 || files.length === 3));
    if (!valid) throw new Error('Usage: fusion-terminology.mjs request|panel-request input.json | check input.json first.txt | select input.json first.txt [peer.txt]');
    const contents = await Promise.all(files.map(file => readFile(file, 'utf8')));
    const input = JSON.parse(contents[0]);
    let result;
    if (command === 'request') result = translationRequest(input);
    if (command === 'panel-request') result = translationPanelRequest(input);
    if (command === 'check') result = checkTranslation(input, contents[1]);
    if (command === 'select') result = selectTranslation(input, contents[1], contents[2]);
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
