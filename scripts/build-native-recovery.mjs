// Build a recovery Worker with CURRENT fenced control code and the exact deployed
// native payload. Never reinstall dependencies or use the legacy bootstrap stage.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, realpath, symlink, writeFile, rm } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { nativeProviderSnapshotPlugin } from './large-http-provider-snapshot.mjs';
import { prepareLargeHttpRelease } from './prepare-large-http-release.mjs';
import { fullSha } from './deploy-train-policy.mjs';
import { archiveDeploymentSource } from './archive-deployment-source.mjs';
const hash = b => createHash('sha256').update(b).digest('hex');

async function linkNativeRecoveryDependencies(source, installedModules) {
  const archived = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  const archiveModules = join(source, 'node_modules');
  await mkdir(archiveModules, { mode: 0o700 });
  for (const name of ['stream-chain', 'stream-json']) {
    const version = archived.dependencies?.[name];
    if (!version) continue;
    let dependency = join(installedModules, name);
    let installed = JSON.parse(await readFile(join(dependency, 'package.json'), 'utf8'));
    if (installed.version !== version) {
      dependency = join(installedModules, `native-recovery-${name}`);
      installed = JSON.parse(await readFile(join(dependency, 'package.json'), 'utf8'));
    }
    if (installed.name !== name || installed.version !== version) {
      throw new Error(`Installed recovery dependency does not match the archived ${name} pin`);
    }
    await symlink(await realpath(dependency), join(archiveModules, name), 'dir');
  }
}

export async function prepareNativeRecovery({ state, configPath = '.wrangler.generated.toml', directory, syntheticRehearsal = false, previousAdminEmails }) {
  const nativeSource = fullSha(state.cutover.nativeSource);
  const require = createRequire(resolve('package.json'));
  const { parseTOML, getStaticTOMLValue } = require('toml-eslint-parser');
  const config = getStaticTOMLValue(parseTOML(await readFile(configPath,'utf8')));
  const canonicalRequire = createRequire(require.resolve('wrangler/package.json'));
  const { build } = canonicalRequire('esbuild');
  const source = resolve(dirname(config.main),'recovery-source');
  const installedModules = resolve('node_modules');
  await mkdir(source,{mode:0o700});
  let runtime;
  try {
    // Older native revisions predate the portable contract package.
    const contractPath = 'packages/provider-plugin-contract';
    const contract = execFileSync('git',['ls-tree','--name-only',nativeSource,'--',contractPath],{encoding:'utf8',timeout:30_000}).trim();
    const paths = ['worker','runtime','shared','package.json',...(contract === contractPath ? [contractPath] : [])];
    archiveDeploymentSource(nativeSource,source,paths);
    await linkNativeRecoveryDependencies(source, installedModules);
    const old = await build({absWorkingDir:source,nodePaths:[installedModules],entryPoints:['runtime/large-http/main.ts'],bundle:true,write:false,minify:true,keepNames:true,
      format:'esm',platform:'node',target:'node24',define:{__CLAWROUTER_LARGE_RUNTIME__:'true'},plugins:[nativeProviderSnapshotPlugin()],logLevel:'silent'});
    runtime=old.outputFiles[0].contents;
  } finally { await rm(source,{recursive:true,force:true}); }
  if (hash(runtime) !== state.cutover.blueRuntimeSha) throw new Error('Deployed native payload could not be reproduced; no recovery upload is safe');
  const edge = await build({entryPoints:[syntheticRehearsal?'worker/native-rehearsal-entry.ts':'worker/large-http-entry.ts'],bundle:true,write:false,metafile:true,format:'esm',platform:'browser',external:['cloudflare:workers'],
    define:{__LARGE_HTTP_RUNTIME_SHA__:JSON.stringify(hash(runtime)),__LARGE_HTTP_RUNTIME_BYTES__:String(runtime.length)},logLevel:'silent'});
  const worker = resolve(dirname(config.main),'recovery-worker.mjs');
  const assets = resolve(dirname(configPath),config.assets.directory);
  const artifact = resolve(assets,'__large_http/artifact/'+hash(runtime)+'.mjs');
  try { await writeFile(artifact,runtime,{flag:'wx',mode:0o600}); }
  catch (error) { if (error.code !== 'EEXIST' || hash(await readFile(artifact)) !== hash(runtime)) throw error; }
  await writeFile(worker,edge.outputFiles[0].contents,{flag:'wx',mode:0o600});
  const recoveryConfig=resolve(dirname(config.main),'recovery-source.toml');
  const text=(await readFile(configPath,'utf8')).replace(/^main =.*$/m,'main = '+JSON.stringify(worker)).replace(/^directory =.*$/m,'directory = '+JSON.stringify(assets));
  await writeFile(recoveryConfig,text,{flag:'wx',mode:0o600});
  const release=await prepareLargeHttpRelease({configPath:recoveryConfig,directory,previousAdminEmails});
  if(release.sha!==state.sha)throw new Error('Recovery edge source differs from train');
  state.recoveryReleaseManifest=release.path;state.recoveryReleaseManifestSha256=release.sha256;
  return release;
}
