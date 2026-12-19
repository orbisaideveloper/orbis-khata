import {expect,test,type Page} from '@playwright/test'
import { expectCompactStatementFits } from './statement-relay-fixture'
import {runLottery,type LotteryInput} from '../src/lottery/service'
import {relayCommand,type Envelope,type Link,type Scope} from '../src/customer-view/relay/model'
test('statement is durably saved before ACK and survives reload when relay is unavailable',async({page})=>{
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const scope={module:'khata',company:'22222222-2222-4222-8222-222222222222',party:'33333333-3333-4333-8333-333333333333',companyName:'Synthetic shared books',partyName:'Synthetic recipient'}
 const link={...scope,id:'44444444-4444-4444-8444-444444444444',recipient:customer.displayId,status:'pending',outgoing:false,revision:1,acknowledged:0,resync:false}
 const row={id:'synthetic-bill',date:'2026-11-21',reference:'RELAY-FIXTURE-BILL',kind:'sale',account:'receivable',amount:'120',value:'120'}
 let pending:unknown={revision:1,base:0,patch:{reset:true,scope,upsert:[row],remove:[]}}
 let acknowledgements=0,acceptances=0,pulls=0,available=true
 const recoveryActions:unknown[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':'authorization,content-type','cache-control':'no-store'}
 await page.clock.setFixedTime(new Date('2026-11-21T10:00:00Z'))
 await page.addInitScript(customer=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
  localStorage.setItem('orbis-khata-ui-language-v1','en')
 },customer)
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer}}))
 await page.route('https://data.example.test/**',async route=>{
  if(route.request().method()==='OPTIONS'){await route.fulfill({headers,status:204});return}
  if(!available){await route.abort('internetdisconnected');return}
  expect(route.request().headers().authorization).toBe('Bearer test.access')
  const body=route.request().postDataJSON()
  expect(body.version).toBe('orbis.khata.data.v1')
  if(body.operation==='party-sharing'){
   expect(body.input).toEqual({action:'list'});await route.fulfill({headers,json:{data:[]}});return
  }
  expect(new URL(route.request().url()).pathname).toBe('/khata/customer-relay')
  expect(body.operation).toBe('customer-relay');expect(relayCommand(body.input)).toBe(true)
  const command=body.input
  let data:unknown
  switch(command.action){
   case 'list':data=[link];break
   case 'accept':
    expect(command).toEqual({action:'accept',id:link.id})
    acceptances++;link.status='accepted';data={saved:true};break
   case 'pull':
    expect(link.status).toBe('accepted');expect(command.id).toBe(link.id);pulls++;data=pending;break
   case 'resync':
    expect(command).toEqual({action:'resync',id:link.id})
    recoveryActions.push(command);link.resync=true;data={saved:true};break
   case 'revoke':
    expect(command).toEqual({action:'revoke',id:link.id})
    recoveryActions.push(command);link.status='revoked';data={saved:true};break
   case 'ack':{
    expect(command).toEqual({action:'ack',id:link.id,revision:1})
    // Inspect the browser's committed encrypted record at the instant ACK arrives.
    const saved=await page.evaluate(async({actor,id})=>{
     const opening=indexedDB.open('orbis-customer-relay-v1',1)
     const db=await new Promise<IDBDatabase>((resolve,reject)=>{opening.onsuccess=()=>resolve(opening.result);opening.onerror=()=>reject(opening.error)})
     try {
      const request=db.transaction('sealed').objectStore('sealed').get(actor)
      const value=await new Promise<{key:CryptoKey;iv:Uint8Array;data:ArrayBuffer}>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})
      const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(value.iv)},value.key,value.data)
      return JSON.parse(new TextDecoder().decode(decoded)).links[id]
     }finally{db.close()}
    },{actor:customer.orbisIdentityId,id:link.id})
    expect(saved.revision).toBe(1);expect(saved.dataset.rows).toEqual([row])
    acknowledgements++;link.acknowledged=1;pending=null;data={saved:true};break
   }
   default:throw new Error('UNEXPECTED_RELAY_MUTATION')
  }
  await route.fulfill({headers,json:{data}})
 })
 await page.goto('http://127.0.0.1:4188/')
 await page.getByRole('button',{name:/Customer view/}).click()
 await page.locator('.lottery-customer-management > summary').click()
 await expect(page.getByRole('button',{name:'Accept',exact:true})).toBeVisible()
 expect(pulls).toBe(0)
 await page.getByRole('button',{name:'Accept',exact:true}).click()
 await expect.poll(()=>acknowledgements).toBe(1)
 expect(pending).toBeNull()
 expect(acceptances).toBe(1)
 await page.getByRole('button',{name:'View saved statement',exact:true}).click()
 await expect(page.getByText(row.reference,{exact:true})).toBeVisible()
 const from=page.getByLabel('From',{exact:true}), to=page.getByLabel('To',{exact:true})
 await to.fill('2026-11-20')
 await expect(page.getByText(row.reference,{exact:true})).toHaveCount(0)
 await from.fill('2026-11-20')
 await to.fill('2026-11-21')
 await expect(page.getByText(row.reference,{exact:true})).toBeVisible()
 available=false
 await page.reload()
 await page.locator('.lottery-customer-management > summary').click()
 await page.getByRole('button',{name:'View saved statement',exact:true}).click()
 await expect(page.getByText(row.reference,{exact:true})).toBeVisible()
 expect(acknowledgements).toBe(1)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 available=true
 const relay=page.getByRole('region',{name:'Statements on this device',exact:true})
 const requestAgain=relay.getByRole('button',{name:'Request full statement again',exact:true})
 await requestAgain.click()
 await expect.poll(()=>recoveryActions).toEqual([{action:'resync',id:link.id}])
 await expect(requestAgain).toBeEnabled()
 await expect(page.getByText(row.reference,{exact:true})).toBeVisible()
 expect(acknowledgements).toBe(1)
 const close=relay.getByRole('button',{name:'Close link',exact:true})
 await close.scrollIntoViewIfNeeded()
 const measured=await close.evaluate(el=>{
   const b=el.getBoundingClientRect()
   const parent=el.closest('.lottery-customer-management')!.getBoundingClientRect()
   const table=document.querySelector('.customer-relay .customer-table')!
   return {left:b.left,right:b.right,panelRight:parent.right,viewport:innerWidth,
    scrollable:table.scrollWidth>table.clientWidth, narrow:innerWidth<760}
 })
 expect(measured.left).toBeGreaterThanOrEqual(0)
 expect(measured.right).toBeLessThanOrEqual(measured.viewport+1)
 expect(measured.panelRight).toBeLessThanOrEqual(measured.viewport+1)
 if(measured.narrow)expect(measured.scrollable).toBe(true)
 await page.screenshot({path:test.info().outputPath('recipient-actions-in-viewport.png'),fullPage:true})
 page.once('dialog',async dialog=>{expect(dialog.message()).toBe('Close this link?');await dialog.dismiss()})
 await close.click()
 expect(recoveryActions).toHaveLength(1)
 await expect(page.getByText(row.reference,{exact:true})).toBeVisible()
 page.once('dialog',async dialog=>{expect(dialog.message()).toBe('Close this link?');await dialog.accept()})
 await close.click()
 await expect.poll(()=>recoveryActions).toEqual([{action:'resync',id:link.id},{action:'revoke',id:link.id}])
 await expect(page.getByText(row.reference,{exact:true})).toHaveCount(0)
 await expect(relay.getByRole('button',{name:'View saved statement',exact:true})).toHaveCount(0)
 expect(acknowledgements).toBe(1)

})

