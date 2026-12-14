import {readJson} from '../utils.ts';
import {putGrantCredentials} from '../grant-credentials.ts';
import {rehearsalConfig,upstreamKey,type RehearsalEnv} from './contract.ts';
import {fixtureSetupFailure,fixtureSetupStageHeader,fixtureSetupErrorHeader,type FixtureSetupStage} from '../../shared/native-rehearsal-setup.ts';

// Shared only by synthetic fixtures. Product imports resolve to each fixture's
// own source, including when this routine instruments an archived baseline.
export async function setupRehearsal(ctx:DurableObjectState,env:RehearsalEnv,r:Request):Promise<Response>{
 const c=rehearsalConfig(env);
 if(r.method!=='POST')return new Response(null,{status:405});
 const v=await readJson<any>(r,undefined,8192),digest=/^[a-f0-9]{64}$/;
 if(!digest.test(v.seedHash)||!digest.test(v.credentialHash))return new Response(null,{status:400});
 let stage:FixtureSetupStage='claim';
 try{
  const created=await ctx.storage.transaction(async tx=>{if(await tx.get('rehearsal'))return false;
   await tx.put('rehearsal',{schema:1,phase:'initializing',seedHash:v.seedHash,starts:[],requests:0,cases:[],callbacks:[],replays:0,createdAt:c.createdAt,expiresAt:c.expiresAt});return true;});
  if(!created)return new Response(null,{status:409});
  // Actual old-format persistent inputs, materialized by the unmodified router.
  // One-shot setup only on coordinator-owned empty namespaces.
  stage='policy';await env.POLICY_KV.put('policies/rehearsal',JSON.stringify({enabled:true,generation:'rehearsal-v1',providers:['openai'],models:['openai/gpt-6-astra'],tenantId:'rehearsal',budgetMode:'reserve',monthlyBudgetMicros:10000,requestCostMicros:7,retainRequestContent:false,grantRouting:{strategy:'priority',stickiness:'none',failover:true,environmentFallback:false}}));
  stage='credential';await env.POLICY_KV.put('credentials/rehearsal',JSON.stringify({enabled:true,secretSha256:v.credentialHash,policyId:'rehearsal',policyGeneration:'rehearsal-v1'}));
  stage='connection';await env.POLICY_KV.put('connections/openai',JSON.stringify({providerId:'openai',enabled:true,monthlyBudgetMicros:10000}));
  for(const id of ['primary','alternate'] as const){stage=id==='primary'?'grant_primary':'grant_alternate';await putGrantCredentials(env,'oauth/rehearsal/'+id,{provider:'openai',kind:'api_key',enabled:true,credential:upstreamKey});}
  stage='ready';await ctx.storage.transaction(async tx=>{const s=await tx.get<{phase:string}>('rehearsal');if(!s)throw Error('fixture_not_initialized');s.phase='ready';await tx.put('rehearsal',s);});
  stage='alarm';await ctx.storage.setAlarm(c.expiresAt);
  return Response.json({initialized:true,qualified:false});
 }catch(error){
  const category=fixtureSetupFailure(error);
  console.error(JSON.stringify({event:'native_rehearsal_setup_failed',stage,category}));
  return Response.json({error:{code:'synthetic_setup_failed'}},{status:500,headers:{[fixtureSetupStageHeader]:stage,[fixtureSetupErrorHeader]:category}});
 }
}
