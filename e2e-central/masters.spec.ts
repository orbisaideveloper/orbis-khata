import { emptyStatementRelay } from './statement-relay-fixture';
import {test,expect} from '@playwright/test'
test('cloud masters survive reload and require two delete confirmations',async({page})=>{
 test.setTimeout(60000)
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const company={id:'22222222-2222-4222-8222-222222222222',name:'Cloud trial'}
 let parties:Record<string,unknown>[]=[],items:Record<string,unknown>[]=[];let deletes=0;let itemSaves=0;let partySaves=0
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(({customer})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},{customer})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer}}))
 await page.route('https://data.example.test/**',async route=>{
        if(await emptyStatementRelay(route)) return;

  if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers});return}
  const {operation,input}=route.request().postDataJSON();let data:unknown=null
  if(operation==='companies')data=[company,{id:'77777777-7777-4777-8777-777777777777',name:'Second company'}]
  if(operation==='expense-report')data={balances:{},categories:[],bills:[],entries:[],count:0}
  if(operation==='masters')data={parties,items}
  if(operation==='report')data={balances:{},ledger_balances:{},parties,entries:[],count:0,as_of:'2026-10-26'}
  if(operation==='inventory-report')data={items,warehouses:[],stocks:[],documents:[],count:0}
  if(operation==='party-save'){partySaves++;expect(input.company).toBe('77777777-7777-4777-8777-777777777777');parties=[input];data=input.id}
  if(operation==='item-save'){itemSaves++;expect(input.company).toBe('77777777-7777-4777-8777-777777777777');items=[input];data=input.id}
  if(operation==='party-delete'){parties=[];deletes++}
  await route.fulfill({headers,json:{data}})
 })
 await page.goto('/');await page.getByRole('button',{name:/Khata Boi.*Open/}).click()
 await expect(page.getByRole('combobox',{name:'Company',exact:true})).toContainText('Cloud trial')
 await page.getByRole('combobox',{name:'Company',exact:true}).selectOption('77777777-7777-4777-8777-777777777777');await page.reload();await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible({timeout:15000});await expect(page.getByRole('combobox',{name:'Company',exact:true})).toHaveValue('77777777-7777-4777-8777-777777777777');
 const nav=page.locator('.workspace-menu-panel')
 await page.getByRole('button',{name:'Parties 0',exact:true}).click();await page.getByRole('button',{name:'＋ Add party',exact:true}).click()
 await page.getByLabel('Name',{exact:true}).fill('Cloud customer');await page.getByLabel('Phone number',{exact:true}).fill('+919876543210');await page.getByRole('button',{name:'Save',exact:true}).click();await expect(page.getByText('Cloud customer',{exact:true})).toBeVisible()
 const editParty=page.getByRole('button',{name:'Edit: Cloud customer',exact:true});
 const partyId=parties[0].id;
 const address=page.locator('textarea[name="address"]'),email=page.locator('input[name="email"]');
 const credit=page.locator('input[name="credit"]'),days=page.locator('input[name="days"]');
 await page.getByRole('button',{name:'＋ Add party',exact:true}).click();
 await page.getByLabel('Name',{exact:true}).fill('Cloud customer');
 await page.getByLabel('Phone number',{exact:true}).fill('+919876543210');
 const matching=page.locator('.party-match-warning');
 await expect(matching.getByText('Matching party already exists',{exact:true})).toBeVisible();
 await matching.getByRole('button',{name:'Cloud customer · +919876543210 · '+String(partyId).slice(-6),exact:true}).click();
 await expect(page.getByRole('heading',{name:'Edit',exact:true})).toBeVisible();
 expect(partySaves).toBe(1);
 await address.fill('Discarded address');await email.fill('discarded@example.test');
 await credit.fill('12.34');await days.fill('7');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(editParty).toBeVisible();
 expect(partySaves).toBe(1);expect(parties[0]).toMatchObject({id:partyId,address:'',email:'',credit_limit:null,credit_days:null});
 await editParty.click();
 await expect(address).toHaveValue('');await expect(email).toHaveValue('');await expect(credit).toHaveValue('');await expect(days).toHaveValue('');
 await address.fill('Fixture Road, Test City');await email.fill('customer@example.test');await credit.fill('123.45');await days.fill('14');
 await page.getByRole('combobox',{name:'Category',exact:true}).selectOption('both');
 const relationship=page.getByRole('combobox',{name:'Opening balance relationship',exact:true});
 await expect(relationship).toHaveValue('receivable');
 await relationship.selectOption('payable');
 expect(partySaves).toBe(1);
 await page.getByRole('combobox',{name:'Opening balance',exact:true}).selectOption('due');await page.getByLabel('Amount',{exact:true}).fill('6500.00');await page.getByLabel('Balance date',{exact:true}).fill('2026-10-01');const acceptOpening=async(d:import('@playwright/test').Dialog)=>{await d.accept()};page.on('dialog',acceptOpening);await page.getByRole('button',{name:'Save',exact:true}).click();await expect(page.getByRole('button',{name:'Cloud customer',exact:true})).toBeVisible();page.off('dialog',acceptOpening);expect(partySaves).toBe(2);expect(parties[0]).toMatchObject({id:partyId,address:'Fixture Road, Test City',email:'customer@example.test',credit_limit:'12345',credit_days:14,kind:'both',opening_account:'payable',opening_amount:'650000',opening_side:'due',opening_date:'2026-10-01'});
 await page.getByRole('button',{name:'Cloud customer',exact:true}).click();await expect(page.getByRole('heading',{name:'Cloud customer',exact:true})).toBeVisible();await page.getByRole('button',{name:'Back to list',exact:true}).click();
 await page.reload();await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible({timeout:15000});await page.getByRole('button',{name:'Parties 1',exact:true}).click();await expect(page.getByRole('link',{name:'+919876543210',exact:true})).toHaveAttribute('href','tel:+919876543210'); await expect(page.getByRole('columnheader',{name:'Party name',exact:true})).toBeVisible(); await expect(page.getByRole('columnheader',{name:'Category',exact:true})).toBeVisible(); await page.screenshot({path:test.info().outputPath('parties.png'),fullPage:true})
 await editParty.click();
 await expect(address).toHaveValue('Fixture Road, Test City');await expect(email).toHaveValue('customer@example.test');
 await expect(credit).toHaveValue('123.45');await expect(days).toHaveValue('14');
 await expect(page.getByRole('combobox',{name:'Category',exact:true})).toHaveValue('both');
 await expect(relationship).toHaveValue('payable');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();await expect(editParty).toBeVisible();expect(partySaves).toBe(2);

 await page.getByRole('button',{name:'More',exact:true}).click();await nav.getByRole('button',{name:'Items',exact:true}).click();await page.getByRole('button',{name:'＋ Add item',exact:true}).click();await page.getByLabel('Name',{exact:true}).fill('Cloud milk');await page.getByLabel('Unit',{exact:true}).fill('litre');await page.getByRole('button',{name:'Save',exact:true}).click();await expect(page.getByText('Cloud milk',{exact:true})).toHaveCount(1);expect(items[0]).toMatchObject({unit:'litre',code:'',default_rate:null}); await expect(page.getByRole('columnheader',{name:'Unit',exact:true})).toBeVisible(); await expect(page.getByRole('button',{name:'Edit: Cloud milk',exact:true})).toHaveText(''); await page.screenshot({path:test.info().outputPath('items.png'),fullPage:true})
 const itemId=items[0].id;
 const itemEdit=page.getByRole('button',{name:'Edit: Cloud milk',exact:true});
 const code=page.getByLabel('Code (optional)',{exact:true}),rate=page.getByLabel('Rate (optional)',{exact:true});
 await itemEdit.click();await expect(code).toHaveValue('');await expect(rate).toHaveValue('');
 await code.fill('CANCELLED');await rate.fill('88.00');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await expect(itemEdit).toBeVisible();expect(itemSaves).toBe(1);
 expect(items[0]).toMatchObject({id:itemId,code:'',default_rate:null});
 await itemEdit.click();await expect(code).toHaveValue('');await expect(rate).toHaveValue('');
 await code.fill('MILK-01');await rate.fill('62.25');await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page.getByRole('row').filter({hasText:'MILK-01'})).toContainText('₹62.25');
 expect(items[0]).toMatchObject({id:itemId,name:'Cloud milk',code:'MILK-01',default_rate:'6225'});
 expect(itemSaves).toBe(2);
 const itemSearch=page.getByRole('region',{name:'Items',exact:true}).getByRole('searchbox');
 await itemSearch.fill('unmatched');await expect(itemEdit).toHaveCount(0);
 await itemSearch.fill('milk-01');await expect(itemEdit).toBeVisible();expect(itemSaves).toBe(2);
 await page.getByRole('button',{name:'More',exact:true}).click();await nav.getByRole('button',{name:'Parties',exact:true}).click();
 const partySearch=page.getByRole('region',{name:'Parties',exact:true}).getByRole('searchbox');
 const partyEdit=page.getByRole('button',{name:'Edit: Cloud customer',exact:true});
 await partySearch.fill('unmatched');await expect(partyEdit).toHaveCount(0);
 await partySearch.fill('cloud customer');await expect(partyEdit).toBeVisible();expect(deletes).toBe(0);
 const remove=page.getByRole('button',{name:'Delete: Cloud customer',exact:true})
 page.once('dialog',d=>d.dismiss());await remove.click();expect(deletes).toBe(0)
 let count=0;const cancelSecond=async(d:import('@playwright/test').Dialog)=>{if(++count===1)await d.accept();else await d.dismiss()};page.on('dialog',cancelSecond);await remove.click();page.off('dialog',cancelSecond);expect(count).toBe(2);expect(deletes).toBe(0)
 const accept=async(d:import('@playwright/test').Dialog)=>{await d.accept()};page.on('dialog',accept);await remove.click();await expect(page.getByText('Cloud customer',{exact:true})).toHaveCount(0);page.off('dialog',accept);expect(deletes).toBe(1)
 await page.reload();await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible({timeout:15000});await page.getByRole('button',{name:'More',exact:true}).click();await nav.getByRole('button',{name:'Items',exact:true}).click();await expect(page.getByRole('row').filter({hasText:'MILK-01'})).toContainText('₹62.25');await page.getByRole('button',{name:'More',exact:true}).click();await nav.getByRole('button',{name:'Parties',exact:true}).click();await expect(page.getByText('Cloud customer',{exact:true})).toHaveCount(0)
 await page.getByRole('button',{name:'More',exact:true}).click();await nav.getByRole('button',{name:'Themes',exact:true}).click();await page.getByRole('button',{name:'Simple · blue',exact:true}).click();await expect(page.locator('main.kh-app')).toHaveAttribute('data-theme','blue');await page.reload();await expect(page.locator('main.kh-app')).toHaveAttribute('data-theme','blue');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
})

