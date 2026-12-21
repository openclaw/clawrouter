import { once } from 'node:events';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const labels = ['A', 'B', 'C', 'D'];
const readers = [
  ['Qwen/Qwen1.5-110B-Chat', 3],
  ['mistralai/Mixtral-8x22B-Instruct-v0.1', 5],
  ['databricks/dbrx-instruct', 2],
];

// Preserve contributions lost when a smaller positive term is added to a larger one.
function compensatedSum(values) {
  let sum = 0;
  let correction = 0;
  for (const value of values) {
    const next = sum + value;
    correction += sum >= value ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  return sum + correction;
}

function labelProbabilities(scores) {
  if (!Array.isArray(scores) || scores.length !== labels.length) {
    throw new TypeError('each reader must supply all four label scores');
  }
  const values = new Map();
  const tokens = new Set();
  for (const entry of scores) {
    const { label, tokenId, logprob } = entry ?? {};
    if (!labels.includes(label) || values.has(label)
        || !Number.isSafeInteger(tokenId) || tokenId < 0 || tokens.has(tokenId)
        || !Number.isFinite(logprob) || logprob > 0) {
      throw new TypeError('expected one distinct token and finite log likelihood for each of A, B, C and D');
    }
    tokens.add(tokenId);
    values.set(label, logprob);
  }
  const max = Math.max(...values.values());
  const exp = labels.map(label => Math.exp(values.get(label) - max));
  const sum = compensatedSum(exp);
  return exp.map(value => value / sum);
}

/** Pool complete A–D continuation scores from the three calibrated readers. */
export function poolFusionLabelScores(readings) {
  if (!Array.isArray(readings) || readings.length !== readers.length) {
    throw new TypeError('expected all three calibrated readers');
  }
  const byModel = new Map(readings.map(reading => [reading?.model, reading]));
  const prompt = readings[0]?.prompt;
  if (typeof prompt !== 'string' || prompt.trim().length === 0) {
    throw new TypeError('expected a nonempty scored prompt');
  }
  const contributions = labels.map(() => []);
  for (const [model, weight] of readers) {
    const reading = byModel.get(model);
    if (!reading || reading.prompt !== prompt) {
      throw new TypeError('the three calibrated readers must score the same prompt');
    }
    const probabilities = labelProbabilities(reading.scores);
    for (let i = 0; i < labels.length; i++) contributions[i].push(weight * probabilities[i]);
  }
  const support = contributions.map(compensatedSum);
  const choice = labels[support.indexOf(Math.max(...support))];
  return { choice, support: Object.fromEntries(labels.map((label, i) => [label, support[i] / 10])) };
}

async function main() {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber++;
      const result = poolFusionLabelScores(JSON.parse(line));
      if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain');
    }
  } catch {
    console.error(`invalid fusion score record at line ${lineNumber}`);
    process.exitCode = 1;
  } finally {
    lines.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
