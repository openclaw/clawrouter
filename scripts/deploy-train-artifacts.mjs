import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createRequire } from 'node:module';
import { adminEmailSetting, adminAdditionDigest, nativeBindings, nativeReceipt, nativeSource, NATIVE_CLASSES, versionedSetting } from './deploy-train-runtime.mjs';
import { prepareNativeRecovery } from './build-native-recovery.mjs';
import { prepareLargeHttpRelease, verifyLargeHttpRelease } from './prepare-large-http-release.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export async function prepareNativeUpload({ state, blue, configPath = '.wrangler.generated.toml', directory, mode = 'rollout', prepareRecovery = prepareNativeRecovery }) {
  const receipt = nativeReceipt(blue);
  // Workflow dependencies are installed in candidate/, not the frozen control/
  // checkout which owns this module (same resolution rule as inspectSource).
  const { getStaticTOMLValue, parseTOML } = createRequire(resolve('package.json'))('toml-eslint-parser');
  const config = getStaticTOMLValue(parseTOML(await readFile(configPath, 'utf8')));
  const source = getStaticTOMLValue(parseTOML(await readFile('wrangler.toml', 'utf8')));
  const settings = c => ({ containers: c.containers, triggers: c.triggers, consumers: c.queues?.consumers, migrations: c.migrations, exports: c.exports, metadata: c.version_metadata });
  if (!isDeepStrictEqual(settings(config), settings(source))) throw new Error('Rendered native lifecycle or non-versioned settings changed');
  const bindings = new Map(nativeBindings(blue).map(b => [b.name, b]));
  state.baselineSettings=Object.fromEntries([...bindings.values()].filter(b=>b.type==='plain_text'&&versionedSetting(b.name,b.text)).map(b=>[b.name,b.text]));
  state.candidateSettings=Object.fromEntries(Object.entries(config.vars??{}).filter(([name,value])=>versionedSetting(name,value)));
  const previousAdmins = bindings.get(adminEmailSetting);
  const nextAdmins = config.vars?.[adminEmailSetting];
  let adminAddition;
  if (previousAdmins?.text !== nextAdmins) {
    if (previousAdmins?.type !== 'plain_text' || !isDeepStrictEqual(state.baselineSettings, state.candidateSettings))
      throw new Error('Administrator addition requires an existing list and unchanged limits');
    adminAddition = adminAdditionDigest(previousAdmins.text, nextAdmins);
    state.nativeControlChanged = true;
  }
  for (const [name, value] of Object.entries(config.vars ?? {})) {
    if (name === adminEmailSetting && adminAddition) continue;
    const previous = bindings.get(name);
    if (previous?.type !== 'plain_text' || previous.text !== value) {
      if (previous?.type === 'plain_text' && versionedSetting(name,previous.text) && versionedSetting(name,value)) state.nativeControlChanged=true;
      else throw new Error('Development error: configuration change needs an automated compatible transition and proof in the feature PR');
    }
  }
  const actors = config.durable_objects?.bindings ?? [];
  if (actors.length !== Object.keys(NATIVE_CLASSES).length || Object.entries(NATIVE_CLASSES).some(([name, className]) =>
    actors.filter(b => b.name === name && b.class_name === className && !b.script_name).length !== 1)) throw new Error('Rendered canonical actor bindings changed');
  const requireOwner = (rows, name, field, expected) => {
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].binding !== name || rows[0][field] !== expected)
      throw new Error('Rendered persistent owner changed');
  };
  requireOwner(config.kv_namespaces, 'POLICY_KV', 'id', bindings.get('POLICY_KV').namespace_id);
  requireOwner(config.r2_buckets, 'CONTENT_ARCHIVE', 'bucket_name', bindings.get('CONTENT_ARCHIVE').bucket_name);
  requireOwner(config.queues?.producers, 'USAGE_QUEUE', 'queue', bindings.get('USAGE_QUEUE').queue_name);
  if (config.assets?.binding !== 'ASSETS' || config.assets.run_worker_first !== true || config.no_bundle !== true || config.keep_vars !== true ||
      config.vars?.LARGE_HTTP_ENABLED !== '1' || config.vars?.LARGE_HTTP_INGRESS_ENABLED !== '1') throw new Error('Rendered native lifecycle, ingress or assets disabled');
  const worker = resolve(dirname(configPath), config.main), assets = resolve(dirname(configPath), config.assets.directory);
  const manifest = JSON.parse(await readFile(resolve(dirname(worker), 'manifest.json'), 'utf8'));
  const runtimeSha = manifest.runtime?.sha256;
  if (manifest.schema !== 1 || !/^[a-f0-9]{64}$/.test(runtimeSha ?? '') ||
      manifest.runtime.assetPath !== `__large_http/artifact/${runtimeSha}.mjs`) throw new Error('Invalid native runtime manifest');
  const changed = runtimeSha !== receipt.runtimeSha;
  if (mode === 'auto') mode = changed ? 'native-cutover' : state.nativeControlChanged ? 'native-control' : 'rollout';
  if (adminAddition && (changed || mode !== 'native-control')) throw new Error('Administrator addition requires unchanged native payload and ordered control adoption');
  state.mode = mode;
  if (changed && !['native-cutover','native-control'].includes(mode)) throw new Error('Different native runtime fingerprint; use a separately rehearsed cutover');
  if (mode === 'native-cutover' && (!changed || state.unsafe || state.migration)) throw new Error('Native cutover requires a different, rollback-compatible payload');
  if (mode === 'native-control' && (state.unsafe || state.migration)) throw new Error('Native control adoption requires a rollback-compatible release');
  const native = await readFile(resolve(assets, manifest.runtime.assetPath)), edge = await readFile(worker);
  if (hash(native) !== runtimeSha || native.length !== manifest.runtime.bytes || hash(edge) !== manifest.worker?.sha256 || edge.length !== manifest.worker.bytes)
    throw new Error('Native build artifact drift');
  if (!manifest.files || !Object.keys(manifest.files).length) throw new Error('Native build inputs missing');
  for (const [path, digest] of Object.entries(manifest.files)) {
    if (hash(await readFile(path)) !== digest) throw new Error('Native build input drift');
  }
  if (blue.id !== state.blue) throw new Error('Native release source differs from train');
  state.native = { schema: 1, runtimeSha };
  if (changed || mode === 'native-control') {
    state.cutover = { schema: 1, ...(adminAddition ? {adminAddition} : {}), ...(mode === 'native-control' ? { kind: 'control' } : {}), blueRuntimeSha: receipt.runtimeSha, nativeSource: nativeSource(blue), phase: 'prepared' };
    const recovery = await prepareRecovery({ state, configPath, directory: directory + '-recovery', previousAdminEmails: adminAddition ? previousAdmins.text : undefined });
    if (mode === 'native-control' && !adminAddition) {
      // Both distinct uploads use current control and the EXACT reproduced blue
      // native bytes. Never label the newly built payload as the deployed one.
      state.native = receipt;
      state.releaseManifest = recovery.path;
      state.releaseManifestSha256 = recovery.sha256;
      return recovery;
    }
  }
  const release = await prepareLargeHttpRelease({ configPath, directory });
  if (release.sha !== state.sha) throw new Error('Native release source differs from train');
  state.releaseManifest = release.path;
  state.releaseManifestSha256 = release.sha256;
  return release;
}
export async function nativeUploadConfig(state, { account = process.env.CLOUDFLARE_ACCOUNT_ID } = {}) {
  if (!state.releaseManifest || hash(await readFile(state.releaseManifest)) !== state.releaseManifestSha256) throw new Error('Frozen native release receipt missing or changed');
  const manifest = await verifyLargeHttpRelease(state.releaseManifest);
  if (!account || manifest.account !== account || manifest.sha !== state.sha || manifest.worker !== 'clawrouter-edge') throw new Error('Frozen native release target mismatch');
  return manifest.stages.green.path; // Never upload bootstrap or ingress-closed blue.
}
