import {expect,test} from '@playwright/test'
import {relayCommand} from '../src/customer-view/relay/model'
test('statement is durably saved before ACK and survives reload when relay is unavailable',async({page})=>{
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const scope={module:'khata',company:'22222222-2222-4222-8222-222222222222',party:'33333333-3333-4333-8333-333333333333',companyName:'Synthetic shared books',partyName:'Synthetic recipient'}
 const link={...scope,id:'44444444-4444-4444-8444-444444444444',recipient:customer.displayId,status:'pending',outgoing:false,revision:1,acknowledged:0,resync:false}
 const row={id:'synthetic-bill',date:'2026-11-21',reference:'RELAY-FIXTURE-BILL',kind:'sale',account:'receivable',amount:'120',value:'120'}
 let pending:unknown={revision:1,base:0,patch:{reset:true,scope,upsert:[row],remove:[]}}
 let acknowledgements=0,acceptances=0,pulls=0,available=true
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
})

test('an accepted Lottery link publishes its first valid scoped statement before delivery is shown',async({page})=>{
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const scope={module:'lottery',company:'22222222-2222-4222-8222-222222222222',party:'33333333-3333-4333-8333-333333333333',companyName:'Synthetic Lottery sender',partyName:'Synthetic seller'}
 const link={...scope,id:'44444444-4444-4444-8444-444444444444',recipient:'ORB-U-ABCDEFGH',status:'accepted',outgoing:true,revision:0,acknowledged:0,resync:true}
 const sale={id:'s-1',partyId:scope.party,occurredAt:'2026-11-21T06:00:00.000Z',reference:'POSTED-FIXTURE',status:'POSTED',netPayablePaise:'25150',dispatchQuantity:10,returnQuantity:0,netTickets:10,grossSalesPaise:'25150',ticketRatePaise:'2515',commissionPaise:'0',tdsPaise:'0'}
 const workspace={organization:{id:scope.company,name:scope.companyName},parties:[{id:scope.party,name:scope.partyName,partyType:'SELLER'}],
   sales:[sale,{...sale,id:'other',partyId:'55555555-5555-4555-8555-555555555555',reference:'NOT-SHARED'}],
   draftSales:[{...sale,id:'draft',status:'DRAFT',reference:'NOT-POSTED'}],customerBills:[],stockistEntries:[],payments:[]}
 let published=0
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
  if(body.input.action==='list')return route.fulfill({headers,json:{data:[link]}})
  expect(body.input).toEqual({action:'publish',id:link.id,base:0,patch:{reset:true,scope,remove:[],
   upsert:[{id:'sale-s-1',date:'2026-11-21',reference:'POSTED-FIXTURE',kind:'POSTED',account:'receivable',amount:'25150',value:'25150'}]}})
  published++;link.revision=1;link.resync=false
  return route.fulfill({headers,json:{data:{revision:1}}})
 })
 await page.goto('http://127.0.0.1:4188/')
 await page.getByRole('button',{name:/Customer view/}).click()
 await page.locator('.lottery-customer-management > summary').click()
 await page.getByText('Share my account',{exact:true}).click()
 if (!published) await page.getByRole('button',{name:'Sync statements',exact:true}).click()
 await expect.poll(()=>published).toBe(1)
 await expect(page.getByText(/accepted · Awaiting delivery/)).toBeVisible()
 link.acknowledged=1
 await page.getByRole('button',{name:'Sync statements',exact:true}).click()
 await expect(page.getByText(/accepted · Delivered/)).toBeVisible()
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
 await expect(page.getByText(/pending · Awaiting delivery/)).toBeVisible()
 const close=page.getByRole('button',{name:'Close link',exact:true})
 page.once('dialog',dialog=>dialog.dismiss())
 await close.click()
 expect(revoked).toBe(0)
 await expect(close).toBeVisible()
 page.once('dialog',dialog=>dialog.accept())
 await close.click()
 await expect(page.getByText(/revoked · Awaiting delivery/)).toBeVisible()
 await expect(close).toHaveCount(0)
 expect(revoked).toBe(1)
})
