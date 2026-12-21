import {PGlite} from '@electric-sql/pglite'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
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
