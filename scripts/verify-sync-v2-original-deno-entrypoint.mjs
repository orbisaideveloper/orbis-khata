import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {verifyCompanyAndParty,verifyRecovery} from './sync-v2-edge-writer-fixture.mjs';
import {closeSyntheticPostgres} from './sync-v2-original-deno-postgres-shim.mjs';
async function verifyCompanySnapshotHttp(post,sql,actor,company,party) {
  for(const file of [
    '20261125_private_company_financial_capture.review.sql',
    '20261126_private_company_historical_snapshot.review.sql',
  ]) {
    const conn=await sql.reserve();
    try { await conn.unsafe(await Deno.readTextFile('supabase/review-candidates/'+file)); }
    finally { conn.release(); }
  }
  const epoch='original-deno-snapshot', registration='original-deno-phone';
  const credential=randomBytes(32).toString('hex');
  const digest=createHash('sha256').update(credential).digest('hex');
  const signature='sync_v2.read_trusted_company_snapshot(uuid,text,text,uuid,text,bigint,text,text,integer,integer)';
  const [acl]=await sql`select has_function_privilege('anon',${signature},'EXECUTE') as anon,
    has_function_privilege('authenticated',${signature},'EXECUTE') as authenticated,
    has_function_privilege('service_role',${signature},'EXECUTE') as service_role`;
  assert.deepEqual(acl,{anon:false,authenticated:false,service_role:false});
  await sql`insert into sync_v2.scope(actor_id,kind,scope_id,epoch,lifecycle)
    values(${actor},'company',${company},${epoch},'active')`;
  await sql`insert into sync_v2.registered_device(actor,registration,credential_sha256,client,primary_android,expires_at)
    values(${actor},${registration},${digest},'android',true,now()+interval '1 hour')`;
  await sql`insert into sync_v2.sync_entitlement values(${actor},'sync.single-primary',now()+interval '1 hour')`;
  await sql`insert into sync_v2.device_scope_grant values(${actor},${registration},'company',${company},${epoch},false)`;
  const input={action:'snapshot',company,epoch,registration,credential,limit:1,head:null,afterModel:null,afterKey:null};
  const read=(input,token='owner')=>post(token,'company-sync',input);
  const denied={status:403,body:{code:'SYNC_SCOPE_DENIED'}};
  assert.deepEqual(await read(input,'foreign'),denied);
  assert.deepEqual(await read({...input,epoch:'wrong-epoch'}),denied);
  assert.deepEqual(await read({...input,credential:'0'.repeat(64)}),denied);
  const first=await read(input);
  assert.equal(first.status,200);
  assert.equal(first.body.data.done,false);
  const page=first.body.data;
  const next={...input,head:page.highWater,afterModel:page.nextModel,afterKey:page.nextKey};
  const second=await read(next);
  assert.equal(second.status,200);
  assert.deepEqual(await read(next),second);
  assert.deepEqual(await read({...next,afterKey:'[]'}),
    {status:400,body:{code:'SYNC_COMMAND_INVALID'}});
  const write={table:'khata_parties',row:{id:randomUUID(),name:'After snapshot',company_id:company,kind:'both'}};
  assert.equal((await post('owner','create',write)).status,200);
  assert.deepEqual(await read(next),{status:409,body:{code:'SYNC_COMPANY_SNAPSHOT_STALE'}});
  const restored=await read({...input,limit:100});
  assert.equal(restored.status,200);
  assert.equal(restored.body.data.done,true);
  assert(BigInt(restored.body.data.highWater)>BigInt(page.highWater));
  const parties=restored.body.data.rows.filter(row=>row.model==='khata_parties').map(row=>JSON.parse(row.projectionJson).id);
  assert.deepEqual(new Set(parties),new Set([party,write.row.id]));
  const id=randomUUID(), operationId=randomUUID();
  const command={protocolVersion:2,schemaVersion:1,actorId:actor,deviceRegistrationId:registration,
    scope:{kind:'company',id:company,epoch},commandType:'khata-post',operationId,entityId:id,
    baseRevision:null,dependsOn:[],children:{},createdAt:'2026-11-24T00:00:00Z',clientSequence:'1',
    payload:{id,company,party,kind:'receipt',date:'2026-10-30',amount:'125',method:'cash',
      reference:'',note:'HTTP voucher retry fixture',reverses:null}};
  const writeVoucher=(command,token='owner')=>post(token,'company-sync',{action:'post-voucher',credential,command});
  assert.deepEqual(await writeVoucher(command),denied);
  assert.deepEqual(await writeVoucher(command,'foreign'),denied);
  assert.equal((await sql`select id from public.khata_vouchers where id=${id}`).length,0);
  await sql`update sync_v2.device_scope_grant set can_write=true
    where actor=${actor} and registration=${registration} and kind='company' and scope_id=${company} and epoch=${epoch}`;
  const [posted,retry]=await Promise.all([writeVoucher(command),writeVoucher(command)]);
  assert.equal(posted.status,200);
  assert.deepEqual(retry,posted);
  assert.deepEqual(await writeVoucher({...command,payload:{...command.payload,amount:'126'}}),
    {status:409,body:{code:'SYNC_OPERATION_DIGEST_MISMATCH'}});
  const [effect]=await sql`select
    (select count(*)::int from sync_v2.receipt where operation_id=${operationId}) as receipts,
    (select count(*)::int from sync_v2.voucher_event where voucher_id=${id}) as voucher_events,
    (select sum(amount_minor)::text from public.khata_vouchers where id=${id}) as amount`;
  assert.deepEqual(effect,{receipts:1,voucher_events:1,amount:'125'});
  const feed=await read({action:'feed',company,epoch,registration,credential,cursor:restored.body.data.highWater,limit:100});
  assert.equal(feed.status,200);
  assert(feed.body.data.groups.some(group=>group.events.some(event=>event.change.some(change=>change.entityId===id))));
  await sql`update sync_v2.registered_device set revoked_at=now() where actor=${actor} and registration=${registration}`;
  assert.deepEqual(await read(input),denied);
  assert.deepEqual(await writeVoucher(command),denied);
  console.log('PASS original Deno HTTP: authorized Khata snapshot, exact historical and new IDs, paging, stale restart, exact one-voucher/receipt/feed on concurrent retry and revoked/wrong-scope denial');
}