test('an accepted Lottery link publishes its first valid scoped statement before delivery is shown',async({page})=>{
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const scope={module:'lottery',company:'22222222-2222-4222-8222-222222222222',party:'33333333-3333-4333-8333-333333333333',companyName:'Synthetic Lottery sender',partyName:'Synthetic seller'}
 const link={...scope,id:'44444444-4444-4444-8444-444444444444',recipient:'ORB-U-ABCDEFGH',status:'accepted',outgoing:true,revision:0,acknowledged:0,resync:true}
 const sale={id:'s-1',partyId:scope.party,occurredAt:'2026-11-21T06:00:00.000Z',reference:'POSTED-FIXTURE',status:'POSTED',netPayablePaise:'25150',dispatchQuantity:10,returnQuantity:0,netTickets:10,grossSalesPaise:'25150',ticketRatePaise:'2515',commissionPaise:'0',tdsPaise:'0'}
 const oldSales=Array.from({length:20},(_,i)=>({...sale,id:'old-'+i,reference:'OLD-'+i,
   occurredAt:'2026-10-'+String(i+1).padStart(2,'0')+'T06:00:00Z',netPayablePaise:'100',grossSalesPaise:'100'}))
 const workspace={organization:{id:scope.company,name:scope.companyName},parties:[{id:scope.party,name:scope.partyName,partyType:'SELLER'}],
   sales:[sale,...oldSales,{...sale,id:'other',partyId:'55555555-5555-4555-8555-555555555555',reference:'NOT-SHARED'}],
   draftSales:[{...sale,id:'draft',status:'DRAFT',reference:'NOT-POSTED'}],customerBills:[],stockistEntries:[],payments:[]}
 const supplierScope={...scope,company:'66666666-6666-4666-8666-666666666666',companyName:'Synthetic supplier agency',partyName:'Incoming party'}
 const supplier={...supplierScope,id:'77777777-7777-4777-8777-777777777777',recipient:customer.displayId,status:'accepted',outgoing:false,revision:1,acknowledged:0,resync:false}
 const receivedRow={id:'received-1',date:'2026-11-19',reference:'INCOMING-FIXTURE',kind:'POSTED',account:'payable',amount:'810',value:'810'}
 let received=0,published=0
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':'authorization,content-type','cache-control':'no-store'}
 await page.clock.setFixedTime(new Date('2026-11-21T10:00:00Z'))
 await page.addInitScript(customer=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
  localStorage.setItem('orbis-khata-ui-language-v1','en')
 },customer)
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer}}))
 await page.route('https://data.example.test/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({headers,status:204})
  const body=route.request().postDataJSON()
  if(body.operation==='party-sharing')return route.fulfill({headers,json:{data:[]}})
  if(body.operation==='lottery'){
    expect(body.input).toMatchObject({method:'getWorkspace',payload:{organizationId:scope.company}})
    return route.fulfill({headers,json:{data:workspace}})
  }
  expect(body.operation).toBe('customer-relay')
  expect(relayCommand(body.input)).toBe(true)
  if(body.input.action==='list')return route.fulfill({headers,json:{data:[link,supplier]}})
  if(body.input.action==='pull'){
    expect(body.input.id).toBe(supplier.id)
    const data=received?null:{revision:1,base:0,patch:{reset:true,scope:supplierScope,upsert:[receivedRow,
     {...receivedRow,id:'carry',date:'2026-11-01',reference:'Prior bill',amount:'100',value:'100'},
     ...Array.from({length:19},(_,i)=>({...receivedRow,id:'history-'+i,date:'2026-11-'+String(i+2).padStart(2,'0'),reference:'fixture history',amount:'0',value:'0'})),
     {...receivedRow,id:'today',date:'2026-11-21',reference:'Today',amount:'12345678',value:'12345678'},
     {...receivedRow,id:'today-payment',date:'2026-11-21',reference:'Payment',kind:'payment',amount:'-12345678',value:'12345678'},
    ],remove:[]}}
    return route.fulfill({headers,json:{data}})
  }
  if(body.input.action==='ack'){
    expect(body.input).toEqual({action:'ack',id:supplier.id,revision:1})
    received++;supplier.acknowledged=1
    return route.fulfill({headers,json:{data:{saved:true}}})
  }
  expect(body.input).toEqual({action:'publish',id:link.id,base:0,patch:{reset:true,scope,remove:[],
   upsert:[...[...oldSales].sort((a,b)=>a.id.localeCompare(b.id)).map(s=>({id:'sale-'+s.id,date:s.occurredAt.slice(0,10),reference:s.reference,kind:'POSTED',account:'receivable',amount:'100',value:'100'})),
    {id:'sale-s-1',date:'2026-11-21',reference:'POSTED-FIXTURE',kind:'POSTED',account:'receivable',amount:'25150',value:'25150'}]}})
  published++;link.revision=1;link.resync=false
  return route.fulfill({headers,json:{data:{revision:1}}})
 })
 await page.goto('http://127.0.0.1:4188/')
 await page.getByRole('button',{name:/Customer view/}).click()
 await page.locator('.lottery-customer-management > summary').click()
 await page.getByText('Share my account',{exact:true}).click()
 if (!published) await page.getByRole('button',{name:'Sync statements',exact:true}).click()
 await expect.poll(()=>published).toBe(1)
 await expect(page.getByText(/accepted · Sent, awaiting receipt/)).toBeVisible()
 await expect.poll(()=>received).toBe(1)
 await page.locator('.lottery-customer-management > summary').click()
 const home=page.locator('.lottery-customer-home')
 const incoming=home.getByRole('button',{name:'Incoming party'})
 await expect(home.getByRole('heading',{name:supplierScope.companyName})).toBeVisible()
 await incoming.click()
 const ledger=page.getByRole('region',{name:'Lottery ledger'})
 await expect(ledger.getByText('Last 20 days',{exact:true})).toBeVisible()
 await expect(ledger.getByRole('button',{name:'01/11/26'})).toHaveCount(0)
 await expect(ledger.getByRole('button',{name:'02/11/26'}).locator('xpath=ancestor::tr')).toContainText('₹1.00')
 await expect(ledger.getByRole('button',{name:'21/11/26'})).toBeVisible()
 await expect(ledger.locator('tbody tr')).toHaveCount(20)
 const summary = ledger.getByRole('table')
 await expect(summary.getByRole('columnheader').last()).toHaveText('Balance')
 await expect(summary.getByRole('row').nth(1)).toContainText('₹1,23,456.78')
 if ((page.viewportSize()?.width ?? 0) < 760) await expectCompactStatementFits(page, summary)
 await summary.getByRole('button', { name: '21/11/26' }).click()
 const dayCard = ledger.getByRole('dialog', { name: 'Day details' })
 await expect(dayCard.getByText('Total payments that day')).toBeVisible()
 await dayCard.getByRole('button', { name: 'Close' }).click()
 await expect(ledger.getByText('Closing balance:').locator('..')).toContainText('₹9.10')
 await expect(ledger.getByRole('button',{name:'More dates'})).toHaveCount(0)
 await expect(home.getByText('POSTED-FIXTURE',{exact:true})).toHaveCount(0)
 await page.getByRole('button',{name:'Back to statement list'}).click()
 await page.getByRole('button',{name:'Sent by me',exact:true}).click()
 await expect(home.getByRole('heading',{name:scope.companyName})).toBeVisible()
 const sent=home.getByRole('button',{name:'Synthetic seller Sent, awaiting receipt'})
 await sent.click();await expect(page.getByRole('region',{name:'Party statement'})).toContainText('₹251.50')
 const sentLedger=page.getByRole('region',{name:'Lottery ledger'})
 await expect(sentLedger.getByText('Closing balance:').locator('..')).toContainText('₹271.50')
 await expect(sentLedger.getByRole('button',{name:'01/10/26'})).toHaveCount(0)
 await sentLedger.getByRole('button',{name:'More dates'}).click()
 await expect(sentLedger.getByRole('button',{name:'01/10/26'})).toBeVisible()
 await expect(home.getByText('INCOMING-FIXTURE',{exact:true})).toHaveCount(0)
 await expect(home.getByText('NOT-SHARED',{exact:true})).toHaveCount(0)
 await expect(home.getByText('NOT-POSTED',{exact:true})).toHaveCount(0)
 await page.getByRole('button',{name:'Back to statement list'}).click();await expect(home.getByText('POSTED-FIXTURE',{exact:true})).toHaveCount(0)
 await page.locator('.lottery-customer-management > summary').click()
 link.acknowledged=1
 await page.getByRole('button',{name:'Sync statements',exact:true}).click()
 await expect(home.getByRole('button',{name:'Synthetic seller Delivered'})).toBeVisible()
 await expect.poll(()=>received).toBe(1)
 expect(published).toBe(1)
})

