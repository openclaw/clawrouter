import { chartQuestionRequest } from './fusion-chart-reader.mjs';

const scalar = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/;

export function parseChartNumber(content) {
  if (typeof content !== 'string') return null;
  const marker = /\bAnswer:\s*/.exec(content);
  const token = (marker ? content.slice(marker.index + marker[0].length) : content).trim();
  if (!scalar.test(token)) return null;
  const number = Number(token);
  return Number.isFinite(number) ? number : null;
}

export function medianChartEstimate(values) {
  const valid = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2) return valid[mid];
  const a = valid[mid - 1], b = valid[mid];
  return Math.sign(a) === Math.sign(b) ? a + (b - a) / 2 : (a + b) / 2;
}

function chartRead({ imageUrl, question, complete }) {
  if (typeof complete !== 'function') throw new TypeError('Provide a chat completion function.');
  return model => {
    const request = chartQuestionRequest({ model, imageUrl, question });
    request.messages[0].content += ' Return one finite number in the requested units. Omit explanatory text.';
    return complete(request);
  };
}

async function collectPanel(models, read, agrees) {
  if (!Array.isArray(models) || models.length !== 3 || new Set(models).size !== 3 ||
      Array.from(models).some(model => typeof model !== 'string' || !model.trim())) {
    throw new TypeError('Provide three distinct numeric readers in call order.');
  }
  if (typeof read !== 'function') throw new TypeError('Provide a reader that returns a chat completion.');
  const [first, second, third] = models;
  async function observe(model) {
    const response = await read(model);
    const choice = response?.choices?.[0];
    const usable = choice?.finish_reason === 'stop' && !choice.message?.refusal && !choice.message?.tool_calls?.length;
    return { model, value: usable ? parseChartNumber(choice.message?.content) : null, response };
  }
  const observations = await Promise.all([observe(first), observe(second)]);
  const [a, b] = observations;
  if (a.value === null || b.value === null || !agrees(a.value, b.value)) observations.push(await observe(third));
  return observations;
}

export async function readNumericEstimate({ models, read, maxPanelDeviation = 0 }) {
  if (!Number.isFinite(maxPanelDeviation) || maxPanelDeviation < 0) {
    throw new TypeError('Provide a finite nonnegative maximum panel deviation.');
  }
  const observations = await collectPanel(models, read, (a, b) => {
    if (maxPanelDeviation === 0) return a === b;
    const middle = medianChartEstimate([a, b]);
    return Math.abs(a - middle) <= maxPanelDeviation && Math.abs(b - middle) <= maxPanelDeviation;
  });
  return { value: medianChartEstimate(observations.map(o => o.value)), observations };
}

export async function readNumericChart(options) {
  return readNumericEstimate({ models: options.models, read: chartRead(options), maxPanelDeviation: options.maxPanelDeviation });
}

export async function readNumericThreshold({ models, threshold, read }) {
  if (!Number.isFinite(threshold)) throw new TypeError('Provide a finite numeric threshold.');
  const observations = await collectPanel(models, read, (a, b) => (a >= threshold) === (b >= threshold));
  const median = medianChartEstimate(observations.map(o => o.value));
  return { atOrAbove: median === null ? null : median >= threshold, observations };
}

export async function readChartThreshold(options) {
  return readNumericThreshold({ models: options.models, threshold: options.threshold, read: chartRead(options) });
}