test('item removal requires both confirmations and persists only the exact deletion',async({page})=>{
 const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const company={id:'22222222-2222-4222-8222-222222222222',name:'Item trial'}
 const first={id:'33333333-3333-4333-8333-333333333333',company:company.id,name:'Test milk',unit:'litre',code:'MLK-01',default_rate:null}
 const second={...first,id:'44444444-4444-4444-8444-444444444444',name:'Test curd',code:'CRD-01'}
 let items=[first,second]
 const deletes:unknown[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(({actor})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},{actor})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route))return
  if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers});return}
  const {operation,input}=route.request().postDataJSON()
  let data:unknown=null
  if(operation==='companies')data=[company]
  if(operation==='masters')data={parties:[],items}
  if(operation==='report')data={balances:{},ledger_balances:{},parties:[],entries:[],count:0,as_of:'2026-10-26'}
  if(operation==='item-delete'){
   deletes.push(input)
   items=items.filter(row=>row.id!==input.id || row.company!==input.company)
  }
  await route.fulfill({headers,json:{data}})
 })
 const openItems=async()=>{
  await page.getByRole('button',{name:'More',exact:true}).click()
  await page.locator('.workspace-menu-panel').getByRole('button',{name:'Items',exact:true}).click()
  await expect(page.getByRole('button',{name:'Edit: Test curd',exact:true})).toBeVisible()
 }
 await page.goto('/')
 await page.getByRole('button',{name:/Khata Boi.*Open/}).click()
 await openItems()
 const remove=page.getByRole('button',{name:'Delete: Test milk',exact:true})
 const dismiss=async(d:import('@playwright/test').Dialog)=>{await d.dismiss()}
 page.once('dialog',dismiss);await remove.click()
 await expect(remove).toBeVisible();expect(deletes).toEqual([])
 let confirmations=0
 const cancelSecond=async(d:import('@playwright/test').Dialog)=>{if(++confirmations===1)await d.accept();else await d.dismiss()}
 page.on('dialog',cancelSecond);await remove.click();page.off('dialog',cancelSecond)
 expect(confirmations).toBe(2);await expect(remove).toBeVisible();expect(deletes).toEqual([])
 confirmations=0
 const accept=async(d:import('@playwright/test').Dialog)=>{confirmations++;await d.accept()}
 page.on('dialog',accept);await remove.click();await expect(remove).toHaveCount(0);page.off('dialog',accept)
 expect(confirmations).toBe(2)
 expect(deletes).toEqual([{company:company.id,id:first.id}]);expect(items).toEqual([second])
 await page.reload()
 await openItems()
 await expect(remove).toHaveCount(0);expect(deletes).toHaveLength(1)
})

