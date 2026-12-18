import { readFile } from 'node:fs/promises'
import {expect,test,type Page} from '@playwright/test'
import {runLottery,type LotteryInput} from '../src/lottery/service'
import type {Envelope,Link,Scope} from '../src/customer-view/relay/model'

test('seller and customer see the same posted daily amounts and only owner times',async({page,browser})=>{
 test.setTimeout(60_000)
 const day='2026-12-16', now=new Date(day+'T11:00:00Z')
 const sellerOwner={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const customer={orbisIdentityId:'22222222-2222-7222-8222-222222222222',displayId:'ORB-U-ABCDEFGH'}
 let state:unknown={}
 async function run(input:LotteryInput){
  const answer=await runLottery(state,{operationId:crypto.randomUUID(),...input},sellerOwner.orbisIdentityId,()=>now)
  state=structuredClone(answer.state)
  return answer.result
 }
 const organization=await run({method:'createOrganization',payload:{name:'Sample Lottery Agency'}})
 const party=await run({method:'createParty',payload:{organizationId:organization.id,name:'Sample Seller',partyType:'SELLER',
  ticketRatePaise:'600',openingBalancePaise:'10000',openingBalanceDate:'2026-11-20'}})
 const selection={organizationId:organization.id,partyId:party.id}
 const supply=await run({method:'createParty',payload:{organizationId:organization.id,name:'Sample Stockist',partyType:'STOCKIST',ticketRatePaise:'500'}})
 await run({method:'saveDailyStockistEntry',payload:{organizationId:organization.id,partyId:supply.id,occurredAt:day,
  purchaseQuantity:'200',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'}})
 const quantities={dispatchQuantity:'100',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'7500'}
 const draft=await run({method:'createDailySellerDraft',payload:{...selection,...quantities,occurredAt:day}})
 expect(draft.sale.status).toBe('DRAFT')
 await run({method:'createDailySellerDraft',payload:{...selection,...quantities,dispatchQuantity:'50',commissionPaise:'0',occurredAt:'2026-12-15'}})
 let finalized=false
 for(const [time,total,methodSplit] of [
  ['T05:00:00Z','20000',{cashPaise:'10000',bankPaise:'10000'}],
  ['T06:00:00Z','30000',{pwtPaise:'30000'}],
 ] as const)await run({method:'recordPayment',payload:{...selection,direction:'RECEIPT',occurredAt:day+time,totalAmountPaise:total,methodSplit}})
 const scope:Scope={module:'lottery',company:organization.id,party:party.id,companyName:organization.name,partyName:party.name}
 const link:Link={...scope,id:'44444444-4444-4444-8444-444444444444',recipient:customer.displayId,status:'accepted',
  outgoing:false,revision:0,acknowledged:0,resync:true,detailVersion:2}
 let published:Envelope|undefined
 let ack=0
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':'authorization,content-type'}
 async function mock(target:Page,identity:typeof sellerOwner,owner:boolean){
  await target.clock.setFixedTime(now)
  await target.addInitScript(customer=>{
   localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'fixture.access',refreshToken:'fixture.refresh',expiresAt:Date.now()+3600000}))
   localStorage.setItem('orbis-khata-ui-language-v1','en')
  },identity)
  await target.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:identity}}))
  await target.route('https://data.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({headers,status:204})
   const {operation,input}=route.request().postDataJSON()
   let data:unknown
   if(operation==='lottery'){
    expect(owner).toBe(true)
    expect(['listOrganizations','getWorkspace','finalizeDailySellerEntry']).toContain(input.method)
    data=await run(input)
    if (input.method==='finalizeDailySellerEntry') {
     expect(input.payload).toMatchObject({saleId:draft.sale.id,expectedStatus:'DRAFT'})
     expect(data).toMatchObject({sale:{id:draft.sale.id,status:'POSTED'},calculated:{netPayablePaise:'52650'}})
     finalized=true
    }
   } else if(operation==='party-sharing'||operation==='companies'||operation==='retired-companies') data=[]
   else if(operation==='customer-relay'){
    if(input.action==='list') data=finalized?[{...link,outgoing:owner,acknowledged:ack}]:[]
    else if(owner&&input.action==='publish') {
     expect(input).toMatchObject({id:link.id,base:0,patch:{scope,reset:true,remove:[]}})
     expect(input.patch.upsert.map((row:{amount:string})=>row.amount).sort()).toEqual(['-20000','-30000','10000','52650'])
     published={revision:1,base:0,patch:input.patch}
     link.revision=1
     link.resync=false
     data={revision:1}
    } else if(!owner&&input.action==='pull') {
     expect(input.id).toBe(link.id);data=ack?null:published??null
    } else if(!owner&&input.action==='ack') {
     expect(input).toEqual({action:'ack',id:link.id,revision:1});ack=1;data={saved:true}
    } else throw new Error('Unexpected relay action '+input.action)
   } else throw new Error('Unexpected operation '+operation)
   await route.fulfill({headers,json:{data}})
  })
 }
 async function openDay(target:Page,owner:boolean){
  const ledger=target.getByRole('region',{name:'Lottery ledger',exact:true})
  const date=ledger.getByRole('button',{name:'16/12/26',exact:true})
  await expect(ledger.getByRole('columnheader',{name:'Balance',exact:true})).toBeVisible()
  await expect(date.locator('xpath=ancestor::tr').locator('td')).toHaveText(['₹526.50','₹73.50','₹500.00','₹126.50'])
  await expect(ledger.getByText('Closing balance:').locator('..')).toContainText('₹126.50')
  if(owner)await expect(ledger).not.toContainText('Last 20 days')
  else await expect(ledger.getByText('Last 20 days',{exact:true})).toBeVisible()
  const table=ledger.getByRole('table')
  expect(await table.evaluate(el=>el.scrollWidth<=el.parentElement!.clientWidth+2)).toBe(true)
  if(owner)await ledger.evaluate(el=>el.scrollIntoView({block:'start'}))
  await target.screenshot({path:test.info().outputPath(owner?'owner-ledger.png':'customer-ledger.png'),animations:'disabled'})
  await date.click()
  const detail=target.getByRole('dialog',{name:'Day details'})
  await expect(detail.getByRole('heading',{name:/Payment 1/})).toHaveText('Payment 1 ₹200.00')
  await expect(detail.getByRole('heading',{name:/Payment 2/})).toHaveText('Payment 2 ₹300.00')
  for(const [label,amount] of [['Today’s bill','₹526.50'],['Total payments that day','₹500.00'],['Day difference','₹26.50'],['Balance','₹126.50']]){
   await expect(detail.getByText(label,{exact:true}).locator('..')).toContainText(amount)
  }
  await expect(detail.locator('time')).toHaveCount(owner?3:0)
  const business=await detail.evaluate(element=>[...element.querySelectorAll('dl,.receipt-balance,article h4')].map(node=>node.textContent))
  await target.screenshot({path:test.info().outputPath(owner?'owner-day-detail.png':'customer-day-detail.png'),animations:'disabled'})
  return business
 }
 const context=await browser.newContext({viewport:page.viewportSize()!})
 try {
  const recipient=await context.newPage()
  await mock(page,sellerOwner,true)
  await mock(recipient,customer,false)
  await page.goto('http://127.0.0.1:4188/')
  await page.locator('[data-workspace-card="lottery"] button.module').click()
  await expect(page.getByLabel('Accounting organization')).toContainText('Sample Lottery Agency')
  await page.getByLabel('Accounting organization').selectOption(organization.id)
  await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Daily entry',exact:true}).click()
  await expect(page.getByLabel('Sample Seller dispatch')).toHaveValue('100')
  expect(finalized).toBe(false)
  expect(published).toBeUndefined()
  await page.getByRole('button',{name:'Save row',exact:true}).click()
  await expect.poll(()=>finalized).toBe(true)
  await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Ledger',exact:true}).click()
  await page.getByLabel('Ledger Book',{exact:true}).selectOption('seller')
  await page.getByLabel('Ledger Party').selectOption({label:party.name})
  await page.getByLabel('Ledger Book',{exact:true}).selectOption('sale')
  await page.getByLabel('Ledger type').selectOption('seller')
  await page.getByLabel('Ledger Party').selectOption({label:party.name})
  const table=page.getByRole('table').filter({has:page.getByRole('columnheader',{name:'Tickets',exact:true})})
  for(const name of ['Gross','Net bill','Tickets'])await expect(table.getByRole('columnheader',{name,exact:true})).toBeVisible()
  await expect(table.getByRole('columnheader',{name:/Balance|Received|Paid/})).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Ledger period summary'})).toContainText('Net bills')
  await page.getByRole('button',{name:'7 Days',exact:true}).click()
  await expect(table.getByText(/Draft ·/)).toBeVisible()
  await page.getByLabel('Ledger Book',{exact:true}).selectOption('seller')
  await page.getByLabel('Ledger Party').selectOption({label:party.name})
  await expect(page.getByRole("status").filter({hasText:"Saved drafts remain in Working entries"})).toBeVisible()
  const ownerDay=await openDay(page,true)
  await expect.poll(()=>published?.revision).toBe(1)
  await recipient.goto('http://127.0.0.1:4188/')
  await recipient.getByRole('button',{name:/Customer view/}).click()
  await recipient.getByRole('button',{name:party.name,exact:true}).click()
  expect(await openDay(recipient,false)).toEqual(ownerDay)
  await recipient.getByRole('dialog',{name:'Day details'}).getByRole('button',{name:'Close',exact:true}).click()
  await recipient.evaluate(()=>{window.open=()=>null})
  const pending=recipient.waitForEvent('download')
  await recipient.getByRole('region',{name:'Lottery ledger'}).getByRole('button',{name:'Save PDF',exact:true}).click()
  const pdf=await pending
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/u)
  const bytes=await readFile((await pdf.path())!)
  expect(bytes.subarray(0,5).toString()).toBe('%PDF-')
  expect(bytes.toString('latin1')).toMatch(/\/MediaBox \[0 0 841\.\d+ 595\.\d+\]/u)
  await expect.poll(()=>ack).toBe(1)
  await recipient.getByRole("button",{name:"Back to statement list"}).click()
  await expect(recipient.getByRole("button",{name:party.name,exact:true})).toBeVisible()
 } finally {await context.close()}
})
