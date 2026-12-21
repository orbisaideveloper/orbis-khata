import {PGlite} from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const db = new PGlite()
const run = (sql,params=[]) => db.query(sql,params)
const read = name => readFile(new URL('../'+name,import.meta.url),'utf8')
const sender='11111111-1111-7111-8111-111111111111', viewer='22222222-2222-7222-8222-222222222222'
const stranger='33333333-3333-7333-8333-333333333333'
const id='44444444-4444-4444-8444-444444444444', other='77777777-7777-4777-8777-777777777777'
const recipient='ORB-U-ABCDEFGH'
const scope={module:'lottery',company:'55555555-5555-4555-8555-555555555555',party:'66666666-6666-4666-8666-666666666666',companyName:'QA fixture',partyName:'Fixture seller'}
const outside={...scope,party:'88888888-8888-4888-8888-888888888888'}
const qaPatch={reset:true,scope,upsert:[],remove:[]}
const check = async (name, f) => {await f(); console.log('PASS '+name)}
async function act(actor, jwt=actor) {
  await run("select set_config('orbis.khata.qa_verified','single-link-v2',false),set_config('orbis.khata.qa_identity',$1,false),set_config('request.jwt.claim.sub',$2,false)",[actor,jwt])
}
const request = async (action, fields={}) =>
  (await run('select orbis_khata_qa.statement_relay_v2($1::jsonb) as r',[{id,action,...fields}])).rows[0].r
const snapshot = async () => (await run(`select
 (select jsonb_agg(to_jsonb(s) order by id) from orbis_khata.statement_links s) as links,
 (select jsonb_agg(to_jsonb(m) order by link_id) from orbis_khata.statement_mailbox m) as envelopes,
 (select jsonb_agg(to_jsonb(b) order by id) from public.khata_lottery_records b) as records,
 pg_get_functiondef('orbis_khata.statement_relay_v1(jsonb)'::regprocedure) as rpc`)).rows[0]
