import { randomBytes } from 'node:crypto';

const model = 'gpt-5.4';
const maxInput = 512;
const maxOutput = 64;
export const rates = { inputMicrosPerMillion: 2500000, cachedInputMicrosPerMillion: 250000, outputMicrosPerMillion: 15000000 };

function estimate(input, cached, output) {
  return Math.ceil(((input - cached) * rates.inputMicrosPerMillion + cached * rates.cachedInputMicrosPerMillion +
    output * rates.outputMicrosPerMillion) / 1000000);
}

function admitted(env) {
  return env.GITHUB_REPOSITORY === 'openclaw/clawrouter' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_REF_PROTECTED === 'true' && ['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME) &&
    env.GITHUB_RUN_ATTEMPT === '1' && env.CODEX_LIVE_ENABLED === '1' &&
    /^sk-proj-[a-zA-Z0-9_-]{8,}$/.test(env.CODEX_LIVE_DIRECT_KEY) &&
    /^clawrouter-live-[a-zA-Z0-9_]{4,}-[a-zA-Z0-9_-]{8,}$/.test(env.CODEX_LIVE_ROUTER_KEY) &&
    /^[1-9][0-9]{0,5}$/.test(env.CODEX_LIVE_BUDGET_MICROS) &&
    Number(env.CODEX_LIVE_BUDGET_MICROS) >= 2 * estimate(maxInput, 0, maxOutput);
}

function measure(usage) {
  const input = usage?.input_tokens;
  const cached = usage?.input_tokens_details?.cached_tokens;
  const output = usage?.output_tokens;
  const total = usage?.total_tokens;
  if (![input, cached, output, total].every(Number.isSafeInteger) || input < 1 || input > maxInput ||
      output < 1 || output > maxOutput || cached < 0 || cached > input || total !== input + output) return null;
  return { input, cached, output, total, estimatedMicros: estimate(input, cached, output) };
}

function verified(data, expected) {
  const items = Array.isArray(data.output) ? data.output.filter(item => item?.type !== 'reasoning') : [];
  const [message] = items;
  return data.status === 'completed' && !data.error && !data.incomplete_details && items.length === 1 &&
    message?.type === 'message' && message.role === 'assistant' && message.status === 'completed' &&
    Array.isArray(message.content) && message.content.length === 1 &&
    message.content[0]?.type === 'output_text' && message.content[0].text === expected;
}

async function probe(url, key, body, expected, fetchImpl, now) {
  const start = now();
  const signal = AbortSignal.timeout(20000);
  const result = { status: 'unknown', latencyMs: null, usage: null };
  try {
    const response = await fetchImpl(url, {
      method: 'POST', redirect: 'error', signal, body,
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    });
    if (response.status !== 200) {
      result.status = 'http-error';
      await response.body?.cancel();
      return { result };
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > 65536) return { result };
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (data.service_tier !== 'default' || typeof data.model !== 'string' ||
        !/^gpt-5\.4(?:-\d{4}-\d{2}-\d{2})?$/.test(data.model)) return { result };
    result.usage = measure(data.usage);
    if (result.usage) result.status = verified(data, expected) ? 'passed' : 'task-failed';
    return { result, version: data.model };
  } catch {
    result.status = signal.aborted ? 'timeout' : 'unknown';
    return { result };
  } finally {
    result.latencyMs = Math.round(now() - start);
  }
}

export async function compare(env, fetchImpl, now = () => performance.now()) {
  if (!admitted(env)) return { status: 'blocked' };
  const marker = randomBytes(8).toString('hex');
  const expected = marker + ':42';
  const body = JSON.stringify({
    model, input: 'Reply only with ' + marker + ': followed immediately by the decimal sum of 17 and 25.',
    store: false, stream: false, tools: [], service_tier: 'default', reasoning: { effort: 'none' }, max_output_tokens: maxOutput,
  });
  if (Buffer.byteLength(body) > maxInput - 256) return { status: 'blocked' };
  const baseline = await probe('https://api.openai.com/v1/responses', env.CODEX_LIVE_DIRECT_KEY, body, expected, fetchImpl, now);
  const direct = baseline.result;
  if (!direct.usage) return { status: 'unknown', direct, routed: { status: 'skipped' } };
  const native = await probe('https://clawrouter.openclaw.ai/v1/native/openai/v1/responses', env.CODEX_LIVE_ROUTER_KEY, body, expected, fetchImpl, now);
  const routed = native.result;
  let status = 'unknown';
  if (routed.usage && native.version === baseline.version && direct.status === 'passed') {
    status = routed.status !== 'passed' || routed.latencyMs > direct.latencyMs * 3 + 2000 ||
      routed.usage.estimatedMicros > direct.usage.estimatedMicros * 2 ? 'degraded' : 'passed';
  }
  return { status, direct, routed };
}

if (import.meta.main) {
  const report = await compare(process.env, fetch);
  console.log(JSON.stringify(report));
  if (report.status !== 'passed') process.exitCode = 1;
}