test('refreshed party choices keep the selected ledger and require confirmation to close a link',async({page})=>{
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const company='22222222-2222-4222-8222-222222222222'
 const alpha='33333333-3333-4333-8333-333333333333', beta='44444444-4444-4444-8444-444444444444'
 const recipient='ORB-U-ABCDEFGH', companyName='Synthetic sharing agency'
 const scope={module:'lottery',company,party:alpha,companyName,partyName:'Alpha seller'}
 const parties=[{id:alpha,name:'Alpha seller',partyType:'SELLER'},{id:beta,name:'Beta seller',partyType:'SELLER'}]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':'authorization,content-type'}
 let invitedId='', choiceLoads=0, revoked=0
 await page.clock.setFixedTime(new Date('2026-11-21T10:00:00Z'))
 await page.addInitScript(customer=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
  localStorage.setItem('orbis-khata-ui-language-v1','en')
 },customer)
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer}}))
 await page.route('https://data.example.test/**',async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({headers,status:204})
  const {operation,input}=route.request().postDataJSON()
  if(operation==='party-sharing'||operation==='companies')return route.fulfill({headers,json:{data:[]}})
  if(operation==='lottery'){
   if(input.method==='listOrganizations')return route.fulfill({headers,json:{data:[{id:company,name:companyName}]}})
   expect(input).toEqual({method:'getWorkspace',payload:{organizationId:company}})
   choiceLoads++
   const ordered=choiceLoads===3?[parties[1]]:choiceLoads===1?parties:[...parties].reverse()
   return route.fulfill({headers,json:{data:{organization:{id:company,name:companyName},parties:ordered,sales:[],payments:[],stockistEntries:[]}}})
  }
  expect(operation).toBe('customer-relay')
  expect(relayCommand(input)).toBe(true)
  let data:unknown
  if(input.action==='list')data=invitedId?[{...scope,id:invitedId,recipient,status:revoked?'revoked':'pending',outgoing:true,revision:0,acknowledged:0,resync:true}]:[]
  else if(input.action==='invite'){
   expect(input).toEqual({action:'invite',id:expect.any(String),scope,recipient})
   expect(invitedId).toBe('')
   invitedId=input.id;data={saved:true,id:invitedId}
  }else {
   expect(input).toEqual({action:'revoke',id:invitedId})
   revoked++;data={saved:true}
  }
  return route.fulfill({headers,json:{data}})
 })
 await page.goto('http://127.0.0.1:4188/')
 await page.getByRole('button',{name:/Customer view/}).click()
 await page.locator('.lottery-customer-management > summary').click()
 await page.getByText('Share my account',{exact:true}).click()
 const choose=page.getByRole('button',{name:'Choose account',exact:true})
 const send=page.getByRole('button',{name:'Send invitation',exact:true})
 await choose.click()
 await expect(send).toBeDisabled()
 const account=page.getByRole('combobox',{name:'Party account',exact:true})
 const selected=account.locator('option:checked')
 await account.selectOption({label:'Lottery · '+companyName+' · Alpha seller'})
 await page.getByRole('textbox',{name:'ORBIS ID',exact:true}).fill(recipient.toLowerCase())
 await expect(send).toBeEnabled()
 await choose.click()
 await expect.poll(()=>choiceLoads).toBe(2)
 await expect(account.locator('option').nth(1)).toContainText('Beta seller')
 await expect(selected).toContainText('Alpha seller')
 await choose.click()
 await expect.poll(()=>choiceLoads).toBe(3)
 await expect(account).toHaveValue('')
 await expect(send).toBeDisabled()
 expect(invitedId).toBe('')
 await choose.click()
 await expect.poll(()=>choiceLoads).toBe(4)
 await expect(send).toBeDisabled()
 await account.selectOption({label:'Lottery · '+companyName+' · Alpha seller'})
 await send.click()
 await expect(page.getByText(/pending · Invitation pending/)).toBeVisible()
 const close=page.getByRole('button',{name:'Close link',exact:true})
 page.once('dialog',dialog=>dialog.dismiss())
 await close.click()
 expect(revoked).toBe(0)
 await expect(close).toBeVisible()
 page.once('dialog',dialog=>dialog.accept())
 await close.click()
 await expect(page.getByText(/revoked · Link closed/)).toBeVisible()
 await expect(close).toHaveCount(0)
 expect(revoked).toBe(1)
})