try {
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema auth; create schema orbis_khata; grant usage on schema orbis_khata to authenticated;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table orbis_khata.principals(orbis_identity_id uuid,ledger_owner_id uuid);
 create table orbis_khata.lottery_party_shares(id uuid primary key,owner_id uuid,organization_id text,party_id text,recipient_display_id text,recipient_identity_id uuid,status text,updated_at timestamptz default now());
 create table public.khata_lottery_records(owner_id uuid,model text,id text,value jsonb);`)
 for (const actor of [sender,viewer,stranger]) await run('insert into orbis_khata.principals values ($1,$1)',[actor])
 await db.exec(await read('supabase/migrations/20261121182053_customer_statement_relay.sql'))
 await db.exec(await read('supabase/migrations/20261206123000_customer_sharing_free_limit.sql'))
 await run("insert into public.khata_lottery_records values ($1,'sentinel','sentinel',$2)",[sender,{balance:205100}])
 await run("insert into orbis_khata.statement_links(id,owner_identity,recipient_display,recipient_identity,scope,status,revision,acknowledged) values($1,$3,$4,$5,$6,'accepted',5,5),($2,$3,$4,$5,$7,'accepted',7,6)",[id,other,sender,recipient,viewer,scope,outside])
 await run("insert into orbis_khata.statement_mailbox(link_id,revision,base,patch,expires_at) values($1,5,4,$3,now()+interval '1 hour'),($2,7,6,$4,now()-interval '1 hour')",[id,other,{...qaPatch,marker:'existing test delivery'},{...qaPatch,scope:outside,marker:'unrelated expired delivery'}])
 const before=await snapshot()
 await db.exec(await read('docs/review/khata-single-link-qa-private.sql'))
 await check('only new objects; existing mailbox, links, accounting row and RPC unchanged',async()=>{
   assert.deepEqual(await snapshot(),before)
   assert.equal((await run('select count(*)::int as n from orbis_khata_qa.statement_delivery')).rows[0].n,0)
   assert.equal((await run("select relrowsecurity as rls from pg_class where oid='orbis_khata_qa.statement_delivery'::regclass")).rows[0].rls,true)
 })
 await check('anon, authenticated and service role cannot access private QA table or execute RPC',async()=>{
   for (const r of ['anon','authenticated','service_role']) {
     const {rows:[rights]}=await run(`select has_schema_privilege($1,'orbis_khata_qa','usage') as schema,
       has_table_privilege($1,'orbis_khata_qa.statement_delivery','select,insert,update,delete') as tbl,
       has_function_privilege($1,'orbis_khata_qa.statement_relay_v2(jsonb)','execute') as fn`,[r])
     assert.deepEqual(rights,{schema:false,tbl:false,fn:false})
   }
 })
 await act(sender)
 await check('empty binding fails closed',()=>assert.rejects(request('list-scoped'),/SHARE_NOT_AVAILABLE/))
 const bind = 'insert into orbis_khata_qa.statement_delivery(link_id,sender_identity,recipient_identity,recipient_display,company_id,party_id) values($1,$2,$3,$4,$5,$6)'
 await run(bind,[id,sender,viewer,recipient,scope.company,scope.party])
 await check('a second binding is rejected',()=>assert.rejects(run(bind,[other,sender,viewer,recipient,scope.company,outside.party]),/duplicate key/))
 await check('provisioned but disabled binding fails closed',()=>assert.rejects(request('list-scoped'),/SHARE_NOT_AVAILABLE/))
 await run('update orbis_khata_qa.statement_delivery set enabled=true where link_id=$1',[id])
 await check('both identities and the existing accepted link are exact',async()=>{
   assert.equal((await request('list-scoped'))[0].revision,0)
   await assert.rejects(request('list-scoped',{id:other}),/SHARE_NOT_AVAILABLE/)
   await act(stranger);await assert.rejects(request('list-scoped'),/SHARE_NOT_AVAILABLE/)
   await act(sender,viewer);await assert.rejects(request('list-scoped'),/SHARE_ACCESS_DENIED/)
   await act(viewer);await assert.rejects(request('publish-scoped',{base:0,patch:qaPatch}),/SHARE_NOT_AVAILABLE/)
   await act(sender);await assert.rejects(request('pull-scoped'),/SHARE_NOT_AVAILABLE/)
 })
 await check('wrong scope, malformed payload, advancing before reset and stale revision are rejected',async()=>{
   await assert.rejects(request('publish-scoped',{base:0,patch:{...qaPatch,scope:outside}}),/SHARE_INPUT_INVALID/)
   await assert.rejects(request('publish-scoped',{base:0,patch:{...qaPatch,remove:undefined}}),/SHARE_INPUT_INVALID/)
   await assert.rejects(request('publish-scoped',{base:0,patch:{...qaPatch,reset:false}}),/SHARE_RESYNC_REQUIRED/)
   await assert.rejects(request('publish-scoped',{base:5,patch:qaPatch}),/SHARE_VERSION_CONFLICT/)
 })
 await check('only one matching delivery; pull, ACK, replay and resync work',async()=>{
   assert.deepEqual(await request('publish-scoped',{base:0,patch:qaPatch}),{revision:1})
   await assert.rejects(request('publish-scoped',{base:1,patch:qaPatch}),/SHARE_DELIVERY_PENDING/)
   await act(viewer)
   assert.deepEqual(await request('pull-scoped'),{revision:1,base:0,patch:qaPatch})
   await assert.rejects(request('ack-scoped',{revision:2}),/SHARE_ACK_INVALID/)
   assert.deepEqual(await request('ack-scoped',{revision:1}),{saved:true})
   assert.deepEqual(await request('ack-scoped',{revision:1}),{saved:true})
   assert.equal(await request('pull-scoped'),null)
   assert.deepEqual(await request('resync-scoped'),{saved:true})
   assert.equal((await request('list-scoped'))[0].resync,true)
 })
 await check('expiry and rollback fail closed without changing existing rows',async()=>{
   await act(sender)
   assert.deepEqual(await request('publish-scoped',{base:1,patch:qaPatch}),{revision:2})
   await run("update orbis_khata_qa.statement_delivery set expires_at=now()-interval '1 hour' where link_id=$1",[id])
   await act(viewer)
   assert.equal(await request('pull-scoped'),null)
   await assert.rejects(request('ack-scoped',{revision:2}),/SHARE_ACK_INVALID/)
   await run('update orbis_khata_qa.statement_delivery set enabled=false where link_id=$1',[id])
   await assert.rejects(request('list-scoped'),/SHARE_NOT_AVAILABLE/)
   assert.deepEqual(await snapshot(),before)
 })
 await check('consent revocation disables test route; no cross-table cascade',async()=>{
   await run('update orbis_khata_qa.statement_delivery set enabled=true where link_id=$1',[id])
   await run("update orbis_khata.statement_links set status='revoked' where id=$1",[id])
   await assert.rejects(request('pull-scoped'),/SHARE_NOT_AVAILABLE/)
   const now=await snapshot()
   assert.deepEqual(now.envelopes,before.envelopes)
   assert.deepEqual(now.records,before.records)
 })
} finally {await db.close()}
