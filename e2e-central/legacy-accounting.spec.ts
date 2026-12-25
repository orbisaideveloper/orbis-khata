import {expect,test} from '@playwright/test'
import {defaultSettings,type WorkspaceSettings} from '../src/accounting/workspace-contract'
import {emptyStatementRelay} from './statement-relay-fixture'
const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
const company={id:'22222222-2222-4222-8222-222222222222',name:'Legacy fixture'}
const customer={id:'33333333-3333-4333-8333-333333333333',name:'Customer One',kind:'customer',receivable:'-20000',payable:'0'}
const supplier={id:'44444444-4444-4444-8444-444444444444',name:'Supplier Two',kind:'supplier',receivable:'0',payable:'0'}
const voucher={id:'55555555-5555-4555-8555-555555555555',party_id:customer.id,party_name:customer.name,kind:'sale',effective_date:'2026-01-03',amount_minor:'10000',debit_account:'receivable',credit_account:'sales',reference:'B-1',note:'Original fixture',reversed:false}
test('isolated legacy Accounting component locks reviewed entries and preserves scoped retry and filters',async({page})=>{
 test.setTimeout(60000)
 let parties=[customer,supplier];const reports:Record<string,unknown>[]=[],posts:Record<string,unknown>[]=[],creates:Record<string,unknown>[]=[]
 let failure=true,createFailure=true
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(({actor})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},{actor})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route))return
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {operation,input}=route.request().postDataJSON();let data:unknown=null
  if(operation==='companies')data=[company]
  if(operation==='retired-companies')data=[]
  if(operation==='report'){
   reports.push(input);expect(input.company).toBe(company.id)
   data={balances:{receivable:{opening:'0',closing:'-20000',movement:'-20000'},sales:{opening:'0',closing:'-100000',movement:'-100000'},cash:{opening:'0',closing:'120000',movement:'120000'}},ledger_balances:{receivable:{opening:'0',closing:'-20000'}},parties,entries:input.offset===0&&(!input.party||input.party===customer.id)?[voucher]:[],count:51,as_of:input.to}
  }
  if(operation==='post'){
   posts.push(input);expect(input.company).toBe(company.id)
   if(failure){failure=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
  }
  if(operation==='create'){
   creates.push(input);expect(input.table).toBe('khata_parties');expect(input.row.company_id).toBe(company.id)
   if(createFailure){createFailure=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
   data={...input.row,receivable:'0',payable:'0'};parties=[...parties,data as typeof customer]
  }
  if(operation==='inventory-report')data={items:[],warehouses:[],stocks:[],documents:[],count:0}
  if(operation==='expense-report')data={balances:{},categories:[],bills:[],entries:[],count:0}
  await route.fulfill({headers,json:{data}})
 })
 await page.goto('/e2e-central/fixtures/legacy-accounting.html')
 const nav=page.locator('.books-navigation'),companySelect=page.getByLabel('Company',{exact:true})
 await expect(page.getByRole('button',{name:'Receive money'})).toBeVisible()
 const ledger=page.locator('.books-card').filter({has:page.locator('.books-party-filter')})
 const prev=ledger.getByRole('button',{name:'Previous'}),next=ledger.getByRole('button',{name:'Next'})
 await expect(prev).toBeDisabled();await next.click();await expect.poll(()=>reports.at(-1)?.offset).toBe(50)
 await expect(next).toBeDisabled();await prev.click();await expect.poll(()=>reports.at(-1)?.offset).toBe(0)
 await page.getByRole('button',{name:'Custom'}).click();await page.getByLabel('From',{exact:true}).fill('2026-01-01');await page.getByLabel('To',{exact:true}).fill('2026-01-31')
 await expect.poll(()=>reports.at(-1)).toMatchObject({company:company.id,from:'2026-01-01',to:'2026-01-31',offset:0})
 await nav.getByRole('button',{name:'Parties',exact:true}).click()
 await page.getByRole('button',{name:/Customer One/}).click();await expect.poll(()=>reports.at(-1)?.party).toBe(customer.id)
 await ledger.locator('.books-party-filter select').selectOption(supplier.id);await expect.poll(()=>reports.at(-1)?.party).toBe(supplier.id)
 await ledger.locator('.books-party-filter select').selectOption('');await expect.poll(()=>reports.at(-1)?.party).toBeNull()
 const reportCount=reports.length;await page.getByRole('button',{name:'Refresh',exact:true}).click();await expect.poll(()=>reports.length).toBeGreaterThan(reportCount)
 const history=page.locator('.books-entry').filter({hasText:'Original fixture'})
 await history.getByText('ID',{exact:true}).click();await expect(history.getByText(voucher.id,{exact:true})).toBeVisible()
 await page.getByRole('button',{name:'Receive money'}).click();let form=page.locator('form.books-form')
 await expect(form.getByRole('option',{name:supplier.name})).toHaveCount(0)
 await form.locator('select[name=party]').selectOption(customer.id);await form.getByLabel('Amount (INR)').fill('1200.25');await form.getByLabel('Date',{exact:true}).fill('2026-01-05');await form.locator('select[name=method]').selectOption('bank');await form.getByLabel('Bill / reference').fill(' R-1 ');await form.getByLabel('Note / reversal reason').fill(' exact note ')
 await form.getByRole('button',{name:'Cancel',exact:true}).click();expect(posts).toEqual([])
 await page.getByRole('button',{name:'Receive money'}).click();form=page.locator('form.books-form')
 await form.locator('select[name=party]').selectOption(customer.id);await form.getByLabel('Amount (INR)').fill('1200.25');await form.getByLabel('Date',{exact:true}).fill('2026-01-05');await form.locator('select[name=method]').selectOption('bank');await form.getByLabel('Bill / reference').fill(' R-1 ');await form.getByLabel('Note / reversal reason').fill(' exact note ')
 await form.getByRole('button',{name:'Review entry'}).click();const review=page.locator('.books-confirm')
 await expect(review).toContainText('₹1,200.25');await expect(companySelect).toBeDisabled();await expect(nav.getByRole('button',{name:'Parties'})).toBeDisabled();expect(posts).toEqual([])
 await review.getByRole('button',{name:'Edit',exact:true}).click();await expect(form.getByLabel('Amount (INR)')).toHaveValue('1200.25')
 await form.getByRole('button',{name:'Review entry'}).click();await review.getByRole('button',{name:'Cancel',exact:true}).click();expect(posts).toEqual([])
 await page.getByRole('button',{name:'Receive money'}).click();await form.locator('select[name=party]').selectOption(customer.id);await form.getByLabel('Amount (INR)').fill('1200.25');await form.getByLabel('Date',{exact:true}).fill('2026-01-05');await form.locator('select[name=method]').selectOption('bank');await form.getByLabel('Bill / reference').fill(' R-1 ');await form.getByLabel('Note / reversal reason').fill(' exact note ')
 await form.getByRole('button',{name:'Review entry'}).click();await review.getByRole('button',{name:'Confirm & save'}).click()
 await expect(review.getByRole('button',{name:'Retry',exact:true})).toBeVisible();await review.getByRole('button',{name:'Retry',exact:true}).click()
 await expect(page.getByText('Saved successfully.',{exact:true})).toBeVisible();expect(posts).toHaveLength(2);expect(posts[0]).toEqual(posts[1]);expect(posts[0]).toMatchObject({company:company.id,party:customer.id,kind:'receipt',date:'2026-01-05',amount:'120025',method:'bank',reference:'R-1',note:'exact note'})
 await expect(companySelect).toBeEnabled();expect(await page.evaluate(id=>sessionStorage.getItem('khata-pending-v1:'+id),actor.orbisIdentityId)).toBeNull()
 await history.getByRole('button',{name:'Reverse',exact:true}).click();await expect(form.getByLabel('Amount (INR)')).toHaveCount(0);await form.getByLabel('Note / reversal reason').fill('Wrong date');await form.getByRole('button',{name:'Review entry'}).click();await expect(review).toContainText('₹100.00');await review.getByRole('button',{name:'Confirm & save'}).click()
 await expect.poll(()=>posts.length).toBe(3);expect(posts[2]).toMatchObject({company:company.id,party:customer.id,kind:'reversal',reverses:voucher.id,amount:'10000',note:'Wrong date'})
 await expect(page.getByText('Saved successfully.',{exact:true})).toBeVisible()
 await nav.getByRole('button',{name:'Parties',exact:true}).click();await page.getByRole('button',{name:/Add party/}).click();await page.getByLabel('Party name',{exact:true}).fill(' New trader ');await page.locator('select[name=kind]').selectOption('both');await page.getByRole('button',{name:'Create',exact:true}).click();await page.getByRole('button',{name:'Retry',exact:true}).click()
 await expect(page.getByRole('button',{name:/New trader/})).toBeVisible();expect(creates).toHaveLength(2);expect(creates[0]).toEqual(creates[1]);expect(creates[0]).toMatchObject({table:'khata_parties',row:{company_id:company.id,name:'New trader',kind:'both'}})
 expect(posts).toHaveLength(3)
})

