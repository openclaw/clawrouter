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

export async function readNumericChart({ models, imageUrl, question, complete }) {
  if (!Array.isArray(models) || models.length !== 3 || new Set(models).size !== 3) {
    throw new TypeError('Provide three distinct numeric chart readers in call order.');
  }
  if (typeof complete !== 'function') throw new TypeError('Provide a chat completion function.');
  const requests = models.map(model => chartQuestionRequest({ model, imageUrl, question }));
  for (const request of requests) {
    request.messages[0].content += ' Return one finite number in the requested units. Omit explanatory text.';
  }
  async function read(request) {
    const response = await complete(request);
    const choice = response?.choices?.[0];
    const usable = choice?.finish_reason === 'stop' && !choice.message?.refusal && !choice.message?.tool_calls?.length;
    return { model: request.model, value: usable ? parseChartNumber(choice.message?.content) : null, response };
  }
  const observations = await Promise.all(requests.slice(0, 2).map(read));
  const [first, second] = observations;
  if (first.value === null || first.value !== second.value) observations.push(await read(requests[2]));
  const value = medianChartEstimate(observations.map(x => x.value));
  return { value, observations };
}
