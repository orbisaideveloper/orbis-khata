import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { verifyRelayLimit } from './web-e2e/relay-limit-cases.mjs'
const db=new PGlite()
const owner='11111111-1111-7111-8111-111111111111',viewer='22222222-2222-7222-8222-222222222222',other='33333333-3333-7333-8333-333333333333'
const id='44444444-4444-4444-8444-444444444444'
const scope={module:'khata',company:'55555555-5555-4555-8555-555555555555',party:'66666666-6666-4666-8666-666666666666',companyName:'Synthetic books',partyName:'Synthetic party'}
const patch={reset:true,scope,upsert:[],remove:[]}
try {
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema orbis_khata;grant usage on schema orbis_khata to authenticated;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table orbis_khata.principals(orbis_identity_id uuid,ledger_owner_id uuid);`)
 for(const actor of [owner,viewer,other]) await db.query('insert into orbis_khata.principals values($1,$1)',[actor])
 await db.exec(`create table orbis_khata.lottery_party_shares(id uuid primary key,owner_id uuid,organization_id text,party_id text,recipient_display_id text,recipient_identity_id uuid,status text,updated_at timestamptz default now());
 create table public.khata_lottery_records(owner_id uuid,model text,id text,value jsonb);`)
 const legacy='99999999-9999-4999-8999-999999999999'
 await db.query('insert into public.khata_lottery_records values($1,\'foundationAccountingOrganization\',$2,$3),($1,\'foundationAccountingParty\',$4,$5)',[owner,scope.company,{name:'Legacy books',status:'ACTIVE'},scope.party,{name:'Legacy party',organizationId:scope.company}])
 await db.query('insert into orbis_khata.lottery_party_shares(id,owner_id,organization_id,party_id,recipient_display_id,status) values($1,$2,$3,$4,\'ORB-U-ABCDEFGH\',\'pending\')',[legacy,owner,scope.company,scope.party])
 const file=(await readdir('supabase/migrations')).find(name=>name.endsWith('_customer_statement_relay.sql'))
 await db.exec(await readFile('supabase/migrations/'+file,'utf8'))
 async function as(actor,display) {
  await db.query("select set_config('orbis.khata.gateway_verified','v1',false),set_config('orbis.khata.identity',$1,false),set_config('orbis.khata.qa_verified','single-link-v1',false),set_config('orbis.khata.qa_identity',$1,false),set_config('request.jwt.claim.sub',$1,false),set_config('orbis.khata.display_id',$2,false)",[actor,display])
 }
 const rpc=async command=>(await db.query('select orbis_khata.statement_relay_v1($1) as r',[command])).rows[0].r
 await db.exec(await readFile('supabase/migrations/20261206123000_customer_sharing_free_limit.sql','utf8'))
 await as(viewer,'ORB-U-ABCDEFGH')
 assert.equal((await rpc({action:'list'})).find(row=>row.id===legacy).module,'lottery')
 await rpc({action:'accept',id:legacy})
 assert.equal((await db.query('select status from orbis_khata.lottery_party_shares where id=$1',[legacy])).rows[0].status,'accepted')
 await db.query('update orbis_khata.lottery_party_shares set status=\'revoked\' where id=$1',[legacy])
 assert.equal((await rpc({action:'list'})).find(row=>row.id===legacy).status,'revoked')
 await as(owner,'ORB-U-23456789')
 await rpc({action:'invite',id,scope,recipient:'ORB-U-ABCDEFGH'})
 assert.equal((await rpc({action:'invite',id:'88888888-8888-4888-8888-888888888888',scope,recipient:'ORB-U-ABCDEFGH'})).id,id,'Lost invitation response remains idempotent by exact scope')
 await rpc({action:'invite',id,scope,recipient:'ORB-U-ABCDEFGH'})
 await assert.rejects(rpc({action:'publish',id,base:0,patch}),/SHARE_NOT_AVAILABLE/)
 await as(other,'ORB-U-BCDEFGHJ')
 assert.deepEqual(await rpc({action:'list'}),[])
 for(const action of ['accept','pull','resync','revoke','ack']) await assert.rejects(rpc({action,id,revision:1}),/SHARE_NOT_AVAILABLE/)
 await as(viewer,'ORB-U-ABCDEFGH');await rpc({action:'accept',id})
 await as(owner,'ORB-U-23456789')
 await assert.rejects(rpc({action:'publish',id,base:0,patch:{...patch,scope:{...scope,party:'foreign'}}}),/SHARE_INPUT_INVALID/)
 assert.equal((await rpc({action:'publish',id,base:0,patch})).revision,1)
 await assert.rejects(rpc({action:'publish',id,base:1,patch}),/SHARE_DELIVERY_PENDING/)
 await as(viewer,'ORB-U-ABCDEFGH')
 assert.equal((await rpc({action:'pull',id})).revision,1)
 assert.equal((await db.query('select count(*) as n from orbis_khata.statement_mailbox')).rows[0].n,1,'Read is NOT an ACK')
 await rpc({action:'ack',id,revision:1});await rpc({action:'ack',id,revision:1})
 assert.equal(await rpc({action:'pull',id}),null)
 await rpc({action:'resync',id})
 await as(owner,'ORB-U-23456789')
 await assert.rejects(rpc({action:'publish',id,base:0,patch}),/SHARE_VERSION_CONFLICT/)
 await rpc({action:'publish',id,base:1,patch})
 await as(viewer,'ORB-U-ABCDEFGH');await rpc({action:'ack',id,revision:1})
 assert.equal((await rpc({action:'pull',id})).revision,2,'Late ACK cannot erase a newer delivery')
 await assert.rejects(rpc({action:'ack',id,revision:3}),/SHARE_ACK_INVALID/)
 await db.exec("update orbis_khata.statement_mailbox set expires_at=now()-interval '1 second'")
 await rpc({action:'list'});assert.equal(await rpc({action:'pull',id}),null)
 assert.equal((await rpc({action:'list'})).find(row=>row.id===id).resync,true)
 await as(owner,'ORB-U-23456789');await rpc({action:'publish',id,base:2,patch})
 await as(viewer,'ORB-U-ABCDEFGH');await rpc({action:'revoke',id})
 await assert.rejects(rpc({action:'pull',id}),/SHARE_NOT_AVAILABLE/)
 assert.equal((await db.query('select count(*) as n from orbis_khata.statement_mailbox')).rows[0].n,0)
 const richId='66bb6666-6666-4666-8666-666666666666'
 const richScope={...scope,module:'lottery'}
 const richPatch={reset:true,scope:richScope,remove:[],upsert:[
  {id:'sale-fixture',date:'2026-12-15',reference:'B1',kind:'POSTED',account:'receivable',amount:'52650',value:'52650',
   lotteryDetail:{bill:{quantity:'100',returned:'40',gross:'60000',commission:'7500',tds:'150'}}},
  {id:'receipt-one',date:'2026-12-15',reference:'P1',kind:'payment',account:'receivable',amount:'-20000',value:'20000',
   lotteryDetail:{payment:{cashPaise:'10000',bankPaise:'10000'}}},
  {id:'receipt-two',date:'2026-12-15',reference:'P2',kind:'payment',account:'receivable',amount:'-30000',value:'30000',
   lotteryDetail:{payment:{pwtPaise:'30000'}}},
 ]}
 await as(owner,'ORB-U-23456789')
 await rpc({action:'invite',id:richId,scope:richScope,recipient:'ORB-U-ABCDEFGH'})
 await as(viewer,'ORB-U-ABCDEFGH');await rpc({action:'accept',id:richId})
 await as(owner,'ORB-U-23456789');assert.equal((await rpc({action:'publish',id:richId,base:0,patch:richPatch})).revision,1)
 await as(other,'ORB-U-BCDEFGHJ');await assert.rejects(rpc({action:'pull',id:richId}),/SHARE_NOT_AVAILABLE/)
 await as(viewer,'ORB-U-ABCDEFGH')
 assert.deepEqual((await rpc({action:'pull',id:richId})).patch,richPatch,'Rich scoped JSON is stored intact under the existing schema')
 await rpc({action:'ack',id:richId,revision:1})
 assert.equal(await rpc({action:'pull',id:richId}),null)
 await rpc({action:'revoke',id:richId})
 for(const role of ['anon','authenticated']) {
  await db.exec('set role '+role)
  await assert.rejects(db.query('select * from orbis_khata.statement_mailbox'),/permission denied/)
  await db.exec('reset role')
 }
 await as(owner,'ORB-U-23456789')
 await rpc({action:'invite',id:crypto.randomUUID(),scope,recipient:'ORB-U-ABCDEFGH'})
 await verifyRelayLimit(rpc,scope,'ORB-U-ABCDEFGH')
 const selected='aa111111-1111-4111-8111-111111111111'
 const unrelated='bb222222-2222-4222-8222-222222222222'
 const qaScope={...scope,module:'lottery',party:'cc333333-3333-4333-8333-333333333333'}
 const otherScope={...qaScope,party:'dd444444-4444-4444-8444-444444444444'}
 const qaPatch={reset:true,scope:qaScope,upsert:[],remove:[]}
 await db.query(
  "insert into orbis_khata.statement_links(id,owner_identity,recipient_identity,recipient_display,scope,status,revision) values($1,$3,$4,$5,$6,'accepted',1),($2,$3,$4,$5,$7,'accepted',1)",
  [selected,unrelated,owner,viewer,'ORB-U-ABCDEFGH',qaScope,otherScope])
 await db.query(
  "insert into orbis_khata.statement_mailbox(link_id,revision,base,patch,expires_at) values($1,1,0,$3,now()-interval '1 hour'),($2,1,0,$4,now()-interval '1 hour')",
  [selected,unrelated,qaPatch,{...qaPatch,scope:otherScope}])
 const snapshot=async link=>(await db.query(
  'select to_jsonb(s) as link, to_jsonb(m) as envelope from orbis_khata.statement_links s left join orbis_khata.statement_mailbox m on s.id=m.link_id where s.id=$1',[link])).rows[0]
 const before=await snapshot(unrelated)
 // An upgraded client wired only to a legacy database must fail without committing its maintenance.
 await assert.rejects(rpc({action:'list-scoped',id:selected}),/SHARE_NOT_AVAILABLE|SHARE_INPUT_INVALID/)
 await assert.rejects(rpc({action:'publish-scoped',id:selected,base:1,patch:qaPatch}),/SHARE_NOT_AVAILABLE|SHARE_INPUT_INVALID/)
 assert.deepEqual(await snapshot(unrelated),before,'Legacy RPC rejection rolls back opportunistic expiry')
 const baselineDefinition=async()=>(await db.query("select pg_get_functiondef('orbis_khata.statement_relay_v1(jsonb)'::regprocedure) as source")).rows[0].source
 const livePath=await baselineDefinition()
 const qa=async command=>(await db.query('select orbis_khata.statement_qa_relay_v1($1) as r',[command])).rows[0].r
 await db.exec(await readFile('docs/review/retired/khata-single-link-qa.sql','utf8'))
 await assert.rejects(qa({action:'list-scoped',id:selected}),/SHARE_NOT_AVAILABLE/,'No QA binding by default')
 await db.query('insert into orbis_khata.statement_qa_binding(link_id,sender_identity,recipient_identity,recipient_display,company_id,party_id) values($1,$2,$3,$4,$5,$6)',
  [selected,owner,viewer,'ORB-U-ABCDEFGH',qaScope.company,qaScope.party])
 await db.exec('set role authenticated')
 await assert.rejects(db.query('select * from orbis_khata.statement_qa_binding'),/permission denied/)
 await assert.rejects(qa({action:'list-scoped',id:selected}),/permission denied/)
 await db.exec('reset role')
 const list=await qa({action:'list-scoped',id:selected})
 assert.deepEqual(list.map(x=>x.id),[selected])
 assert.equal(list[0].resync,true)
 await assert.rejects(qa({action:'list-scoped',id:unrelated}),/SHARE_NOT_AVAILABLE/)
 await assert.rejects(qa({action:'publish-scoped',id:unrelated,base:1,patch:{...qaPatch,scope:otherScope}}),/SHARE_NOT_AVAILABLE/)
 await assert.rejects(qa({action:'publish-scoped',id:selected,base:1,patch:{...qaPatch,scope:otherScope}}),/SHARE_INPUT_INVALID/)
 await assert.rejects(qa({action:'publish-scoped',id:selected,base:1,patch:{...qaPatch,reset:false}}),/SHARE_RESYNC_REQUIRED/)
 assert.equal((await qa({action:'publish-scoped',id:selected,base:1,patch:qaPatch})).revision,2)
 await assert.rejects(qa({action:'publish-scoped',id:selected,base:1,patch:qaPatch}),/SHARE_VERSION_CONFLICT/)
 await as(other,'ORB-U-BCDEFGHJ')
 await assert.rejects(qa({action:'list-scoped',id:selected}),/SHARE_NOT_AVAILABLE/)
 await assert.rejects(qa({action:'pull-scoped',id:selected}),/SHARE_NOT_AVAILABLE/)
 await as(viewer,'ORB-U-ABCDEFGH')
 assert.deepEqual((await qa({action:'list-scoped',id:selected})).map(link=>[link.id,link.outgoing]),[[selected,false]])
 await assert.rejects(qa({action:'list-scoped',id:unrelated}),/SHARE_NOT_AVAILABLE/)
 await assert.rejects(qa({action:'pull-scoped',id:unrelated}),/SHARE_NOT_AVAILABLE/)
 await assert.rejects(qa({action:'publish-scoped',id:selected,base:2,patch:qaPatch}),/SHARE_NOT_AVAILABLE/)
 assert.equal((await qa({action:'pull-scoped',id:selected})).revision,2)
 await qa({action:'ack-scoped',id:selected,revision:2});await qa({action:'ack-scoped',id:selected,revision:2})
 assert.equal(await qa({action:'pull-scoped',id:selected}),null)
 assert.deepEqual(await snapshot(unrelated),before,'List, publish, pull and repeated ACK never modify the unrelated expired link')
 await db.query('delete from orbis_khata.statement_qa_binding')
 await as(owner,'ORB-U-23456789')
 await assert.rejects(qa({action:'publish-scoped',id:selected,base:2,patch:qaPatch}),/SHARE_NOT_AVAILABLE/)
 assert.equal(await baselineDefinition(),livePath,'The dedicated candidate did not replace the ordinary relay')
 console.log('PASS reviewed QA SQL: same-link-only list/publish, recipient pull/ACK, unchanged unrelated expiry, legacy rollback and binding removal')
 if(process.env.KHATA_RELAY_EVIDENCE_FILE) {
  await writeFile(process.env.KHATA_RELAY_EVIDENCE_FILE,JSON.stringify({id:'DB-RELAY-01',passed:true})+'\n')
 }
 console.log('PASS DB-RELAY-01: 19/20/21 recipient limit, retry, same recipient different scope and released reservation')
 console.log('PASS statement relay: exact recipient, consent, scope, CAS, pending backpressure, save/ACK boundary, replay, stale ACK, resync, expiry, revoke, RLS')
} finally {await db.close()}
