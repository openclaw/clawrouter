import { readFileSync } from 'node:fs';
import { createExampleRetriever } from '../../../../scripts/fusion-translation-memory.mjs';

const { examples, documents } = JSON.parse(readFileSync(0, 'utf8'));
const retrieve = createExampleRetriever(examples);
const ids = new Map(examples.map(({ source, target }, i) => [JSON.stringify([source, target]), i]));
const selected = documents.map(paragraphs => paragraphs.map(source =>
  retrieve(source).map(example => ids.get(JSON.stringify([example.source, example.target])))));
process.stdout.write(JSON.stringify(selected));
