// Built-ins only: the fresh-runner recovery job must not install the candidate.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assertAdminReceipt, fullSha, validCutoverFields, versionId } from './deploy-train-policy.mjs';
import { assertSecretLineage, uploadMessage } from './deploy-train-secrets.mjs';

// Separately launched, ingress-enabled version. Never use its ingress-closed blue.
export const NATIVE_ANCHOR = Object.freeze({
  version: 'c5fd84d0-0767-4df5-83d3-78c0588c8689',
  sha: '434a526a37fff4d91e04cc1caa5cd6aa2eff2d82',
  runtimeSha: '6475f07303ec02b2a981825e95224b0e89e38d2d7ab0079279d839beb31e3671',
});
export const NATIVE_CLASSES = Object.freeze({
  ACCESS_CONTROL: 'PolicyBindingIndexObject', BUDGET_LEDGER: 'BudgetLedgerObject',
  CONTENT_CLEANUP: 'ContentArchiveCleanupObject', GRANT_CREDENTIALS: 'GrantCredentialObject',
  USAGE_LEDGER: 'UsageLedgerObject', LARGE_HTTP_POOL: 'LargeHttpPool', LARGE_HTTP_SLOTS: 'LargeHttpSlot',
});
export function assertNativeReceipt(receipt) {
  if (receipt?.schema !== 1 || !/^[a-f0-9]{64}$/.test(receipt.runtimeSha ?? '') ||
      Object.keys(receipt).sort().join() !== 'runtimeSha,schema') throw new Error('Missing or invalid native compatibility receipt');
  return receipt;
}
export function nativeBindings(version) {
  const bindings = version?.resources?.bindings;
  if (!Array.isArray(bindings) || bindings.some(b => !b || typeof b.name !== 'string' || typeof b.type !== 'string') ||
      new Set(bindings.map(b => b.name)).size !== bindings.length) throw new Error('Native version bindings unavailable or ambiguous');
  return bindings;
}
export function nativeReceipt(version) {
  versionId(version?.id); fullSha(version.annotations?.['workers/tag']);
  const bindings = nativeBindings(version), byName = new Map(bindings.map(b => [b.name, b]));
  for (const [name, className] of Object.entries(NATIVE_CLASSES)) {
    const binding = byName.get(name);
    if (binding?.type !== 'durable_object_namespace' || binding.class_name !== className || !binding.namespace_id || binding.script_name)
      throw new Error('Native canonical actor identity is missing or incompatible');
  }
  for (const [name, type] of Object.entries({ ASSETS: 'assets', LARGE_HTTP_TOKEN: 'secret_text', POLICY_KV: 'kv_namespace', CONTENT_ARCHIVE: 'r2_bucket', USAGE_QUEUE: 'queue' })) {
    if (byName.get(name)?.type !== type) throw new Error('Native assets, control secret or persistent owner missing');
  }
  if (!byName.get('POLICY_KV').namespace_id || !byName.get('CONTENT_ARCHIVE').bucket_name || !byName.get('USAGE_QUEUE').queue_name)
    throw new Error('Native persistent owner identity unavailable');
  for (const name of ['LARGE_HTTP_ENABLED', 'LARGE_HTTP_INGRESS_ENABLED']) {
    if (byName.get(name)?.type !== 'plain_text' || byName.get(name).text !== '1') throw new Error('Native lifecycle and ingress must stay enabled');
  }
  let runtimeSha;
  if (version.id === NATIVE_ANCHOR.version && version.annotations['workers/tag'] === NATIVE_ANCHOR.sha) runtimeSha = NATIVE_ANCHOR.runtimeSha;
  else {
    const match = /^clawrouter-(?:candidate|migration):\d+:([a-f0-9]{40}):preserve-secrets:([a-f0-9-]{36}):native-v1:([a-f0-9]{64})(?::native-source:([a-f0-9]{40}))?$/.exec(version.annotations?.['workers/message'] ?? '');
    if (!match || match[1] !== version.annotations['workers/tag']) throw new Error('Native artifact lineage is not attested');
    versionId(match[2]); runtimeSha = match[3];
  }
  return { schema: 1, runtimeSha };
}
export function nativeSource(version) {
  nativeReceipt(version);
  const match = /:native-source:([a-f0-9]{40})$/.exec(version.annotations?.['workers/message'] ?? '');
  return match?.[1] ?? fullSha(version.annotations['workers/tag']);
}
export function assertRuntimePair(blue, green, state) {
  const expected = assertNativeReceipt(state.native);
  if (blue.id !== state.blue || green.id !== state.green || green.annotations?.['workers/tag'] !== state.sha ||
      green.annotations?.['workers/message'] !== uploadMessage(state)) throw new Error('Native version receipt differs from train identity');
  if (!isDeepStrictEqual(nativeReceipt(blue), expected) || !isDeepStrictEqual(nativeReceipt(green), expected))
    throw new Error('Different native runtime fingerprints require a separately rehearsed cutover');
  assertNativeOwners(blue, green);
}
// Versioned admission limits can change through an ordered, automatically
// rehearsed replacement. Capacity/owners, credentials and origins stay fixed.
export function versionedSetting(name, value) {
  const ranges = {LARGE_HTTP_TENANT_LIMIT:[1,8],LARGE_HTTP_SLOT_STARTS_PER_HOUR:[1,60]};
  const range = ranges[name];
  return !!range && /^(?:0|[1-9][0-9]*)$/.test(value ?? '') && Number(value) >= range[0] && Number(value) <= range[1];
}
export const adminEmailSetting = 'CLAWROUTER_ACCESS_ADMIN_EMAILS';
export function adminAdditionDigest(before, after) {
  const prefix = `${before},`;
  const added = typeof after === 'string' && after.startsWith(prefix) ? after.slice(prefix.length) : '';
  const prior = typeof before === 'string' ? before.split(',').map(email => email.trim().toLowerCase()) : [];
  const valid = email => email.length <= 320 && /^[^\s@,*]+@[^\s@,*]+$/.test(email) && !/[\x00-\x1f\x7f]/.test(email);
  if (!prior.length || !prior.every(valid) || !valid(added) || added !== added.toLowerCase() || prior.includes(added))
    throw new Error('Expected exactly one new administrator email after the existing list');
  return createHash('sha256').update(JSON.stringify([before, after])).digest('hex');
}
export function assertNativeOwners(blue, green, {allowVersionedSettings=false, adminAddition} = {}) {
  // Include all fields, not just actor names: namespace IDs, vars, queue/bucket
  // ownership, extra bindings and secret names must survive the version upload.
  const ordered = v => nativeBindings(v).map(b => allowVersionedSettings && b.type === 'plain_text' && versionedSetting(b.name,b.text) ? {...b,text:'<qualified-versioned-setting>'} : b).toSorted((a, b) => a.name.localeCompare(b.name));
  const original = ordered(blue), candidate = ordered(green);
  if (adminAddition !== undefined) {
    const before = original.find(b => b.name === adminEmailSetting);
    const index = candidate.findIndex(b => b.name === adminEmailSetting), after = candidate[index];
    if (allowVersionedSettings || before?.type !== 'plain_text' || after?.type !== 'plain_text' ||
        adminAdditionDigest(before.text, after.text) !== adminAddition) throw new Error('Administrator transition does not match the frozen release');
    candidate[index] = { ...after, text: before.text };
  }
  if (!isDeepStrictEqual(original, candidate)) throw new Error('Native owner, configuration or secret bindings changed');
}
export function assertCutoverReceipt(state) {
  const c = state.cutover;
  assertNativeReceipt(state.native);
  if (!c || c.schema !== 1 || !/^[a-f0-9]{64}$/.test(c.blueRuntimeSha ?? '') ||
      (c.kind === 'control' ? c.blueRuntimeSha !== state.native.runtimeSha : c.kind !== undefined || c.blueRuntimeSha === state.native.runtimeSha) || state.unsafe || state.migration ||
      !['prepared', 'draining', 'warming', 'repair-draining', 'repair-warming', 'recover-draining-blue', 'recover-draining-green', 'recover-draining-recovery', 'recover-warming'].includes(c.phase) ||
      !/^[a-f0-9]{40}$/.test(c.nativeSource ?? '') ||
      !validCutoverFields(c, false)) throw new Error('Invalid native cutover receipt');
  assertAdminReceipt(c);
  assertRepairReceipt(c);
  if (c.recovery) { versionId(c.recovery); if ([state.blue,state.green].includes(c.recovery)) throw new Error('Recovery version must retain current control code'); }
  return c;
}
export function assertRepairReceipt(c) {
  const r=c.repair;
  if(r!==undefined&&(!r||Object.keys(r).sort().join()!=='generation,slot'||!Number.isSafeInteger(r.slot)||r.slot<0||r.slot>=8||!Number.isSafeInteger(r.generation)||r.generation<1||r.generation>=Number.MAX_SAFE_INTEGER)||c.phase?.startsWith('repair-')&&!r)throw new Error('Invalid blocked-slot recovery receipt');
}
export function assertCutoverPair(blue, green, state) {
  const c = assertCutoverReceipt(state);
  if (blue.id !== state.blue || green.id !== state.green || green.annotations?.['workers/tag'] !== state.sha ||
      green.annotations?.['workers/message'] !== uploadMessage(state) ||
      nativeReceipt(blue).runtimeSha !== c.blueRuntimeSha || nativeSource(blue) !== c.nativeSource || nativeReceipt(green).runtimeSha !== state.native.runtimeSha)
    throw new Error('Native cutover artifact lineage differs from train');
  assertNativeOwners(blue, green, {allowVersionedSettings:c.adminAddition === undefined, adminAddition:c.adminAddition});
  const bindings = new Map(nativeBindings(blue).map(b => [b.name,b]));
  if (['LARGE_HTTP_RUNTIME_SHA','LARGE_HTTP_RUNTIME_BYTES','LARGE_HTTP_DEADLINE'].some(name => bindings.has(name)) ||
      bindings.get('LARGE_HTTP_CAPACITY')?.text !== '8') throw new Error('Native cutover requires the bundled runtime and continuous eight-slot capacity');
}
export async function verifyCutoverRecovery(api, state) {
  versionId(state.cutover?.recovery);
  const [blue, green, recovery, versions] = await Promise.all([api.version(state.blue), api.version(state.green), api.version(state.cutover.recovery), api.versions()]);
  assertCutoverPair(blue, green, state);
  if (recovery.id !== state.cutover.recovery || recovery.annotations?.['workers/tag'] !== state.sha ||
      nativeReceipt(recovery).runtimeSha !== state.cutover.blueRuntimeSha ||
      recovery.annotations?.['workers/message'] !== uploadMessage({ ...state, nativeSource: state.cutover.nativeSource, native: { schema: 1, runtimeSha: state.cutover.blueRuntimeSha } })) throw new Error('Compatible recovery artifact is not bound to current source');
  assertNativeOwners(blue,recovery,{allowVersionedSettings:state.cutover.adminAddition === undefined});
  assertSecretLineage(versions, state.blue);
}
export async function verifyRuntimeRecovery(api, state) {
  assertNativeReceipt(state.native);
  const [blue, green, versions] = await Promise.all([api.version(state.blue), api.version(state.green), api.versions()]);
  assertRuntimePair(blue, green, state);
  assertSecretLineage(versions, state.blue);
}
