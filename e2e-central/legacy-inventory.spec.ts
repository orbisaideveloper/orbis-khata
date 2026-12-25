import {expect,test} from '@playwright/test'
import {emptyStatementRelay} from './statement-relay-fixture'
const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
const company='22222222-2222-4222-8222-222222222222',item='33333333-3333-4333-8333-333333333333',party='44444444-4444-4444-8444-444444444444',warehouse='55555555-5555-4555-8555-555555555555',destination='66666666-6666-4666-8666-666666666666'
test('isolated legacy Inventory component reviews exact master transfer purchase and history with safe retry',async({page})=>{
 test.setTimeout(60000)
 const stock={item,warehouse,opening:'10000000',incoming:'0',outgoing:'1250000',closing:'8750000'}
 const doc={id:'77777777-7777-4777-8777-777777777777',company,kind:'sale',date:'2026-10-20',code:'',name:'',unit:'',party,reference:'SALE-001',note:'Paid',lines:[{item,warehouse,to:null,quantity:'1250000',rate:'12345'}],total:'15431',reversed:true,party_name:'Party'}
 let items=[{id:item,code:'M1',name:'Milk',unit:'litre'}],warehouses=[{id:warehouse,code:'G1',name:'Shop'},{id:destination,code:'G2',name:'Depot'}]
 let readFailure=true,postFailure=true
 const posts:Record<string,unknown>[]=[],queries:Record<string,unknown>[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(({actor})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},{actor})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route))return
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {operation,input}=route.request().postDataJSON();let data:unknown=null
  if(operation==='inventory-report'){
   expect(input.company).toBe(company);queries.push(input)
   if(readFailure){readFailure=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
   data={items,warehouses,stocks:[stock],documents:input.offset===0?[doc]:[],count:51}
  }
  if(operation==='inventory-post'){
   expect(input.company).toBe(company);posts.push(input)
   if(postFailure){postFailure=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
   if(input.kind==='item')items=[...items,{id:input.id,code:input.code,name:input.name,unit:input.unit}]
   if(input.kind==='warehouse')warehouses=[...warehouses,{id:input.id,code:input.code,name:input.name}]
  }
  await route.fulfill({headers,json:{data}})
 })
 await page.goto('/e2e-central/fixtures/legacy-inventory.html')
 await expect(page.getByText('Stock could not be loaded. Check the connection and retry.',{exact:false})).toBeVisible()
 await expect(page.getByRole('button',{name:'New item'})).toHaveCount(0)
 await page.getByRole('button',{name:'Retry same entry'}).click();await expect(page.getByRole('button',{name:'Milk',exact:true})).toBeVisible()
 const search=page.getByRole('searchbox',{name:'Find item by code or name'})
 await search.fill('missing');await expect(page.getByRole('button',{name:'Milk',exact:true})).toHaveCount(0)
 await search.fill('milk');await expect(page.getByRole('button',{name:'Milk',exact:true})).toBeVisible();await search.clear()
 const form=page.locator('.inventory form.books-form'),review=page.locator('.inventory .books-confirm')
 await page.getByRole('button',{name:'New item'}).click();await form.getByLabel('Name',{exact:true}).fill('Rice');await form.getByLabel('Code',{exact:true}).fill('R-01');await form.getByLabel('Unit',{exact:true}).fill('kg')
 const businessDate=await form.locator('input[type=hidden][name=date]').inputValue()
 await form.getByRole('button',{name:'Review',exact:true}).click();await expect(review).toContainText('Rice');await expect(page.getByTestId('inventory-lock')).toHaveText('true')
 await review.getByRole('button',{name:'Cancel',exact:true}).click();expect(posts).toEqual([]);await expect(page.getByTestId('inventory-lock')).toHaveText('false')
 await page.getByRole('button',{name:'New item'}).click();await form.getByLabel('Name',{exact:true}).fill('Rice');await form.getByLabel('Code',{exact:true}).fill('R-01');await form.getByLabel('Unit',{exact:true}).fill('kg')
 await form.getByRole('button',{name:'Review',exact:true}).click();await review.getByRole('button',{name:'Confirm & save'}).click();await expect(review.getByRole('button',{name:'Retry same entry'})).toBeVisible()
 await review.getByRole('button',{name:'Retry same entry'}).click();await expect(page.getByRole('button',{name:'Rice',exact:true})).toBeVisible()
 expect(posts).toHaveLength(2);expect(posts[0]).toEqual(posts[1]);expect(posts[0]).toMatchObject({kind:'item',company,name:'Rice',code:'R-01',unit:'kg',date:businessDate,lines:[]})
 expect(await page.evaluate(id=>sessionStorage.getItem('khata-inventory-pending-v1:'+id),actor.orbisIdentityId)).toBeNull()
 await page.locator('.inventory nav').getByRole('button',{name:'Stock',exact:true}).click();await page.getByRole('button',{name:'New godown'}).click();await form.getByLabel('Name',{exact:true}).fill('Canceled warehouse');await form.getByRole('button',{name:'Cancel',exact:true}).click();expect(posts).toHaveLength(2)
 await page.getByRole('button',{name:'New godown'}).click();await form.getByLabel('Name',{exact:true}).fill('Third warehouse');await form.getByLabel('Code',{exact:true}).fill('G3');await form.getByRole('button',{name:'Review',exact:true}).click();await review.getByRole('button',{name:'Confirm & save'}).click();await expect(page.getByText('G3 · Third warehouse',{exact:true})).toBeVisible()
 expect(posts[2]).toMatchObject({kind:'warehouse',name:'Third warehouse',code:'G3',lines:[]})
 await page.getByRole('button',{name:'Godown transfer'}).click()
 const fields=form.locator('fieldset.inventory-line-form')
 await form.getByRole('button',{name:'Add item line'}).click();await expect(fields).toHaveCount(2)
 page.once('dialog',d=>d.dismiss());await fields.nth(1).getByRole('button',{name:'Remove'}).click();await expect(fields).toHaveCount(2)
 const accept=async(d:import('@playwright/test').Dialog)=>{await d.accept()};page.on('dialog',accept);await fields.nth(1).getByRole('button',{name:'Remove'}).click();page.off('dialog',accept);await expect(fields).toHaveCount(1)
 const selects=fields.first().locator('select');await selects.nth(0).selectOption(item);await selects.nth(1).selectOption(warehouse);await expect(selects.nth(2).locator('option[value="'+warehouse+'"]')).toHaveCount(0);await selects.nth(2).selectOption(destination)
 await fields.first().getByLabel('Quantity').fill('2.5');await form.getByLabel('Note / reason').fill('Move to depot');await form.getByLabel('Date',{exact:true}).fill('2026-10-20');await form.getByLabel('Bill / reference').fill('TR-1')
 await form.getByRole('button',{name:'Review',exact:true}).click();await expect(review).toContainText('Shop → Depot');expect(posts).toHaveLength(3)
 await review.getByRole('button',{name:'Confirm & save'}).click();await expect(page.getByRole('button',{name:'Godown transfer'})).toBeEnabled()
 expect(posts[3]).toMatchObject({kind:'transfer',company,date:'2026-10-20',reference:'TR-1',note:'Move to depot',lines:[{item,warehouse,to:destination,quantity:'2500000',rate:'0'}]})
 await page.getByRole('button',{name:'Bills & stock history',exact:true}).click();await page.getByRole('button',{name:'Purchase bill'}).click()
 await form.locator('select[name=party]').selectOption(party);await fields.first().locator('select').nth(0).selectOption(item);await fields.first().locator('select').nth(1).selectOption(warehouse)
 await fields.first().getByLabel('Quantity').fill('1.25');await fields.first().getByLabel('Rate (INR / unit)').fill('123.45');await form.getByLabel('Date',{exact:true}).fill('2026-10-22');await form.getByLabel('Bill / reference').fill('PUR-1')
 await form.getByRole('button',{name:'Review',exact:true}).click();await expect(review).toContainText('Total: ₹154.31');expect(posts).toHaveLength(4)
 await review.getByRole('button',{name:'Confirm & save'}).click();await expect(page.getByRole('button',{name:'Purchase bill'})).toBeEnabled()
 expect(posts[4]).toMatchObject({kind:'purchase',party,company,date:'2026-10-22',reference:'PUR-1',lines:[{item,warehouse,to:null,quantity:'1250000',rate:'12345'}]})
 await page.getByRole('button',{name:'View bill'}).click();const preview=page.getByRole('region',{name:'Itemized bill'})
 await expect(preview).toContainText('SALE-001');await expect(preview).toContainText('Total: ₹154.31');await expect(preview).toContainText(doc.id)
 await preview.getByRole('button',{name:'Close bill'}).click();await expect(preview).toHaveCount(0)
 const next=page.getByRole('button',{name:'Next',exact:true}),previous=page.getByRole('button',{name:'Previous',exact:true})
 await expect(previous).toBeDisabled();await next.click();await expect.poll(()=>queries.at(-1)).toEqual({company,from:'2026-10-01',to:'2026-10-25',offset:50});await expect(next).toBeDisabled()
 await previous.click();await expect.poll(()=>queries.at(-1)?.offset).toBe(0)
 expect(posts).toHaveLength(5);await expect(page.getByTestId('inventory-revision')).toHaveText('4')
})
