// Built-ins only: cleanup must work in a fresh runner without candidate installs.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { fullSha } from './deploy-train-policy.mjs';
import { isolatedNativeTarget } from './deploy-native-target.mjs';

export async function saveReceipt(path, value) {
  await mkdir(resolve(path, '..'), { recursive: true, mode: 0o700 });
  await writeFile(path + '.next', JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await rename(path + '.next', path);
}
export function qualificationIdentity(env, stage = 'release') {
  fullSha(env.GITHUB_SHA);
  if (env.GITHUB_REPOSITORY !== 'openclaw/clawrouter' || !/^\d+$/.test(env.GITHUB_RUN_ID ?? '') ||
      !/^\d+$/.test(env.GITHUB_RUN_ATTEMPT ?? '') || !['release','bridge'].includes(stage) || !/^[a-f0-9]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID ?? ''))
    throw new Error('Invalid qualification owner');
  const suffix = createHash('sha256').update([env.GITHUB_REPOSITORY, env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT, env.GITHUB_SHA, stage].join(':')).digest('hex').slice(0,12);
  const worker = 'clawrouter-native-qualification-' + suffix;
  return { account: env.CLOUDFLARE_ACCOUNT_ID, worker, kv: worker + '-policy', usage: worker + '-usage', dlq: worker + '-dlq', bucket: worker + '-content', container: worker + '-large-http' };
}
export async function observeResource(read, { now = Date.now, wait = sleep, timeoutMs = 60_000 } = {}) {
  const deadline = now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (now() >= deadline) throw new Error('Isolated resource observation deadline; mutation was not replayed');
    await wait(Math.min(1000, deadline - now()));
  }
}
export function createIsolatedResources({ env = process.env, identity = qualificationIdentity(env), fetchImpl = fetch, wait = sleep, now = Date.now, save = async () => {}, custody } = {}) {
  const expected = ['release','bridge'].map(stage => qualificationIdentity(env, stage));
  if (!expected.some(row => JSON.stringify(row) === JSON.stringify(identity))) throw new Error('Unowned qualification resources');
  const base = '/accounts/' + identity.account;
  const owner={schema:1,repository:env.GITHUB_REPOSITORY,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,source:env.GITHUB_SHA,worker:identity.worker};
  let claimedKv, journal=custody&&structuredClone(custody), provisionStarted=false, provisionFinished=false;
  const issuedQueues=new Set(), markedOwner={...owner,queueCustody:1};
  if (!env.CLOUDFLARE_API_TOKEN) throw new Error('Cloudflare API credential missing');
  // No generic mutation API escapes this owner-scoped adapter. Production paths
  // cannot be passed by a caller, even one holding broad deployment credentials.
  async function request(path, { method = 'GET', body, bytes, absent = false, raw = false } = {}) {
    const response = await fetchImpl('https://api.cloudflare.com/client/v4' + base + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30_000),
      // KV values are raw bytes: Cloudflare documents octet-stream or multipart
      // for value writes and does not store a JSON-typed body as the value.
      headers: { authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN, 'content-type': bytes === undefined ? 'application/json' : 'application/octet-stream' },
      ...(bytes !== undefined ? {body: bytes} : body === undefined ? {} : {body: JSON.stringify(body)}),
    });
    if (absent && response.status === 404) { await response.body?.cancel(); return null; }
    if (!response.ok) {
      // Keep only the numeric API error code; never the message or body.
      let code; try { code = (await response.json())?.errors?.[0]?.code; } catch { await response.body?.cancel().catch(() => {}); }
      const error = new Error('Isolated Cloudflare resource ' + method + ' failed: HTTP ' + response.status); error.status = response.status;
      if (Number.isSafeInteger(code)) error.code = code;
      throw error;
    }
    if (response.status === 204) return true;
    if (raw) return response.text();
    const value = await response.json();
    if (value?.success !== true) throw new Error('Isolated resource API envelope failed');
    return value.result;
  }
  async function rows(path, pick = x => x) {
    const all = [];
    for (let page=1; page<=100; page++) {
      const value = await request(path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page);
      const items = pick(value);
      if (!Array.isArray(items)) throw new Error('Incomplete isolated resource inventory');
      all.push(...items);
      if (items.length < 100) return all;
    }
    throw new Error('Isolated resource inventory exceeded bounded pagination');
  }
  const one = (items, predicate) => {
    const selected = items.filter(predicate);
    if (selected.length > 1) throw new Error('Ambiguous isolated resource identity');
    return selected[0] ?? null;
  };
  const kv = async () => one(await rows('/storage/kv/namespaces'), x => x.title === identity.kv);
  const queueNames = [identity.usage, identity.dlq];
  const queueId = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
  const orderedDeletes = ['container','worker'];
  const validJournal = value => value?.schema === 1 && JSON.stringify(value.owner) === JSON.stringify(owner) &&
    (value.deleting === undefined || Array.isArray(value.deleting) && value.deleting.length <= orderedDeletes.length && value.deleting.every(label=>orderedDeletes.includes(label))) &&
    Number.isSafeInteger(value.revision) && value.revision > 0 && value.queues && typeof value.queues === 'object' && !Array.isArray(value.queues) &&
    Object.keys(value.queues).length === queueNames.length && Object.entries(value.queues).every(([name, entry]) => queueNames.includes(name) && entry &&
      ['creating','deleting','skipped'].includes(entry.phase) &&
      (entry.id === undefined ? entry.phase !== 'deleting' : entry.phase !== 'skipped' && queueId(entry.id)));
  if(custody&&!validJournal(custody))throw new Error('Invalid queue custody handoff');
  async function publishJournal() {
    if (!claimedKv) throw new Error('Queue custody missing');
    journal={...journal,revision:journal.revision+1};
    // The job's existing public receipt is saved before any resource write.
    // Its immutable Actions artifact supplies the next job's complete snapshot;
    // mutable KV values cannot provide that freshness guarantee.
    await save({operation:'queue-custody',state:'pending',custody:structuredClone(journal),at:now()});
  }

  async function rememberQueue(name, entry) {
    if (!queueNames.includes(name)) throw new Error('Queue custody missing');
    journal={...journal,queues:{...journal.queues,[name]:entry}};
    await publishJournal();
  }
  const validateQueue = (value, name, id) => {
    if (!queueId(value?.queue_id) || value.queue_name !== name || id !== undefined && value.queue_id !== id)
      throw new Error('Isolated queue identity changed');
    return value;
  };
  const queue = async name => {
    const entry = journal?.queues[name];
    if(entry?.phase==='skipped'){
      if(one(await rows('/queues'),x=>x.queue_name===name))throw new Error('Queue appeared after closed creation intent');
      return null;
    }
    if (entry?.id) {
      const value = await request('/queues/' + encodeURIComponent(entry.id),{absent:true});
      return value && validateQueue(value,name,entry.id);
    }
    return one(await rows('/queues'), x => x.queue_name === name);
  };
  async function reconcileQueue(name, acknowledgement) {
    let entry = journal.queues[name];
    if (acknowledgement !== undefined) {
      validateQueue(acknowledgement,name,entry.id);
      if (!entry.id) { await rememberQueue(name,{phase:'creating',id:acknowledgement.queue_id}); entry=journal.queues[name]; }
    }
    let value = await queue(name);
    if (!value) return false;
    validateQueue(value,name,entry.id);
    if (!entry.id) {
      await rememberQueue(name,{phase:'creating',id:value.queue_id});
      value = await queue(name); if (!value) return false;
    }
    return value;
  }
  const bucket = () => request('/r2/buckets/' + identity.bucket, {absent:true});
  const worker = () => request('/workers/scripts/' + identity.worker + '/settings', {absent:true});
  const application = async () => {
    const value = await request('/containers/applications?name='+encodeURIComponent(identity.container));
    if (!Array.isArray(value)) throw new Error('Incomplete isolated container inventory');
    return one(value, x => x.name === identity.container);
  };
  const refusal = error => Number.isInteger(error?.status) ? 'HTTP ' + error.status + (Number.isSafeInteger(error.code) ? ' (code ' + error.code + ')' : '') : 'no response';
  async function mutation(label, write, observed, timeoutMs) {
    await save({operation:label,state:'pending',at:now()});
    let failed = false, acknowledgement;
    // Status only: a refused write otherwise looks identical to a slow read.
    try { acknowledgement = await write(); } catch (error) { failed = true; console.error('Isolated resource write ' + label + ' was not acknowledged: ' + refusal(error)); }
    // Also reconcile HTTP errors: the server may have committed before a proxy
    // failed. No write is ever retried, even after a lost acknowledgement.
    const value = await observeResource(() => observed(acknowledgement), {now,wait,...(timeoutMs === undefined ? {} : {timeoutMs})});
    await save({operation:label,state:'observed',acknowledgementLost:failed,at:now()});
    return value;
  }
  return {
    identity,
    async target() {
      const subdomain = (await request('/workers/subdomain')).subdomain;
      return isolatedNativeTarget({ worker:identity.worker, account:identity.account, origin:'https://' + identity.worker + '.' + subdomain + '.workers.dev' });
    },
    async provision() {
      if(provisionStarted||custody)throw new Error('Provisioning may run only once without a cleanup handoff');
      provisionStarted=true;
      try {
        if (await kv() || await queue(identity.usage) || await queue(identity.dlq) || await bucket() || await worker() || await application())
          throw new Error('Fresh qualification identity already exists; no resources were adopted');
        const policy = await mutation('create-policy', () => request('/storage/kv/namespaces', {method:'POST',body:{title:identity.kv}}), kv);
        claimedKv=policy.id;
        const ownerPath='/storage/kv/namespaces/'+policy.id+'/values/release-owner';
        // A namespace that is already listed can still be unknown to the values
        // API for a while. HTTP 404 is a definite refusal: nothing was stored.
        // The claim is an idempotent PUT of the same bytes into this run's own
        // namespace, so only that refusal permits issuing it again, every fifth
        // observation. A lost or otherwise uncertain result is never reissued.
        let refused=false, refusals=0, polls=0; const claimStarted=now();
        const claim=async()=>{
          refused=false;
          try{return await request(ownerPath,{method:'PUT',bytes:JSON.stringify(markedOwner)});}
          catch(error){if(error?.status===404){refused=true;refusals++;}throw error;}
        };
        await mutation('claim-policy',claim,async()=>{
          if(refused){
            if(++polls%5)return false;
            try{await claim();}catch(error){if(!refused)console.error('Isolated resource write claim-policy was not acknowledged: '+refusal(error));return false;}
          }
          const text=await request(ownerPath,{absent:true,raw:true});return text===JSON.stringify(markedOwner);
        },300_000);
        if(refusals)console.error('Isolated ownership claim was stored after '+refusals+' refused attempt(s) in '+(now()-claimStarted)+' ms');
        // Declare both possible creations before either POST. Fresh cleanup
        // cannot infer an unattempted creation from an absent list entry.
        journal={schema:1,owner,revision:0,queues:Object.fromEntries(queueNames.map(name=>[name,{phase:'creating'}]))};
        await publishJournal();
        for (const name of queueNames) {
          issuedQueues.add(name);
          await mutation('create-' + (name === identity.usage ? 'usage' : 'dlq'),
            () => request('/queues',{method:'POST',body:{queue_name:name}}), ack => reconcileQueue(name,ack));
        }
        await mutation('create-bucket', () => request('/r2/buckets', {method:'POST',body:{name:identity.bucket}}), bucket);
        if (!/^[a-f0-9]{32}$/.test(policy.id ?? '')) throw new Error('Invalid isolated policy namespace');
        return {kvId:policy.id};
      }finally{provisionFinished=true;}
    },
    async installSecret(secret) {
      const read = async () => {
        const settings = await worker();
        return settings?.bindings?.some(b => b.name === 'LARGE_HTTP_TOKEN' && b.type === 'secret_text');
      };
      if (await read()) throw new Error('Isolated control secret already exists; never rotate during qualification');
      await mutation('install-secret', () => request('/workers/scripts/' + identity.worker + '/secrets', {method:'PUT',body:{name:'LARGE_HTTP_TOKEN',type:'secret_text',text:secret}}), read);
    },
    async cleanup() {
      const outcomes = [];
      if(provisionStarted&&!provisionFinished)return {worker:identity.worker,complete:false,outcomes:[{resource:'provisioning',outcome:'unresolved'}]};
      let requiredJournal=false;
      const policy=await kv();
      if(policy){
        const text=await request('/storage/kv/namespaces/'+policy.id+'/values/release-owner',{absent:true,raw:true});
        requiredJournal=text===JSON.stringify(markedOwner)||!!journal;
        if(text!==JSON.stringify(owner)&&text!==JSON.stringify(markedOwner)&&(text!==null||claimedKv!==policy.id))return {worker:identity.worker,complete:false,outcomes:[{resource:'ownership',outcome:'unresolved'}]};
      }else if(journal&&Object.values(journal.queues).some(entry=>entry.phase==='creating')||await worker()||await application()||await queue(identity.usage)||await queue(identity.dlq)||await bucket()){
        return {worker:identity.worker,complete:false,outcomes:[{resource:'ownership',outcome:'unresolved'}]};
      }
      if(policy&&requiredJournal){
        // The canonical cleanup job receives the prior job's last saved
        // intent, published before each mutation. Missing handoff means observation only.
        if(!journal)return {worker:identity.worker,complete:false,outcomes:[{resource:'queue-custody',outcome:'unresolved'}]};
        claimedKv=policy.id;
        try {
          // Only the process that finished provisioning knows which POSTs were
          // never issued. A fresh runner cannot infer that from absent lists.
          if(provisionFinished){
            const skipped=queueNames.filter(name=>!issuedQueues.has(name)&&journal.queues[name].phase!=='skipped');
            if(skipped.length){
              journal={...journal,queues:{...journal.queues,...Object.fromEntries(skipped.map(name=>[name,{phase:'skipped'}]))}};
              await publishJournal();
            }
          }
          for(const name of queueNames)await observeResource(async()=>{
            const entry=journal.queues[name];
            if(entry.phase==='skipped'){await queue(name);return true;}
            if(entry.phase==='deleting')return !await queue(name);
            return reconcileQueue(name);
          },{now,wait});
        }catch{return {worker:identity.worker,complete:false,outcomes:[{resource:'queue-custody',outcome:'unresolved'}]};}
      }
      // A Worker consumer prevents Worker deletion; its producer and dead-letter
      // references then prevent queue deletion. Verify every dependency before
      // disconnecting any of them, as in the existing FakeCo teardown.
      try {
        const ownedConsumer=(value,item)=>{
          const scripts=[value?.script,value?.script_name].filter(x=>x!==undefined);
          if(value?.type!=='worker'||!scripts.length||scripts.some(x=>x!==identity.worker)||
             typeof value.consumer_id!=='string'||!value.consumer_id.trim()||value.dead_letter_queue!==identity.dlq||
             value.queue_id!==undefined&&value.queue_id!==item.queue_id||value.queue_name!==undefined&&value.queue_name!==item.queue_name)
            throw new Error('Foreign isolated queue consumer');
        };
        // Fixture/accounting settlement can precede asynchronous queue delivery.
        // Poll reads only, rechecking dependencies each time; no detach while busy.
        const consumers=await observeResource(async()=>{
          const consumers=[];
          for(const name of [identity.usage,identity.dlq]){
            const item=await queue(name);if(!item)continue;
            const path='/queues/'+encodeURIComponent(item.queue_id),detail=await request(path);
            if(detail?.queue_id!==item.queue_id||detail.queue_name!==name||
               !Array.isArray(detail.producers)||!Array.isArray(detail.consumers)||
               detail.producers_total_count!==undefined&&detail.producers_total_count!==detail.producers.length||
               detail.consumers_total_count!==undefined&&detail.consumers_total_count!==detail.consumers.length||
               detail.producers.length>1||detail.producers.some(x=>x.type!=='worker'||x.script!==identity.worker)||
               detail.consumers.length>1||name===identity.dlq&&(detail.producers.length||detail.consumers.length))
              throw new Error('Foreign or incomplete isolated queue dependencies');
            for(const value of detail.consumers){
              ownedConsumer(value,item);
              const consumerPath=path+'/consumers/'+encodeURIComponent(value.consumer_id);
              const direct=await request(consumerPath);ownedConsumer(direct,item);
              if(direct.consumer_id!==value.consumer_id)throw new Error('Isolated consumer identity changed');
              consumers.push(consumerPath);
            }
            const metrics=await request(path+'/metrics');
            if(!Number.isSafeInteger(metrics?.backlog_count)||metrics.backlog_count<0||!Number.isSafeInteger(metrics.backlog_bytes)||metrics.backlog_bytes<0)
              throw new Error('Incomplete isolated queue metrics');
            if(metrics.backlog_count||metrics.backlog_bytes){
              await save({operation:name===identity.usage?'drain-usage':'drain-dlq',state:'waiting',backlogCount:metrics.backlog_count,backlogBytes:metrics.backlog_bytes,at:now()});
              return false;
            }
          }
          return consumers;
        },{now,wait});
        for(const path of consumers)await mutation('delete-usage-consumer',()=>request(path,{method:'DELETE'}),async()=>!await request(path,{absent:true}));
      }catch{
        return {worker:identity.worker,complete:false,outcomes:[{resource:'queue-dependencies',outcome:'unresolved'}]};
      }
      // Delete the owned application first: its synthetic-only native processes
      // must not survive Worker removal. This is cleanup, not a continuity pass.
      for (const [label, read, path] of [
        ['container', application, item => '/containers/applications/' + encodeURIComponent(item.id)],
        ['worker', worker, () => '/workers/scripts/' + identity.worker],
        ['usage', () => queue(identity.usage), item => '/queues/' + encodeURIComponent(item.queue_id)],
        ['dlq', () => queue(identity.dlq), item => '/queues/' + encodeURIComponent(item.queue_id)],
        ['bucket', bucket, () => '/r2/buckets/' + identity.bucket],
        ['policy', kv, item => '/storage/kv/namespaces/' + encodeURIComponent(item.id)],
      ]) {
        try {
          // Keep the durable owner marker until every other resource is absent;
          // a fresh cleanup runner must retain authority after a partial failure.
          if (outcomes.some(x=>x.outcome==='unresolved' && (label==='policy'||orderedDeletes.includes(x.resource)))) {
            outcomes.push({resource:label,outcome:'unresolved'});
            continue;
          }
          if (orderedDeletes.includes(label) && journal?.deleting?.includes(label)) {
            await observeResource(async()=>!await read(),{now,wait});
            outcomes.push({resource:label,outcome:'absent'});
            continue;
          }
          const item = await read();
          const name=label==='usage'?identity.usage:label==='dlq'?identity.dlq:null;
          if (item) {
            if (orderedDeletes.includes(label) && journal) {
              journal={...journal,deleting:[...(journal.deleting??[]),label]};
              await publishJournal();
            }
            if(name&&journal)await rememberQueue(name,{phase:'deleting',id:item.queue_id});
            await mutation('delete-' + label, () => request(path(item), {method:'DELETE'}), async () => !await read());
          }
          outcomes.push({resource:label,outcome:item?'removed':'absent'});
        } catch { outcomes.push({resource:label,outcome:'unresolved'}); }
      }
      return {worker:identity.worker,outcomes,complete:outcomes.every(x => x.outcome !== 'unresolved')};
    },
  };
}
export async function loadQueueCustody(env, stage) {
  if(!env.QUALIFICATION_HANDOFF_DIRECTORY)return;
  const identity=qualificationIdentity(env,stage);
  let receipt;
  try{receipt=JSON.parse(await readFile(join(resolve(env.QUALIFICATION_HANDOFF_DIRECTORY),'qualification-'+stage+'.json'),'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;}
  if(!receipt)return;
  if(receipt.source!==env.GITHUB_SHA||receipt.worker!==identity.worker||!Array.isArray(receipt.operations))throw new Error('Foreign qualification cleanup handoff');
  return receipt.operations.findLast(row=>row.operation==='queue-custody')?.custody;
}
export async function cleanupQualifications(env = process.env) {
  const directory = resolve(env.TRAIN_EVIDENCE_DIRECTORY || 'release-evidence','public');
  const results = [];
  for (const stage of ['release','bridge']) {
    const identity = qualificationIdentity(env,stage), operations = [];
    const custody = await loadQueueCustody(env,stage);
    const resources = createIsolatedResources({env,identity,custody,save:async operation => {
      operations.push(operation); await saveReceipt(join(directory,'cleanup-' + stage + '.json'), {identity,operations});
    }});
    const result = await resources.cleanup(); results.push(result);
    await saveReceipt(join(directory,'cleanup-' + stage + '.json'), {identity,operations,...result});
  }
  if (results.some(x => !x.complete)) throw new Error('Qualification cleanup incomplete; deployment outcome is recorded separately. Do not redeploy to clean up.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] !== 'cleanup') throw new Error('Only owner-scoped cleanup is a standalone operation');
  await cleanupQualifications();
}
