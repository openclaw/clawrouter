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

function validatePrompt(prompt) {
  if (typeof prompt !== 'string' || prompt.trim().length === 0) {
    throw new TypeError('expected a nonempty scored prompt');
  }
}

function weightedScores(reading, [model, weight], prompt) {
  if (reading?.model !== model || reading.prompt !== prompt) {
    throw new TypeError('the calibrated readers must score the same prompt');
  }
  return labelProbabilities(reading.scores).map(p => weight * p);
}

function combine(weighted) {
  return labels.map((_, i) => compensatedSum(weighted.map(row => row[i])));
}

function choiceIndex(scores) {
  return scores.indexOf(Math.max(...scores));
}

/** Pool complete A–D continuation scores from the three calibrated readers. */
export function poolFusionLabelScores(readings) {
  if (!Array.isArray(readings) || readings.length !== readers.length) {
    throw new TypeError('expected all three calibrated readers');
  }
  const byModel = new Map(readings.map(reading => [reading?.model, reading]));
  const prompt = readings[0]?.prompt;
  validatePrompt(prompt);
  const support = combine(readers.map(reader => weightedScores(byModel.get(reader[0]), reader, prompt)));
  const choice = labels[choiceIndex(support)];
  return { choice, support: Object.fromEntries(labels.map((label, i) => [label, support[i] / 10])) };
}

/** Read DBRX only when its two units of support could still change the label. */
export async function selectFusionLabel({ prompt, read }) {
  validatePrompt(prompt);
  if (typeof read !== 'function') throw new TypeError('expected a label score reader');

  async function load(reader) {
    const reading = await read({ model: reader[0], prompt });
    return weightedScores(reading, reader, prompt);
  }

  const weighted = await Promise.all(readers.slice(0, 2).map(load));
  const partial = combine(weighted);
  const leader = choiceIndex(partial);
  const runnerUp = Math.max(...partial.filter((_, i) => i !== leader));
  // Totals are at most ten. Leave a wide rounding guard around the exact weight bound.
  const slack = 32 * Number.EPSILON * 10;
  if (partial[leader] - runnerUp > readers[2][1] + slack) {
    return { choice: labels[leader], modelsUsed: readers.slice(0, 2).map(([model]) => model) };
  }

  weighted.push(await load(readers[2]));
  return { choice: labels[choiceIndex(combine(weighted))], modelsUsed: readers.map(([model]) => model) };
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
