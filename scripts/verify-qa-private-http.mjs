import {PGlite} from '@electric-sql/pglite'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {inferType,types as pgTypes} from '../node_modules/postgres/src/types.js'
import {createQaStatementEndpoint} from '../src/customer-view/relay/qa-endpoint.ts'
import {performBoundQaStatement} from '../src/customer-view/relay/qa-rpc-adapter.ts'

const db=new PGlite()
const query=(text,params=[])=>db.query(text,params)
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8')
const sender='11111111-1111-7111-8111-111111111111', viewer='22222222-2222-7222-8222-222222222222'
const outsider='33333333-3333-7333-8333-333333333333'
const id='44444444-4444-4444-8444-444444444444', foreign='77777777-7777-4777-8777-777777777777'
const recipient='ORB-U-ABCDEFGH'
const scope={module:'lottery',company:'55555555-5555-4555-8555-555555555555',party:'66666666-6666-4666-8666-666666666666',companyName:'Fixture',partyName:'Test Seller'}
const patch={scope,reset:true,upsert:[],remove:[]}
const tokens={sender,viewer,outsider}
let sqlTransactions=0
const handle=createQaStatementEndpoint({
 verify:async token=>tokens[token] ? {orbisIdentityId:tokens[token],displayId:recipient}:null,
 perform: (principal,input)=>db.transaction(async tx=>{
  sqlTransactions++
  return performBoundQaStatement(async (sql,params)=>(await tx.query(sql,params??[])).rows,principal.orbisIdentityId,input)
 }),
})
async function act(token,action,p={}, options={}) {
 const req=new Request('https://fixture.invalid/functions/v1/'+(options.route??'orbis-khata-test-relay')+'/customer-relay',{
  method:'POST', headers:{authorization:'Bearer '+token,origin:options.origin??'https://localhost'},
  body:JSON.stringify({version:'orbis.khata.data.v1',operation:'customer-relay',input:{id,action,...p}}),
 })
 const res=await handle(req)
 return {status:res.status,data:res.status===404?null:await res.json()}
}
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create schema orbis_khata;
 create function auth.uid() returns uuid language sql as $uid$select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$uid$;
 create table orbis_khata.principals(orbis_identity_id uuid,ledger_owner_id uuid);`)
 for(const principal of [sender,viewer,outsider]) await query('insert into orbis_khata.principals values($1,$1)',[principal])
 await db.exec(await read('supabase/migrations/20261121182053_customer_statement_relay.sql'))
 await db.exec(await read('docs/review/khata-single-link-qa-private.sql'))
 await query("insert into orbis_khata.statement_links(id,owner_identity,recipient_display,recipient_identity,scope,status,revision,acknowledged) values($1,$3,$4,$5,$6,'accepted',5,5),($2,$3,$4,$5,$7,'accepted',8,7)",[id,foreign,sender,recipient,viewer,scope,{...scope,party:'88888888-8888-4888-8888-888888888888'}])
 await query("insert into orbis_khata.statement_mailbox(link_id,revision,base,patch) values($1,8,7,$2)",[foreign,{...patch,original:true}])
 const state=async()=> (await query("select (select jsonb_agg(to_jsonb(x) order by id) from orbis_khata.statement_links x) links,(select jsonb_agg(to_jsonb(m) order by link_id) from orbis_khata.statement_mailbox m) mailbox")).rows[0]
 const before=await state()
 assert.equal((await act('sender','list-scoped',{}, {route:'orbis-khata-data'})).status,404)
 assert.equal((await act('sender','list-scoped',{}, {origin:'https://other.invalid'})).status,403)
 assert.equal((await act('unknown','list-scoped')).status,401)
 assert.equal((await act('sender','list')).status,400)
 assert.equal(sqlTransactions,0)
 console.log('PASS HTTP auth, origin, legacy URL and generic command rejected before SQL')
 assert.equal((await act('sender','list-scoped')).status,403)
 await query('insert into orbis_khata_qa.statement_delivery(link_id,sender_identity,recipient_identity,recipient_display,company_id,party_id) values($1,$2,$3,$4,$5,$6)',[id,sender,viewer,recipient,scope.company,scope.party])
 assert.equal((await act('sender','list-scoped')).status,403)
 await query('update orbis_khata_qa.statement_delivery set enabled=true where link_id=$1',[id])
 assert.equal((await act('outsider','list-scoped')).status,403)
 assert.equal((await act('sender','list-scoped',{id:foreign})).status,403)
 // Reproduce the exact v9 driver binding failure using the pinned postgres.js
 // serializer plus real PostgreSQL parameter inference in disposable PGlite.
 // postgres.js Bind uses the server's ParameterDescription OID when inferType is zero.
 const input={action:'list-scoped',id};const encoded=JSON.stringify(input)
 assert.equal(inferType(encoded),0)
 const driverSource=await read('node_modules/postgres/src/connection.js')
 assert.match(driverSource,/query\.statement\.types\[i\] = x\.readUInt32BE/)
 assert.match(driverSource,/options\.serializers\[type\]\(x\)/)
 await db.exec("prepare oqe_legacy_wire as select jsonb_typeof($1::jsonb),($1::jsonb)->>'id'; prepare oqe_fixed_wire as select jsonb_typeof($1::text::jsonb),($1::text::jsonb)->>'id';")
 const typed=(await query("select name, parameter_types::text as types from pg_prepared_statements where name in ('oqe_legacy_wire','oqe_fixed_wire') order by name")).rows
 assert.deepEqual(typed,[{name:'oqe_fixed_wire',types:'{text}'},{name:'oqe_legacy_wire',types:'{jsonb}'}])
 const doubleEncoded=pgTypes.json.serialize(encoded)
 assert.equal(JSON.parse(doubleEncoded),encoded)
 assert.deepEqual((await query("select jsonb_typeof($1::text::jsonb) as kind,($1::text::jsonb)->>'id' as id",[doubleEncoded])).rows,[{kind:'string',id:null}])
 await assert.rejects(db.transaction(async tx=>{
   await tx.query("select set_config('orbis.khata.qa_verified','single-link-v2',true),set_config('orbis.khata.qa_identity',$1,true),set_config('request.jwt.claims',$2,true)",[sender,JSON.stringify({sub:sender,role:'authenticated'})])
   await tx.query('select orbis_khata_qa.statement_relay_v2($1::text::jsonb)',[doubleEncoded])
 }),/SHARE_NOT_AVAILABLE/)
 assert.deepEqual((await query("select jsonb_typeof($1::text::jsonb) as kind,($1::text::jsonb)->>'id' as id",[pgTypes.string.serialize(encoded)])).rows,[{kind:'object',id}])
 console.log('PASS exact v9 JSON double-serialization reproduction (P0001 SHARE_NOT_AVAILABLE); text binding preserves object id')
 const discovery='00000000-0000-4000-8000-000000000001'
 assert.equal((await act('sender','list-scoped',{id:discovery})).data.data[0].id,id)
 assert.equal((await act('outsider','list-scoped',{id:discovery})).status,403)
 assert.equal((await act('viewer','pull-scoped',{id:discovery})).status,403)
 assert.equal((await act('sender','list-scoped')).data.data[0].revision,0)
 console.log('PASS empty, disabled, foreign link and wrong identity rejected; exact link returned')
 assert.deepEqual(await act('sender','publish-scoped',{base:0,patch}),{status:200,data:{data:{revision:1}}})
 assert.deepEqual(await act('viewer','pull-scoped',{detailVersion:2}),{status:200,data:{data:{revision:1,base:0,patch}}})
 assert.deepEqual(await act('viewer','ack-scoped',{revision:1}),{status:200,data:{data:{saved:true}}})
 assert.deepEqual(await act('viewer','pull-scoped'),{status:200,data:{data:null}})
 assert.deepEqual(await state(),before)
 console.log('PASS dedicated HTTP publish, pull, ACK; original statement state unchanged')
 await query('update orbis_khata_qa.statement_delivery set enabled=false where link_id=$1',[id])
 assert.equal((await act('viewer','pull-scoped')).status,403)
 assert.deepEqual(await state(),before)
 console.log('PASS rollback disables only QA delivery')
}finally{await db.close()}
