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
  return new RegExp(`(?<!${word})${literal}(?!${word})`, 'u').test(normalize(text));
}

function applicableTerms(input) {
  if (typeof input?.source !== 'string' || !input.source.trim() || !Array.isArray(input.glossary)) {
    throw new Error('Provide source text and an array of glossary entries.');
  }
  const unique = new Map();
  for (const entry of input.glossary) {
    if (!label(entry?.source) || !label(entry?.target)) throw new Error('Each entry needs a source and target term.');
    const key = normalize(entry.source);
    const previous = unique.get(key);
    if (previous && previous.target !== entry.target) throw new Error('One source term has conflicting translations.');
    if (!previous && containsTerm(input.source, entry.source)) unique.set(key, entry);
  }
  return [...unique.values()];
}

export function translationRequest(input) {
  const terms = applicableTerms(input);
  if (![input.product, input.from, input.to, input.model].every(label)) {
    throw new Error('Provide the product, source language, target language and model.');
  }
  const lines = terms.map(entry => `${entry.source} = ${entry.target}`);
  const glossary = lines.length ? `${input.product} glossary: ${lines.join('\n')}\n\n` : '';
  return {
    model: input.model,
    messages: [
      { role: 'system', content: `Translate ${input.product} user-interface text from ${input.from} into ${input.to}. Preserve HTML tags and attributes exactly. Output only the translated text.` },
      { role: 'user', content: glossary + input.source },
    ],
  };
}

export function checkTranslation(input, answer) {
  if (typeof answer !== 'string') throw new Error('Provide the translated text.');
  const terms = applicableTerms(input);
  const missing = terms.filter(entry => !containsTerm(answer, entry.target)).map(entry => entry.target);
  return { applicable: terms.length, matched: terms.length - missing.length, missing };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, file, answerFile, ...rest] = process.argv.slice(2);
  try {
    if (!file || rest.length || !(command === 'request' && !answerFile || command === 'check' && answerFile)) {
      throw new Error('Usage: fusion-terminology.mjs request input.json | check input.json translation.txt');
    }
    const input = JSON.parse(await readFile(file, 'utf8'));
    const result = command === 'request' ? translationRequest(input) : checkTranslation(input, await readFile(answerFile, 'utf8'));
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