export async function verifyOriginalDenoEdge(sql) {
  assert.equal(typeof Deno?.serve,'function');
  const source=await Deno.readTextFile('supabase/functions/orbis-khata-data/index.ts');
  assert(source.includes('Deno.serve(handler);'),'ORIGINAL_ENTRYPOINT_CHANGED');
  assert(source.includes("const ref = 'gqyaxsczlmvppxuoqbox'"),'DATABASE_HOST_PIN_CHANGED');
  Deno.env.set('KHATA_DATABASE_URL','postgres://synthetic:synthetic@db.gqyaxsczlmvppxuoqbox.supabase.co/postgres');
  Deno.env.set('ORBIS_CUSTOMER_API_URL','https://auth.example.invalid');
  Deno.env.set('KHATA_COMPANY_SYNC_V2','enabled');
  Deno.env.set('KHATA_COMPANY_SYNC_V2_VOUCHER_WRITE','enabled');
  Deno.env.set('KHATA_DRIVE_RECOVERY_WRAP_KEY','ab'.repeat(32));
  const actors={owner:'44444444-4444-7444-8444-444444444444',
    foreign:'55555555-5555-7555-8555-555555555555'};
  const nativeFetch=globalThis.fetch;
  const nativeServe=Deno.serve;
  let server;
  const centralCalls=[];
  const stop=new AbortController();
  try {
    globalThis.fetch=async(input,init)=>{
      if(String(input)==='https://auth.example.invalid/api/v1/customer/session'){
        const token=new Headers(init?.headers).get('authorization')?.replace(/^Bearer /,'');
        centralCalls.push(token);
        if(token==='revoked')return new Response(null,{status:403});
        if(token==='unavailable')return new Response(null,{status:503});
        if(token==='malformed-principal')return Response.json({version:'orbis.customer.v1',
          customer:{orbisIdentityId:'invalid',displayId:'ORB-U-23456789'}});
        const actor=Object.hasOwn(actors,token)?actors[token]:undefined;
        return actor ? Response.json({version:'orbis.customer.v1',customer:{
          orbisIdentityId:actor,displayId:'ORB-U-23456789'}}) : new Response(null,{status:401});
      }
      return nativeFetch(input,init);
    };
    Deno.serve=(handler)=>{
      server=nativeServe({hostname:'127.0.0.1',port:0,onListen(){},signal:stop.signal},handler);
      return server;
    };
    await import('../supabase/functions/orbis-khata-data/index.ts');
    assert(server?.addr?.port>0,'ORIGINAL_MODULE_NATIVE_HTTP_NOT_STARTED');
    const post=async(token,operation,input,version='orbis.khata.data.v1')=>{
      const response=await fetch('http://127.0.0.1:'+server.addr.port+'/',{
        method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
        body:JSON.stringify({version,operation,input})
      });
      return {status:response.status,body:await response.json()};
    };
    const rejectedId=randomUUID();
    const create={table:'khata_companies',row:{id:rejectedId,name:'Rejected Deno test company'}};
    const invalid={status:400,body:{code:'KHATA_INPUT_INVALID'}};
    assert.deepEqual(await post('owner','create',create,'orbis.khata.data.v0'),invalid);
    assert.deepEqual(await post('owner','create',null),invalid);
    assert.equal(centralCalls.length,0,'INVALID_ENVELOPE_CONTACTED_CENTRAL');
    const loginRequired={status:401,body:{code:'KHATA_LOGIN_REQUIRED'}};
    assert.deepEqual(await post('expired','create',create),loginRequired);
    assert.deepEqual(await post('revoked','create',create),loginRequired);
    const unavailable={status:503,body:{code:'KHATA_DATA_UNAVAILABLE'}};
    assert.deepEqual(await post('unavailable','create',create),unavailable);
    assert.deepEqual(await post('malformed-principal','create',create),unavailable);
    assert.deepEqual(centralCalls,['expired','revoked','unavailable','malformed-principal']);
    assert.equal((await sql`select id from public.khata_companies where id=${rejectedId}`).length,0);
    assert.equal((await sql`select company_id from public.khata_warehouses where company_id=${rejectedId}`).length,0);
    console.log('PASS original Deno HTTP: invalid envelope, expired/revoked sessions, Central outage and malformed principal leave no domain rows');
    let companyFixture;
    await verifyCompanyAndParty(post,sql,async ids=>{companyFixture=ids;});
    await verifyRecovery(post,sql,undefined,{preexisting:true});
    await verifyCompanySnapshotHttp(post,sql,actors.owner,companyFixture.company,companyFixture.party);
    console.log('EXECUTED_SUPPLEMENTAL_CASE '+JSON.stringify({
      id:'original-edge-native-deno-module-import',outcome:'PASS',
      observed:'Original TypeScript Edge module imported using Deno ESM, native HTTP, real disposable PostgreSQL, synthetic Central, test-only npm postgres import map'
    }));
  } finally {
    // Force-close only the disposable localhost test listener; a graceful
    // shutdown may wait indefinitely for keep-alive HTTP connections.
    stop.abort();
    console.log('ORIGINAL_DENO_HTTP_ABORT_REQUESTED');
    try {
      if(server)await Promise.race([
        server.finished.catch(error=>{if(!stop.signal.aborted)throw error;}),
        new Promise((_,reject)=>setTimeout(()=>reject(Error('ORIGINAL_DENO_HTTP_CLEANUP_TIMEOUT')),5000)),
      ]);
    } finally {
      // The genuine imported Edge module creates an additional postgres.js
      // pool outside the catalog runner. Leaving it alive prevented CI exit.
      await closeSyntheticPostgres();
      Deno.serve=nativeServe;globalThis.fetch=nativeFetch;
      console.log('ORIGINAL_DENO_INTEGRATION_CLEANUP_COMPLETE');
    }
  }
}