test('company management retries scoped creation and confirms retirement and restoration without ledger writes',async({page})=>{
 const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const first={id:'22222222-2222-4222-8222-222222222222',name:'Original fixture'}
 const second={id:'77777777-7777-4777-8777-777777777777',name:'Other fixture'}
 let companies=[first,second],retired:{id:string;name:string;purge_after:string}[]=[]
 let failCompanies=false,failCreate=true,failRestore=true
 const creations:unknown[]=[],mutations:unknown[]=[],ledgerWrites:unknown[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(({actor})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},{actor})
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route))return
  if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers});return}
  const {operation,input}=route.request().postDataJSON();let data:unknown=null
  if(operation==='companies'){
   if(failCompanies){failCompanies=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
   data=companies
  }else if(operation==='retired-companies')data=retired
  else if(operation==='masters')data={parties:[],items:[]}
  else if(operation==='report')data={balances:{},ledger_balances:{},parties:[],entries:[],count:0,as_of:'2026-10-26'}
  else if(operation==='inventory-report')data={items:[],warehouses:[],stocks:[],documents:[],count:0}
  else if(operation==='expense-report')data={balances:{},categories:[],bills:[],entries:[],count:0}
  else if(operation==='create'){
   creations.push(input);expect(input.table).toBe('khata_companies');expect(input.row.owner_id).toBeUndefined()
   if(failCreate){failCreate=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
   data={id:input.row.id,name:input.row.name};companies.push(data as typeof first)
  }else if(operation==='workspace'){
   if(input.action==='settings')data={accounts:[{id:'cash',name:'Cash',kind:'cash',channel:'',active:true},{id:'bank',name:'Bank',kind:'bank',channel:'',active:true}],numbering:{sale:'S-',purchase:'P-',expense:'E-'},next:{sale:'1',purchase:'1',expense:'1'}}
   if(input.action==='accounts')data=[]
   if(input.action==='retire'){
    mutations.push(input);const row=companies.find(c=>c.id===input.company);expect(row?.name).toBe(input.name)
    retired.push({...row!,purge_after:'2027-01-25'});companies=companies.filter(c=>c.id!==input.company);data={ok:true}
   }
   if(input.action==='restore'){
    mutations.push(input);if(failRestore){failRestore=false;return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
    const row=retired.find(c=>c.id===input.company);expect(row?.name).toBe(input.name);companies.push({id:row!.id,name:row!.name});retired=retired.filter(c=>c.id!==input.company);data={ok:true}
   }
  }else if(/post|save|delete|payment/.test(operation))ledgerWrites.push({operation,input})
  await route.fulfill({headers,json:{data}})
 })
 await page.goto('/');await page.getByRole('button',{name:/Khata Boi.*Open/}).click()
 await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible()
 failCompanies=true
 await page.getByRole('button',{name:/Create \/ switch company/}).click()
 await expect(page.getByText('Could not load the books. Check your connection and retry.')).toBeVisible()
 await page.getByRole('button',{name:'Retry',exact:true}).click()
 const selector=page.getByRole('combobox',{name:'Company',exact:true})
 await expect(selector).toHaveValue(first.id)
 await selector.selectOption(second.id);await expect(selector).toHaveValue(second.id)
 const add=page.getByRole('button',{name:/New company/})
 await add.click()
 await page.getByLabel('Company name',{exact:true}).fill('Cancelled fixture')
 await page.getByRole('button',{name:'Cancel',exact:true}).click()
 expect(creations).toEqual([])
 await add.click();await page.getByLabel('Company name',{exact:true}).fill(' Third fixture ')
 await page.getByRole('button',{name:'Create',exact:true}).click()
 await expect(page.getByLabel('Company name',{exact:true})).toBeDisabled()
 await page.getByRole('button',{name:'Retry',exact:true}).click()
 await expect(selector).toContainText('Third fixture');expect(creations).toHaveLength(2);expect(creations[0]).toEqual(creations[1])
 const third=companies.find(c=>c.name==='Third fixture')!;await expect(selector).toHaveValue(third.id)
 await page.getByLabel('More options').click();await page.locator('.workspace-menu-panel').getByRole('button',{name:'Settings',exact:true}).click()
 await page.getByText('Company management',{exact:true}).click()
 const remove=page.getByRole('button',{name:'Delete company',exact:true})
 const handle=(name:string)=>async(d:import('@playwright/test').Dialog)=>{if(d.type()==='prompt')await d.accept(name);else await d.accept()}
 const wrong=handle('Wrong name');page.on('dialog',wrong);await remove.click();page.off('dialog',wrong);expect(mutations).toEqual([])
 const right=handle('Third fixture');page.on('dialog',right);await remove.click();page.off('dialog',right)
 await expect.poll(()=>mutations).toEqual([{company:third.id,action:'retire',name:third.name}])
 await page.reload()
 await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible()
 await page.getByRole('button',{name:/Create \/ switch company/}).click()
 await page.getByText('Deleted companies',{exact:true}).click()
 await expect(page.getByText('2027-01-25',{exact:true})).toBeVisible()
 const restore=page.getByRole('button',{name:'Restore',exact:true})
 page.once('dialog',d=>d.dismiss());await restore.click();expect(mutations).toHaveLength(1)
 page.once('dialog',d=>d.accept());await restore.click();await expect(page.getByText('Restore failed',{exact:true})).toBeVisible()
 page.once('dialog',d=>d.accept());await restore.click()
 await expect(selector).toContainText('Third fixture');expect(mutations).toEqual([{company:third.id,action:'retire',name:third.name},{company:third.id,action:'restore',name:third.name},{company:third.id,action:'restore',name:third.name}])
 expect(companies).toEqual([first,second,third]);expect(retired).toEqual([]);expect(ledgerWrites).toEqual([])
})
