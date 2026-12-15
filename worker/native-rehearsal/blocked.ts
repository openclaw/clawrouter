// Baseline-only fixture. Imported by the archive packager, never production or
// the candidate entry. Actual old lifecycle handlers retire an unowned slot and
// observe ACK + absence; only then do we inject the old blocked journal format.
// This proves upgrade from persisted old state, not a real Cloudflare lost ACK.
import type {Env} from '../types.ts';
import {readJson} from '../utils.ts';
import {authorizeAdmin} from '../access.ts';
import {rehearsalConfig} from './contract.ts';
type Actor=new(ctx:DurableObjectState,env:Env)=>{fetch(r:Request):Promise<Response>};
const key='rehearsal-blocked-slot';
function request(env:Env,op:string,body:any){return new Request('https://slot/control/'+op,{method:'POST',headers:{'x-container-token':env.LARGE_HTTP_TOKEN!},body:JSON.stringify(body)});}
function validGeneration(g:any){return Number.isSafeInteger(g)&&g>0&&g<Number.MAX_SAFE_INTEGER;}
type PoolActor=new(ctx:DurableObjectState,env:Env)=>InstanceType<Actor>&{alarm():Promise<void>};
export function blockedActors(Pool:PoolActor,Slot:Actor){
 return {
  Pool:class extends Pool {
   private context:DurableObjectState;private environment:Env;
   constructor(ctx:DurableObjectState,env:Env){super(ctx,env);this.context=ctx;this.environment=env;}
   private maintenance:Promise<void>=Promise.resolve();
   private serialize<T>(action:()=>Promise<T>):Promise<T>{
    const result=this.maintenance.then(action);
    this.maintenance=result.then(()=>{},()=>{});
    return result;
   }
   override async alarm():Promise<void>{
    await this.serialize(async()=>{
     const held=await this.context.storage.transaction(async tx=>{
      const intent=await tx.get<{generation:number;until?:number}>(key);
      const now=Date.now();
      if(!intent?.until||now>=intent.until)return false;
      const state=await tx.get<any>('continuous');
      if(!state?.accepting||state.slots[0].generation!==intent.generation)return false;
      await tx.setAlarm(Math.min(now+1000,intent.until));
      return true;
     });
     if(!held)await super.alarm();
    });
   }
   override async fetch(r:Request):Promise<Response>{
    const op=new URL(r.url).pathname;
    if(!['/rehearsal-block','/rehearsal-block-state'].includes(op))return super.fetch(r);
    rehearsalConfig(this.environment);
    if(r.method!=='POST'||r.headers.get('x-container-token')!==this.environment.LARGE_HTTP_TOKEN)return new Response(null,{status:403});
    const storage=this.context.storage,slot=this.environment.LARGE_HTTP_SLOTS!.getByName('large-http-slot-0');
    if(op==='/rehearsal-block'){
     const g=await this.serialize(()=>storage.transaction(async tx=>{
      const s=await tx.get<any>('continuous');
      if(await tx.get(key)||s?.schema!==2||!s.accepting||s.slots[0].phase!=='ready'||!validGeneration(s.slots[0].generation)||s.pool.grants.some((g:any)=>g.slot===0)||s.retired?.length)throw Error('fixture_block_refused');
      const generation=s.slots[0].generation;await tx.put(key,{generation,until:Math.min(Date.now()+120000,rehearsalConfig(this.environment).expiresAt)});return generation;
     }));
     // Single shot, with persisted intent. Lost responses are observed below,
     // never permission to issue another retirement or setup mutation.
     const response=await slot.fetch(request(this.environment,'rehearsal-block',{generation:g}));
     if(!response.ok)throw Error('fixture_block_unknown');await response.body?.cancel();
     return Response.json({started:true,generation:g});
    }
    const intent=await storage.get<{generation:number}>(key);
    if(!intent||!validGeneration(intent.generation))throw Error('fixture_block_missing');
    const response=await slot.fetch(request(this.environment,'rehearsal-block-state',{generation:intent.generation}));
    if(!response.ok)throw Error('fixture_block_observation');
    const observed=await response.json<any>();if(!observed.blocked)return Response.json({blocked:false});
    if(observed.injectedOldState!==true||observed.nativeDestroyAcknowledged!==true)throw Error('fixture_block_receipt_missing');
    await storage.transaction(async tx=>{
     const s=await tx.get<any>('continuous'),m=s?.slots?.[0];
     if(s?.schema!==2||!s.accepting||m?.generation!==intent.generation||!s.pool.members[0]||s.pool.grants.some((g:any)=>g.slot===0))throw Error('fixture_block_owner_changed');
     m.phase='blocked';s.pool.members[0].quarantined=true;await tx.put('continuous',s);
    });
    return Response.json({blocked:true,generation:intent.generation,injectedOldState:true,nativeDestroyAcknowledged:true});
   }
  },
  Slot:class extends Slot {
   private context:DurableObjectState;private environment:Env;
   constructor(ctx:DurableObjectState,env:Env){super(ctx,env);this.context=ctx;this.environment=env;}
   override async fetch(r:Request):Promise<Response>{
    const op=new URL(r.url).pathname;
    if(!['/control/rehearsal-block','/control/rehearsal-block-state'].includes(op))return super.fetch(r);
    rehearsalConfig(this.environment);
    if(r.method!=='POST'||r.headers.get('x-container-token')!==this.environment.LARGE_HTTP_TOKEN||this.context.id.toString()!==this.environment.LARGE_HTTP_SLOTS!.idFromName('large-http-slot-0').toString())return new Response(null,{status:403});
    const v=await readJson<any>(r,undefined,1024);if(!validGeneration(v.generation))throw Error('fixture_block_generation');
    if(op==='/control/rehearsal-block'){
     await this.context.storage.transaction(async tx=>{
      const s=await tx.get<any>('native');
      if(await tx.get(key)||s?.generation!==v.generation||s.phase!=='ready')throw Error('fixture_block_slot_refused');
      await tx.put(key,{generation:v.generation});
     });
     return super.fetch(request(this.environment,'retire',v));
    }
    const intent=await this.context.storage.get<{generation:number;injected?:true;destroyAcknowledged?:true}>(key);
    if(!intent||intent.generation!==v.generation)throw Error('fixture_block_slot_missing');
    const response=await super.fetch(request(this.environment,'status',v)),s=await response.json<any>();
    if(s.generation!==v.generation)throw Error('fixture_block_generation_changed');
    if(s.phase==='blocked'){
     if(intent.injected!==true||intent.destroyAcknowledged!==true)throw Error('fixture_block_unacknowledged');
     return Response.json({blocked:true,injectedOldState:true,nativeDestroyAcknowledged:true});
    }
    if(s.phase!=='stopped'||s.absent!==true)return Response.json({blocked:false});
    await this.context.storage.transaction(async tx=>{
     const current=await tx.get<any>('native');
     if(current?.generation!==v.generation||current.phase!=='stopped')throw Error('fixture_block_slot_changed');
     current.phase='blocked';current.reason='destroy_unknown';await tx.put('native',current);
     await tx.put(key,{generation:v.generation,injected:true,destroyAcknowledged:true});
    });
    return Response.json({blocked:true,injectedOldState:true,nativeDestroyAcknowledged:true});
   }
  }
 };
}
export async function blockedRoute(r:Request,e:Env):Promise<Response|null>{
 const op=new URL(r.url).pathname;
 if(!['/__native_rehearsal/block-slot','/__native_rehearsal/block-slot-state'].includes(op))return null;
 rehearsalConfig(e);const auth=await authorizeAdmin(r,e);if(auth instanceof Response)return auth;
 if(r.method!=='POST')return new Response(null,{status:405});
 const response=await e.LARGE_HTTP_POOL!.getByName('large-http-pool').fetch('https://pool/'+(op.endsWith('-state')?'rehearsal-block-state':'rehearsal-block'),{method:'POST',headers:{'x-container-token':e.LARGE_HTTP_TOKEN!},body:'{}'});
 const headers=new Headers(response.headers);if(e.CF_VERSION_METADATA?.id)headers.set('x-clawrouter-version-id',e.CF_VERSION_METADATA.id);
 return new Response(response.body,{status:response.status,headers});
}