test('a saved Lottery bill reaches the same accepted link on a second account',async({page,browser})=>{
 test.setTimeout(60_000)
 const sender={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const recipient={orbisIdentityId:'22222222-2222-7222-8222-222222222222',displayId:'ORB-U-ABCDEFGH'}
 const date=new Date('2026-11-21T10:00:00Z')
 let state:unknown={}
 async function run(input:LotteryInput) {
  const result=await runLottery(state,{operationId:crypto.randomUUID(),...input},sender.orbisIdentityId,()=>date)
  state=structuredClone(result.state)
  return result.result
 }
 const company=await run({method:'createOrganization',payload:{name:'Fixture sending company'}})
 const party=await run({method:'createParty',payload:{organizationId:company.id,name:'Fixture buyer',partyType:'CUSTOMER'}})
 const scope:Scope={module:'lottery',company:company.id,party:party.id,companyName:company.name,partyName:party.name}
 const link:Link={...scope,id:'44444444-4444-4444-8444-444444444444',recipient:recipient.displayId,status:'accepted',outgoing:true,revision:0,acknowledged:0,resync:true}
 const second=await run({method:'createOrganization',payload:{name:'Unshared company'}})
 const other=await run({method:'createParty',payload:{organizationId:second.id,name:party.name,partyType:'CUSTOMER'}})
 await run({method:'recordCustomerBill',payload:{organizationId:second.id,partyId:other.id,occurredAt:'2026-11-21',quantity:'1',unitRatePaise:'9900',receivedPaise:'0',reference:'UNSHARED-BILL'}})
 const receiverContext=await browser.newContext({viewport:page.viewportSize()!})
 const receiving=await receiverContext.newPage()
 let mailbox:Envelope|undefined,ref='',saves=0,sourceReads=0,acknowledged=0
 const published:Envelope[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,GET,OPTIONS','access-control-allow-headers':'authorization,content-type','cache-control':'no-store'}
 async function mock(target:Page,account:typeof sender,fromSender:boolean) {
  const access=fromSender?'fixture.sender':'fixture.recipient'
  await target.clock.setFixedTime(date)
  await target.addInitScript(({account,access})=>{
   localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:account,accessToken:access,refreshToken:'fixture.refresh',expiresAt:Date.now()+3600000}))
   localStorage.setItem('orbis-khata-ui-language-v1','en')
  },{account,access})
  await target.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:account}}))
  await target.route('https://data.example.test/**',async route=>{
   if(route.request().method()==='OPTIONS')return route.fulfill({headers,status:204})
   expect(route.request().headers().authorization).toBe('Bearer '+access)
   const {operation,input}=route.request().postDataJSON()
   if(['party-sharing','companies','retired-companies'].includes(operation))return route.fulfill({headers,json:{data:[]}})
   if(operation==='lottery'){
    expect(fromSender).toBe(true)
    if(input.method==='getWorkspace' && !input.payload.view) sourceReads++
    const data=await run(input as LotteryInput)
    if(input.method==='recordCustomerBill'){
     expect(input.operationId).toMatch(/^[0-9a-f-]{36}$/u)
     expect(input.payload).toMatchObject({organizationId:scope.company,partyId:scope.party,quantity:'3',unitRatePaise:'1050'})
     for (const [index,split] of [{cashPaise:'200',bankPaise:'300'},{pwtPaise:'600'}].entries()) {
      await run({method:'recordPayment',payload:{organizationId:scope.company,partyId:scope.party,direction:'RECEIPT',
       occurredAt:'2026-11-21',reference:'FIXTURE-RECEIPT-'+index,totalAmountPaise:index?'600':'500',methodSplit:split}})
     }
     saves++
     ref=(await run({method:'getWorkspace',payload:{organizationId:scope.company}})).customerBills[0].reference
    }
    return route.fulfill({headers,json:{data}})
   }
   expect(operation).toBe('customer-relay')
   if(!relayCommand(input))throw new Error('invalid fixture relay command')
   let data:unknown
   if(input.action==='list')data=[{...link,outgoing:fromSender,detailVersion:2}]
   else if(input.action==='publish'){
    expect(fromSender).toBe(true)
    expect(saves).toBe(1)
    expect(input).toMatchObject({id:link.id,base:0,patch:{reset:true,scope}})
    expect(input.patch.upsert).toHaveLength(3)
    expect(input.patch.upsert).toEqual(expect.arrayContaining([
     expect.objectContaining({reference:ref,amount:'3150',value:'3150',kind:'bill',lotteryDetail:{bill:{quantity:'3',rate:'1050'}}}),
     expect.objectContaining({kind:'payment',amount:'-500',lotteryDetail:{payment:{cashPaise:'200',bankPaise:'300'}}}),
     expect.objectContaining({kind:'payment',amount:'-600',lotteryDetail:{payment:{pwtPaise:'600'}}}),
    ]))
    mailbox={revision:1,base:0,patch:input.patch};published.push(mailbox);link.revision=1;link.resync=false
    data={revision:1}
   } else if(input.action==='pull'){
    expect(fromSender).toBe(false)
    expect(input).toEqual({action:'pull',id:link.id,detailVersion:2})
    data=mailbox??null
   } else if(input.action==='ack'){
    expect(fromSender).toBe(false)
    expect(input).toEqual({action:'ack',id:link.id,revision:1})
    const record=await receiving.evaluate(async actor=>{
      const db=await new Promise<IDBDatabase>((resolve,reject)=>{
        const open=indexedDB.open('orbis-customer-relay-v1',1)
        open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error)
      })
      try {
       const request=db.transaction('sealed').objectStore('sealed').get(actor)
       const sealed=await new Promise<{key:CryptoKey;iv:ArrayBuffer;data:ArrayBuffer}>((resolve,reject)=>{
        request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)
       })
       return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:sealed.iv},sealed.key,sealed.data)))
      } finally {db.close()}
    },recipient.orbisIdentityId)
    expect(record.links[link.id].dataset).toEqual({scope,rows:published[0].patch.upsert})
    expect(record.links[link.id].revision).toBe(1)
    mailbox=undefined;link.acknowledged=1;acknowledged++;data={saved:true}
   } else throw new Error('unexpected fixture relay mutation')
   await route.fulfill({headers,json:{data}})
  })
 }
 let sentCard = ''
 async function assertCard(target: Page) {
   const ledger=target.getByRole('region',{name:'Lottery ledger'})
   await expect(ledger.getByRole('row',{name:/21\/11\/26/}).locator('td')).toHaveText(['₹31.50','—','₹11.00','₹20.50'])
   await expect(ledger.getByRole('columnheader',{name:'Balance',exact:true})).toBeVisible()
   const table=ledger.getByRole('table')
   expect(await table.evaluate(el=>el.scrollWidth<=el.parentElement!.clientWidth+2)).toBe(true)
   await expect(ledger).not.toContainText('₹99.00')
   await ledger.getByRole('button',{name:'21/11/26'}).click()
   const card=target.getByRole('dialog',{name:'Day details'})
   await expect(card.getByText('Tickets dispatched')).toBeVisible()
   await expect(card.getByRole('heading',{name:/Payment 1/})).toContainText('₹5.00')
   await expect(card.getByRole('heading',{name:/Payment 2/})).toContainText('₹6.00')
   for(const field of ['Cash','Bank','PWD','Today’s bill']) await expect(card.getByText(field,{exact:true})).toBeVisible()
   await expect(card.getByText('Balance',{exact:true}).locator('..')).toContainText('₹20.50')
   return (await card.textContent()) ?? ''
 }
 try {
  await mock(page,sender,true)
  await mock(receiving,recipient,false)
  await test.step('empty source does not fill the delivery slot',async()=>{
   await page.goto('http://127.0.0.1:4188/')
   await page.locator('[data-workspace-card="lottery"] button.module').click()
   await expect(page.getByLabel('Accounting organization')).toContainText(scope.companyName)
   await page.getByLabel('Accounting organization').selectOption(scope.company)
   await expect.poll(()=>sourceReads).toBeGreaterThan(0)
   expect(published).toHaveLength(0)
  })
  await test.step('real bill entry saves and publishes without opening Customer View',async()=>{
   await page.getByLabel('Accounting workspace sections').getByRole('button',{name:'Daily entry',exact:true}).click()
   await page.getByRole('button',{name:'Cash Customer',exact:true}).click()
   await page.getByLabel('Cash Customer',{exact:true}).selectOption(scope.party)
   await page.getByLabel('Quantity',{exact:true}).fill('3')
   await page.getByLabel('Rate ₹',{exact:true}).fill('10.50')
   await page.getByRole('button',{name:'Save Cash Customer Sale',exact:true}).click()
   await expect.poll(()=>saves).toBe(1)
   await expect.poll(()=>published.length).toBe(1)
  })
  await test.step('sender opens the posted, scoped bill',async()=>{
   await page.getByText('Modules',{exact:false,selector:'summary'}).click()
   await page.getByRole('navigation',{name:'Choose module'}).getByRole('button',{name:/Customer view/}).click()
   await page.getByRole('button',{name:'Sent by me',exact:true}).click()
   await page.getByRole('button',{name:'Fixture buyer Sent, awaiting receipt',exact:true}).click()
   sentCard=await assertCard(page)
   await page.screenshot({path:test.info().outputPath('sender-day-detail.png'),animations:'disabled'})
   await page.getByRole('dialog',{name:'Day details'}).getByRole('button',{name:'Close',exact:true}).click()
   await expect(page.getByRole('dialog',{name:'Day details'})).toHaveCount(0)
   await page.getByRole('button',{name:'Back',exact:true}).click()
   await expect(page.getByRole('button',{name:'Sent by me',exact:true})).toBeVisible()
  })
  await test.step('receiving account saves before ACK and can reopen the exact same bill',async()=>{
   await receiving.goto('http://127.0.0.1:4188/')
   await receiving.getByRole('button',{name:/Customer view/}).click()
   for(const reload of [false,true]){
    if(reload)await receiving.reload()
    await receiving.getByRole('button',{name:'Fixture buyer',exact:true}).click()
    expect(await assertCard(receiving)).toEqual(sentCard)
    if(!reload)await receiving.screenshot({path:test.info().outputPath('customer-day-detail.png'),animations:'disabled'})
    await receiving.getByRole('dialog',{name:'Day details'}).getByRole('button',{name:'Close',exact:true}).click()
    await receiving.getByRole('button',{name:'Home',exact:true}).click()
    await expect(receiving.getByRole('button',{name:'Sent to me',exact:true})).toBeVisible()
   }
   await expect.poll(()=>acknowledged).toBe(1)
   expect(published).toHaveLength(1)
   expect(mailbox).toBeUndefined()
  })
 } finally { await receiverContext.close() }
})