test('legacy Accounting nested inventory and expenses preserve locks, reload parent and save settings once',async({page})=>{
 test.setTimeout(60000)
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 const report={parties:[customer],entries:[],count:0,balances:{},ledger_balances:{}}
 const reportReads:unknown[]=[],inventoryWrites:Record<string,unknown>[]=[],expenseWrites:Record<string,unknown>[]=[],settingsWrites:WorkspaceSettings[]=[]
 let items:Record<string,unknown>[]=[],settings=defaultSettings(),failExpense=false
 await page.addInitScript(({actor})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},{actor})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route))return
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers})
  const {operation,input}=route.request().postDataJSON();let data:unknown=null
  if(operation==='companies')data=[company]
  else if(operation==='retired-companies')data=[]
  else if(operation==='report'){expect(input.company).toBe(company.id);reportReads.push(input);data=report}
  else if(operation==='inventory-report')data={items,warehouses:[],stocks:[],documents:[],count:0}
  else if(operation==='inventory-post'){expect(input.company).toBe(company.id);inventoryWrites.push(input);items.push({id:input.id,name:input.name,code:input.code,unit:input.unit})}
  else if(operation==='expense-report'){
    if(failExpense)return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})
    data={balances:{},categories:expenseWrites.map(row=>({name:row.category,amount:row.amount})),bills:[],entries:expenseWrites.map(row=>({...row,effective_date:row.date,parent_id:null,reverses_id:null,reversed:false})),count:expenseWrites.length}
  }
  else if(operation==='expense-post'){expect(input.company).toBe(company.id);expenseWrites.push(input)}
  else if(operation==='workspace'){
    expect(input.company).toBe(company.id)
    if(input.action==='settings')data=settings
    else if(input.action==='accounts')data=[]
    else if(input.action==='settings-save'){settings=input.settings;settingsWrites.push(settings);data=settings}
    else throw Error('Unexpected workspace action '+input.action)
  }else throw Error('Unexpected operation '+operation)
  return route.fulfill({headers,json:{data}})
 })
 await page.goto('/e2e-central/fixtures/legacy-accounting.html')
 const nav=page.locator('.books > nav.books-navigation'),outer=page.getByLabel('Company',{exact:true})
 await nav.getByRole('button',{name:'Ledger',exact:true}).click()
 await expect(page.getByRole('region',{name:'Ledger',exact:true})).toBeVisible()
 await page.locator('.books > button').getByText('Bills & stock',{exact:true}).click()
 await expect(page.locator('.inventory')).toBeVisible()
 await page.locator('.books > button').getByText('Ledger',{exact:true}).click()
 await expect(page.getByRole('region',{name:'Ledger',exact:true})).toBeVisible()
 await nav.getByRole('button',{name:'Items',exact:true}).click()
 const inv=page.locator('.inventory')
 await inv.getByRole('button',{name:'New item',exact:true}).click()
 const itemForm=inv.locator('form.books-form')
 await itemForm.getByLabel('Name',{exact:true}).fill('Fixture item');await itemForm.getByLabel('Code',{exact:true}).fill('FI');await itemForm.getByLabel('Unit',{exact:true}).fill('kg')
 await itemForm.getByRole('button',{name:'Review',exact:true}).click()
 const review=inv.locator('.books-confirm')
 await expect(outer).toBeDisabled();await expect(nav.getByRole('button',{name:'Settings',exact:true})).toBeDisabled()
 await review.getByRole('button',{name:'Cancel',exact:true}).click();await expect(outer).toBeEnabled();expect(inventoryWrites).toEqual([])
 await inv.getByRole('button',{name:'New item',exact:true}).click()
 await itemForm.getByLabel('Name',{exact:true}).fill('Fixture item');await itemForm.getByLabel('Code',{exact:true}).fill('FI');await itemForm.getByLabel('Unit',{exact:true}).fill('kg');await itemForm.getByRole('button',{name:'Review',exact:true}).click()
 const beforeInventory=reportReads.length;await review.getByRole('button',{name:'Confirm & save',exact:true}).click()
 await expect(inv.getByRole('button',{name:'Fixture item',exact:true})).toBeVisible();await expect(outer).toBeEnabled();await expect.poll(()=>reportReads.length).toBeGreaterThan(beforeInventory)
 expect(inventoryWrites).toEqual([expect.objectContaining({kind:'item',company:company.id,name:'Fixture item',code:'FI',unit:'kg'})])
 failExpense=true;await nav.getByRole('button',{name:'Expenses',exact:true}).click()
 const expense=page.getByRole('region',{name:'Business expenses',exact:true})
 await expect(expense.getByText('Expenses could not load. Retry.',{exact:true})).toBeVisible()
 failExpense=false;await expense.getByRole('button',{name:'Retry',exact:true}).click();await expense.getByRole('button',{name:/Add expense/}).click()
 await expense.getByLabel('Category',{exact:true}).fill('Travel');await expense.getByLabel('Paid to / owed to',{exact:true}).fill('Fixture travel')
 const ef=expense.locator('.expense-ordinary-form');await ef.locator('[name=amount]').fill('21.25');await ef.locator('[name=method]').selectOption('bank');await ef.locator('[name=note]').fill('Fixture exact expense')
 await ef.getByRole('button',{name:'Review & save',exact:true}).click();const er=expense.locator('.books-confirm')
 await expect(outer).toBeDisabled();await expect(nav.getByRole('button',{name:'Settings',exact:true})).toBeDisabled()
 const beforeExpense=reportReads.length
 await er.getByRole('button',{name:'Save',exact:true}).click();await expect(expense.getByRole('row').filter({hasText:'Fixture exact expense'})).toContainText('₹21.25')
 await expect(outer).toBeEnabled();await expect.poll(()=>reportReads.length).toBeGreaterThan(beforeExpense)
 expect(expenseWrites).toEqual([expect.objectContaining({company:company.id,category:'Travel',payee:'Fixture travel',amount:'2125',method:'bank',note:'Fixture exact expense'})])
 await nav.getByRole('button',{name:'Settings',exact:true}).click()
 await page.getByLabel('Enable production mode').check()
 const reloaded=page.waitForEvent('framenavigated',f=>f===page.mainFrame())
 await page.getByRole('button',{name:'Save settings',exact:true}).click()
 await reloaded;await expect(nav.getByRole('button',{name:'Settings',exact:true})).toBeVisible()
 expect(settingsWrites).toHaveLength(1);expect(settingsWrites[0].production).toBe(true)
 await nav.getByRole('button',{name:'Settings',exact:true}).click();await expect(page.getByLabel('Enable production mode')).toBeChecked()
 expect(inventoryWrites).toHaveLength(1);expect(expenseWrites).toHaveLength(1)
})
