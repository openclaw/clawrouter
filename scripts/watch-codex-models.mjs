import { appendFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';

const reviewed = 'rust-v0.180.0';
const fields = [
  'supported_in_api', 'minimal_client_version', 'visibility', 'input_modalities',
  'shell_type', 'tool_mode', 'apply_patch_tool_type', 'supports_parallel_tool_calls',
  'experimental_supported_tools', 'supports_search_tool', 'web_search_tool_type',
  'prefer_websockets', 'use_responses_lite', 'context_window', 'max_context_window',
  'auto_compact_token_limit', 'truncation_policy', 'supported_reasoning_levels',
  'default_reasoning_level', 'default_service_tier', 'service_tiers', 'additional_speed_tiers',
];

function index(catalog) {
  const models = new Map();
  if (!Array.isArray(catalog?.models) || !catalog.models.length) throw Error('Missing Codex models');
  for (const model of catalog.models) {
    const slug = model?.slug;
    if (typeof slug !== 'string' || !/^[a-zA-Z0-9._-]{1,100}$/.test(slug) || models.has(slug)) {
      throw Error('Invalid or duplicate Codex model slug');
    }
    models.set(slug, model);
  }
  return models;
}

export function compareModels(before, after) {
  const baseline = index(before), latest = index(after);
  const changes = [];
  for (const slug of [...new Set([...baseline.keys(), ...latest.keys()])].sort()) {
    const a = baseline.get(slug), b = latest.get(slug);
    if (!a || !b) changes.push(slug + (a ? ': removed' : ': added'));
    else {
      const changed = fields.filter(key => !isDeepStrictEqual(a[key], b[key]));
      if (changed.length) changes.push(slug + ': ' + changed.join(', '));
    }
  }
  return changes;
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error('Upstream HTTP ' + response.status);
  return response.json();
}

export async function checkRelease(load = get, baseline = reviewed) {
  const { tag_name: latest } = await load('https://api.github.com/repos/openai/codex/releases/latest');
  if (typeof latest !== 'string' || !/^rust-v\d+\.\d+\.\d+$/.test(latest)) throw Error('Unexpected Codex release tag');
  const catalog = tag => load('https://raw.githubusercontent.com/openai/codex/' + tag + '/codex-rs/models-manager/models.json');
  const before = await catalog(baseline);
  const changes = compareModels(before, latest === baseline ? before : await catalog(latest));
  return { baseline, latest, changes };
}

if (import.meta.main) {
  const { baseline, latest, changes } = await checkRelease();
  const summary = [
    '## Codex bundled models: ' + baseline + ' → ' + latest,
    changes.length ? 'Review capability changes before advancing the baseline.' : 'No tracked capability changes.',
    ...changes.map(change => '- ' + change),
    'This does not test account access or a live server.', '',
  ].join('\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  if (latest !== baseline) console.log('::warning::New Codex release: ' + latest + '. Check native task results before updating the baseline.');
  if (changes.length) process.exitCode = 1;
}
