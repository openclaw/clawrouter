import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const model = 'openai/whisper-large-v3-turbo';

function openRouter(adapter, example) {
  const input = structuredClone(example.input);
  if (example.operation === 'prepare') {
    return {
      invoke: () => adapter.prepareOpenRouterTranscription(model, input),
      verify(result) {
        assert.deepEqual(input, example.input, 'input');
        assert.deepEqual(result.body, example.input, 'body');
        assert.equal(result.path, '/api/v1/audio/transcriptions', 'path');
        assert.equal(result.format, input.input_audio.format, 'format');
        assert.equal(result.audioBytes, Buffer.from(input.input_audio.data, 'base64').length, 'audioBytes');
      },
    };
  }
  assert.equal(example.operation, 'observe');
  return {
    invoke: () => adapter.observeOpenRouterTranscription(input, model),
    verify(result) {
      assert.deepEqual(input, example.input, 'input');
      assert.equal(result.text, input.text.trim(), 'text');
      assert.equal(result.model, model, 'model');
      assert.equal(result.observedModel, input.model ?? null, 'observedModel');
      for (const [field, wire] of Object.entries({ audioSeconds: 'seconds', nativeCost: 'cost',
        inputTokens: 'input_tokens', outputTokens: 'output_tokens', totalTokens: 'total_tokens' })) {
        assert.equal(result[field], input.usage?.[wire] ?? null, field);
      }
    },
  };
}

function deepgram(adapter, example) {
  assert.equal(example.operation, 'prepare');
  const query = new URLSearchParams([['model', 'nova-3']]);
  for (const { name, value, count = 1, width = 0 } of example.input.query) {
    assert.ok(typeof name === 'string' && typeof value === 'string');
    assert.ok(Number.isInteger(count) && count >= 1 && count <= 129);
    assert.ok(Number.isInteger(width) && width >= 0 && width <= 2049);
    if (width) assert.match(value, /^[\x20-\x7e]$/);
    for (let n = 0; n < count; n++) query.append(name, width ? value.repeat(width) : value);
  }
  const bytes = Uint8Array.of(1, 2, 3), entries = [...query];
  return {
    invoke: () => adapter.prepareDeepgramPrerecorded(bytes, example.input.mime, query),
    verify(result) {
      assert.deepEqual([...query], entries, 'inputQuery');
      assert.deepEqual([...result.query], entries, 'query');
      assert.deepEqual([...result.body], [1, 2, 3], 'body');
      assert.equal(result.contentType, example.input.mime.trim().toLowerCase(), 'contentType');
    },
  };
}

// Module-load errors and malformed examples fail the run before they can cast a vote.
const [provider, source, casesPath, mode] = process.argv.slice(2);
assert.ok(mode === undefined || mode === '--explain');
assert.ok(provider === 'openrouter' || provider === 'deepgram');
const adapter = await import(pathToFileURL(resolve(source)));
const operations = provider === 'openrouter'
  ? ['prepareOpenRouterTranscription', 'observeOpenRouterTranscription'] : ['prepareDeepgramPrerecorded'];
for (const name of operations) assert.equal(typeof adapter[name], 'function');
const examples = JSON.parse(readFileSync(casesPath, 'utf8'));
assert.ok(Array.isArray(examples) && examples.length > 0);
const results = examples.map(example => {
  assert.equal(typeof example.accept, 'boolean');
  const check = provider === 'openrouter' ? openRouter(adapter, example) : deepgram(adapter, example);
  let result;
  try { result = check.invoke(); }
  catch (error) {
    // These contracts specify rejection without prescribing an exception class.
    if (!example.accept) return { passed: true };
    const frames = error instanceof Error ? String(error.stack).split('\n')
      .map(line => line.match(/\/(openrouter-transcription|deepgram-prerecorded)\.ts:(\d+):(\d+)/))
      .filter(Boolean).slice(0, 3).map(match => ({ line: Number(match[2]), column: Number(match[3]) })) : [];
    return { passed: false, reason: 'unexpected-exception',
      detail: error instanceof Error ? String(error.message).slice(0, 160) : 'non-Error throw', frames };
  }
  if (!example.accept) return { passed: false, reason: 'unexpected-acceptance' };
  try { check.verify(result); return { passed: true }; }
  catch (error) {
    if (error instanceof assert.AssertionError) {
      return { passed: false, reason: 'field-mismatch', field: error.message.slice(0, 256),
        expectedType: typeof error.expected, actualType: typeof error.actual };
    }
    if (error instanceof TypeError) return { passed: false, reason: 'invalid-result-shape' };
    throw error;
  }
});
process.stdout.write(JSON.stringify(mode === '--explain' ? results : results.map(r => r.passed)) + '\n');
