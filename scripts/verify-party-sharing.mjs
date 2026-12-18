// Disposable PostgreSQL only. No production connection or customer records.
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {runLottery} from '../src/lottery/service.ts';
import {partySharingDatabaseCommand} from '../src/customer-view/party-sharing-gateway.ts';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const owner='11111111-1111-4111-8111-111111111111',actor='11111111-1111-7111-8111-111111111111',viewer='22222222-2222-7222-8222-222222222222',stranger='33333333-3333-7333-8333-333333333333';
const org='44444444-4444-4444-8444-444444444444',party='55555555-5555-4555-8555-555555555555',id='66666666-6666-4666-8666-666666666666';
await db.exec(`create role anon;create role authenticated;create schema auth;create schema orbis_khata;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table orbis_khata.ledger_owners(id uuid primary key);
create table orbis_khata.principals(orbis_identity_id uuid primary key,ledger_owner_id uuid references orbis_khata.ledger_owners(id));
create table public.khata_write_controls(singleton boolean primary key,enabled boolean);insert into public.khata_write_controls values(true,true);`);
for(const [a,o] of [[actor,owner],[viewer,viewer],[stranger,stranger]]){await db.query('insert into orbis_khata.ledger_owners values($1)',[o]);await db.query('insert into orbis_khata.principals values($1,$2)',[a,o]);}
await db.exec(await readFile('supabase/migrations/20261030031036_independent_lottery.sql','utf8'));
await db.exec(await readFile('supabase/migrations/20261031075245_lottery_row_storage.sql','utf8'));
await db.query('insert into khata_lottery_state(owner_id,state,version) values($1,$2,0)',[owner,{}]);
const records=[['foundationAccountingOrganization',org,{id:org,name:'Source',status:'ACTIVE'}],['foundationAccountingParty',party,{id:party,name:'Party',organizationId:org,partyType:'SELLER',status:'ACTIVE'}],['foundationAccountingParty','unrelated',{id:'unrelated',name:'Private',organizationId:'other-org',partyType:'SELLER'}]];
for(const [model,key,value] of records)await db.query('insert into khata_lottery_records(owner_id,model,id,value) values($1,$2,$3,$4)',[owner,model,key,value]);
// Imported workspaces can reuse organization and party IDs under a different owner.
await db.query('insert into khata_lottery_state(owner_id,state,version) values($1,$2,0)',[stranger,{}]);
for (const [model,key,value] of records.slice(0,2)) {
 await db.query('insert into khata_lottery_records(owner_id,model,id,value) values($1,$2,$3,$4)',[stranger,model,key,{...value,name:'Foreign owner data'}]);
}
const fingerprint=async()=>JSON.stringify((await db.query(`select owner_id,model,id,value from khata_lottery_records where model<>'foundationLotteryAuditEvent' order by model,id,owner_id`)).rows);
const before=await fingerprint();
const files=await readdir('supabase/migrations');
await db.exec(await readFile('supabase/migrations/'+files.find(file=>file.endsWith('_lottery_party_sharing.sql')),'utf8'));
async function config(a,o,display){await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('orbis.khata.identity',$2,false),set_config('orbis.khata.display_id',$3,false),set_config('orbis.khata.gateway_verified','v1',false)",[o,a,display]);}
await db.exec(await readFile('docs/master-party-links.review.sql','utf8'));
const rpc=async p=>(await db.query('select orbis_khata.party_sharing_v1($1::jsonb) result',[JSON.stringify(p)])).rows[0].result;
await config(actor,owner,'ORB-U-23456789');
assert.equal((await rpc({action:'choices'})).length,1);
const recent = partySharingDatabaseCommand({action:'recent-statement',id,organization:'foreign-org',party:'foreign-party'});
assert.deepEqual(recent,{action:'statement',id,from:'0001-01-01',to:'9999-12-31',offset:0});
const invitation={action:'invite',id,organization:org,party,recipient:'ORB-U-ABCDEFGH'};
await assert.rejects(rpc({...invitation,party:'foreign'}),/SHARE_NOT_AVAILABLE/);
await rpc(invitation);await rpc(invitation);
assert.equal((await rpc({action:'list'}))[0].outgoing,true);
assert.equal((await rpc({action:'list'}))[0].partyId,party);assert.equal((await rpc({action:'list'}))[0].organizationId,org);
await assert.rejects(rpc({...invitation,recipient:'ORB-U-BCDEFGHJ'}),/IDEMPOTENCY_CONFLICT/);
await assert.rejects(rpc({action:'statement',id}),/SHARE_NOT_AVAILABLE/);
await config(stranger,stranger,'ORB-U-BCDEFGHJ');
assert.deepEqual(await rpc({action:'list'}),[]);
for(const action of ['accept','decline','revoke','statement'])await assert.rejects(rpc({action,id}),/SHARE_NOT_AVAILABLE/);
await config(viewer,viewer,'ORB-U-ABCDEFGH');
assert.equal((await rpc({action:'list'})).length,1);
assert.deepEqual(await rpc({action:'choices'}),[]);
await assert.rejects(rpc({action:'statement',id}),/SHARE_NOT_AVAILABLE/);
await rpc({action:'accept',id});await rpc({action:'accept',id});
const loaded=await rpc(recent);assert.equal(loaded.party,party);assert.equal(loaded.state.foundationAccountingParty.length,1);assert.equal(loaded.state.foundationAccountingParty[0].name,'Party');assert.equal(loaded.state.foundationAccountingOrganization[0].name,'Source');
assert.doesNotMatch(JSON.stringify(loaded),/Foreign owner data|Private/);
await assert.rejects(rpc({action:'revoke',id}),/SHARE_NOT_AVAILABLE/);
await config(viewer,owner,'ORB-U-ABCDEFGH');await assert.rejects(rpc({action:'statement',id}),/SHARE_ACCESS_DENIED/);
await config(viewer,viewer,'ORB-U-ABCDEFGH');
await db.exec('set role authenticated');
assert.equal((await rpc({action:'statement',id})).party,party);
await assert.rejects(db.query('select * from orbis_khata.lottery_party_shares'),/permission denied/);
await assert.rejects(db.query('update public.khata_lottery_records set value=\'{}\''),/permission denied/);
await db.exec('reset role');
const store=async p=>(await db.query('select public.khata_lottery_store_v2($1::jsonb) result',[JSON.stringify(p)])).rows[0].result;
async function statusCommand(active) {
 await config(actor,owner,'ORB-U-23456789');
 const operationId=crypto.randomUUID();
 const request={method:'setPartyActive',payload:{organizationId:org,partyId:party,active},operationId};
 await db.exec('begin');
 try {
  const loaded=await store({action:'load',operationId,request});
  const calculated=await runLottery(loaded.state,request,actor);
  assert.deepEqual(calculated.changes.map(change=>change.model).sort(),['foundationAccountingParty','foundationLotteryAuditEvent']);
  assert.ok(calculated.changes.every(change=>change.value!==null));
  const result=await store({action:'commit',operationId,request,version:loaded.version,changes:calculated.changes,result:calculated.result});
  assert.deepEqual(await store({action:'load',operationId,request}),{replay:true,result});
  await db.exec('commit');
  return result;
 } catch (error) {
  await db.exec('rollback');
  throw error;
 }
}
assert.deepEqual(await statusCommand(false),{id:party,status:'ARCHIVED'});
await config(viewer,viewer,'ORB-U-ABCDEFGH');
assert.equal((await rpc(recent)).state.foundationAccountingParty[0].status,'ARCHIVED');
await config(stranger,stranger,'ORB-U-BCDEFGHJ');
assert.equal((await store({action:'load',request:{method:'getWorkspace'}})).state.foundationAccountingParty[0].status,'ACTIVE');
assert.deepEqual(await statusCommand(true),{id:party,status:'ACTIVE'});
assert.equal((await db.query("select count(*)::int as n from public.khata_lottery_records where owner_id=$1 and model='foundationLotteryAuditEvent'",[owner])).rows[0].n,2);

await config(actor,owner,'ORB-U-23456789');await rpc({action:'revoke',id});await rpc({action:'revoke',id});
await config(viewer,viewer,'ORB-U-ABCDEFGH');await assert.rejects(rpc(recent),/SHARE_NOT_AVAILABLE/);
assert.equal(await fingerprint(),before);
assert.equal((await db.query('select count(*)::int n from orbis_khata.lottery_share_audit')).rows[0].n,3);
await config(actor,owner,'ORB-U-23456789');
const second={...invitation,id:'77777777-7777-4777-8777-777777777777'};
await db.exec('update khata_write_controls set enabled=false');await assert.rejects(rpc(second),/WRITES_DISABLED/);await db.exec('update khata_write_controls set enabled=true');
await rpc(second);
await config(viewer,viewer,'ORB-U-ABCDEFGH');await rpc({action:'decline',id:second.id});await rpc({action:'decline',id:second.id});await assert.rejects(rpc({action:'accept',id:second.id}),/SHARE_NOT_AVAILABLE/);
const third={...second,id:'88888888-8888-4888-8888-888888888888'};
await config(actor,owner,'ORB-U-23456789');await rpc(third);
await config(viewer,viewer,'ORB-U-ABCDEFGH');await rpc({action:'accept',id:third.id});
await config(viewer,viewer,'ORB-U-BCDEFGHJ');assert.equal((await rpc({action:'statement',id:third.id})).party,party);
await rpc({action:'decline',id:third.id});await assert.rejects(rpc({action:'statement',id:third.id}),/SHARE_NOT_AVAILABLE/);
assert.equal(await fingerprint(),before);
await db.exec("select set_config('orbis.khata.gateway_verified','',false)");await assert.rejects(rpc({action:'list'}),/SHARE_ACCESS_DENIED/);
await db.close();console.log('PASS: canonical/legacy owner binding, consent, replay, scope, strangers, revoke, RLS, audit and unchanged financial fingerprints.');

const evidence = process.env.KHATA_PARTY_SHARING_EVIDENCE_FILE;
// The existing Full Web Database run supplies this directory. Run seller
// finalization there too, so a registered result is never a synthetic receipt.
if (evidence) {
  await mkdir(dirname(evidence), {recursive:true});
  process.env.KHATA_SELLER_FINAL_EVIDENCE_FILE = resolve(dirname(evidence), 'lottery-row-storage.json');
  await import('./verify-lottery-rows.mjs');
}

if (evidence) {
  await mkdir(dirname(evidence), {recursive:true});
  await writeFile(evidence, JSON.stringify({id:'DB-PARTY-SHARING-01',passed:true,ownerScope:true,recipientConsent:true,revocation:true,unchangedFinancialData:true,partyLifecycle:true})+'\n');
}
