import {expect,it} from 'vitest'
import {applyEnvelope,relayCommand,type Dataset,type Link,type Row} from './model'
import {relayEndpointCommand, relayDatabaseInput,relayGatewayOutput} from './gateway-wire'
const scope={module:'lottery' as const,company:'11111111-1111-4111-8111-111111111111',party:'22222222-2222-4222-8222-222222222222',companyName:'Agency',partyName:'Party'}
const link:Link={...scope,id:'33333333-3333-4333-8333-333333333333',recipient:'ORB-U-23456789',status:'accepted',outgoing:false,revision:1,acknowledged:0,resync:false}
const row:Row={id:'p',date:'2026-11-21',kind:'payment',reference:'P',account:'receivable',amount:'-200',value:'200',lotteryDetail:{payment:{cashPaise:'150',bankPaise:'50'}}}
const envelope={revision:1,base:0,patch:{scope,reset:true,upsert:[row],remove:[]}}
it('advertises the detailed read without changing link scope or passing a UI discriminator into SQL',()=>{
 expect(relayGatewayOutput({action:'list'},[link])).toEqual([{...link,detailVersion:2}])
 const pull={action:'pull',id:link.id,detailVersion:2}
 expect(relayCommand(pull)).toBe(true)
 expect(relayDatabaseInput(pull)).toEqual({action:'pull',id:link.id})
 expect(relayGatewayOutput(pull,envelope)).toBe(envelope)
})
it('old clients receive the same ledger, revision and amounts without the new properties',()=>{
 const old=relayGatewayOutput({action:'pull',id:link.id},envelope) as typeof envelope
 expect(old.patch.upsert[0]).not.toHaveProperty('lotteryDetail')
 const saved:Dataset|undefined=applyEnvelope({link,revision:0},old).dataset
 expect(saved?.rows[0]).toMatchObject({amount:'-200',value:'200'})
 expect(applyEnvelope({link,revision:0},envelope).dataset?.rows[0]).toEqual(row)
 expect(relayGatewayOutput({action:'pull',id:link.id},null)).toBeNull()
})
it('checks receipt split, detail field allowlist and module without changing mutation scope',()=>{
 const cmd={action:'publish',id:link.id,base:0,patch:envelope.patch}
 expect(relayCommand(cmd)).toBe(true)
 expect(relayCommand({...cmd,patch:{...envelope.patch,scope:{...scope,module:'khata'}}})).toBe(false)
 for(const detail of [{payment:{cashPaise:'199'}},{payment:{cashPaise:'200',bankAccount:'private'}},{bill:{gross:'200'}}])
  expect(relayCommand({...cmd,patch:{...envelope.patch,upsert:[{...row,lotteryDetail:detail}]}})).toBe(false)
})


it('admits only the explicit strictly shaped QA actions and does not rewrite them to the old unscoped actions', () => {
 const id='44444444-4444-4444-8444-444444444444'
 const list={action:'list-scoped',id}
 expect(relayCommand(list)).toBe(false)
 expect(relayEndpointCommand(list)).toBe(true)
 expect(relayEndpointCommand({...list,id:'bad'})).toBe(false)
 expect(relayEndpointCommand({...list,recipient:'ignored'})).toBe(false)
 expect(relayEndpointCommand({action:'publish-scoped',id,base:1})).toBe(false)
 const publish={action:'publish-scoped',id,base:1,patch:envelope.patch}
 expect(relayEndpointCommand(publish)).toBe(true)
 expect(relayEndpointCommand({...publish,owner:'other'})).toBe(false)
 expect(relayDatabaseInput(publish)).toEqual(publish)
 expect(relayDatabaseInput(list)).toEqual(list)
 expect(relayGatewayOutput(list,[{module:'lottery',id}])).toEqual([{module:'lottery',id,detailVersion:2}])
})
