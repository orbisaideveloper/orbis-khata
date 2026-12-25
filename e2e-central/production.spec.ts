import { emptyStatementRelay } from './statement-relay-fixture';
import {test,expect,type Dialog,type Page} from '@playwright/test';
import {defaultSettings, workspaceInput} from '../src/accounting/workspace-contract';
import {accountingPolicyCopy} from '../src/accounting/policy/copy';
async function setupProduction(page:Page,recovery=false,readControl?:{fail:boolean;reads:number}){
 const company='22222222-2222-4222-8222-222222222222',warehouse='44444444-4444-4444-8444-444444444444',feed='55555555-5555-4555-8555-555555555555',milk='66666666-6666-4666-8666-666666666666',party='33333333-3333-4333-8333-333333333333';
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};
 const receiving='44444444-4444-4444-8444-444444444445';
 let settings={...defaultSettings(),production:recovery},saves=0;
 const attempts:Record<string,unknown>[]=[], settingsWrites:Record<string,unknown>[]=[], retireAttempts:Record<string,unknown>[]=[];
 const docs:Record<string,unknown>[]=[],items=[{id:feed,company,name:'Feed',unit:'bag',code:'F'},{id:milk,company,name:'Milk',unit:'litre',code:'M'}];
 const headers={'access-control-allow-origin':'http://127.0.0.1:4187','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
 await page.clock.setFixedTime(new Date('2026-10-31T10:00:00Z'));
 await page.addInitScript(customer=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en');},customer);
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',async route=>{
        if(await emptyStatementRelay(route)) return;

  if(route.request().method()==='OPTIONS'){await route.fulfill({headers,status:204});return;}
  const {operation,input}=route.request().postDataJSON();let data:unknown;
  if(operation==='companies')data=[{id:company,name:'Production farm'}];
  if(operation==='masters')data={parties:[{id:party,company,name:'Supplier',kind:'supplier',receivable:'0',payable:'0'}],items};
  if(operation==='party-balance')data='0';
  if(operation==='report')data={balances:{},ledger_balances:{},parties:[],entries:[],count:0,as_of:'2026-10-31'};
  if(operation==='expense-report')data={balances:{},categories:[],bills:[],entries:[],count:0};
  if(operation==='inventory-report'&&readControl){readControl.reads++;if(readControl.fail)return route.fulfill({status:503,headers,json:{code:'OFFLINE'}})}
  if(operation==='inventory-report')data={items,warehouses:[{id:warehouse,name:'Main',code:'MAIN'},{id:receiving,name:'Milk room',code:'MILK'}],stocks:[],documents:docs,count:docs.length};
  if(operation==='retired-companies')data=[];
  if(operation==='workspace'){
   if(input.action==='production'&&recovery){
    expect(input).toMatchObject({company,kind:'input',item:feed,warehouse,date:'2026-10-24',quantity:'2000000',note:'Recovery fixture'});
    attempts.push(input);
    if(attempts.length===1)return route.fulfill({headers,status:422,json:{code:'22000'}});
    if(attempts.length===2){
     docs.push({id:input.id,company,kind:'production-input',date:input.date,reference:'',note:input.note,total:'0',reversed:false,party:null,party_name:null,lines:[{item:feed,warehouse,to:null,quantity:input.quantity,rate:'0'}]});
     return route.fulfill({headers,status:503,json:{code:'TEMPORARY'}});
    }
    expect(attempts).toHaveLength(3);expect(input).toEqual(attempts[1]);
    return route.fulfill({headers,json:{data:{id:input.id}}});
   }
   if(input.action==='retire'){retireAttempts.push(input);return route.fulfill({headers,status:400,json:{code:'UNEXPECTED_RETIRE'}});}
   if(input.action==='settings')data=settings;
   if(input.action==='accounts')data=[];
   if(input.action==='settings-save'){expect(input.company).toBe(company);expect(workspaceInput(input)).toBe(true);settingsWrites.push(input);settings=input.settings;data=settings;}
   if(input.action==='number-preview')data='1';
   if(input.action==='invoice-save'){expect(input.production).toBe(true);saves++;const bill={...input.command.bill,total:'2500000',reversed:false,party_name:'Supplier'};docs.push(bill,{...bill,id:'77777777-7777-4777-8777-777777777777',kind:'production-input',total:'0',party:null});data={id:bill.id,reference:'1'};}
   if(input.action==='production'){expect(input).toMatchObject({company,kind:'output',item:milk,warehouse:receiving,quantity:'500000000',note:'Verified milk batch'});saves++;docs.push({id:input.id,company,kind:'production-output',date:input.date,reference:'',note:input.note,total:'0',reversed:false,party:null,party_name:null,lines:[{item:milk,warehouse:receiving,to:null,quantity:input.quantity,rate:'0'}]});data={id:input.id};}
  }
  expect(data).toBeDefined();await route.fulfill({headers,json:{data}});
 });
 await page.goto('/');await page.getByRole('button',{name:/Khata Boi.*Open/}).click();
 return {party,feed,milk,warehouse,receiving,attempts,docs,settingsWrites,retireAttempts,saveCount:()=>saves};
}

test('company production mode routes purchases and receives own milk without duplicate posting',async({page})=>{
 const {party,feed,milk,receiving,docs,saveCount}=await setupProduction(page);
 const nav=page.getByRole('navigation',{name:'Main navigation'});await expect(page.getByRole('button',{name:'Production',exact:true})).toHaveCount(0);
 await page.getByLabel('More options').click();await page.locator('.workspace-menu-panel').getByRole('button',{name:'Settings',exact:true}).click();await page.getByLabel('Enable production mode').check();await page.getByRole('button',{name:'Save settings',exact:true}).click();await expect(page.getByText('Settings saved.',{exact:true})).toBeVisible();await page.getByLabel('More options').click();const menu=page.locator('.workspace-menu');await expect(menu.getByRole('button',{name:'Production',exact:true})).toBeVisible();await page.screenshot({path:test.info().outputPath('production-menu.png'),fullPage:true});await page.locator('.kh-brand').click();await expect(menu).not.toHaveAttribute('open');
 await nav.getByRole('button',{name:'Home',exact:true}).click();await page.getByRole('button',{name:'Purchase',exact:true}).click();
 await page.getByRole('combobox',{name:'Party',exact:true}).selectOption(party);await page.getByLabel('Item name 1').selectOption(feed);await page.getByLabel('Quantity 1').fill('500');await page.getByLabel('Rate 1').fill('50');await page.getByLabel('Send to production').check();await page.getByRole('button',{name:'Review bill',exact:true}).click();await page.getByRole('button',{name:'Confirm & save',exact:true}).click();await expect(page.getByText('Bill saved.',{exact:true})).toBeVisible();
 await page.getByLabel('More options').click();await page.locator('.workspace-menu-panel').getByRole('button',{name:'Production',exact:true}).click();await expect(page.locator('.workspace-menu')).not.toHaveAttribute('open');const production=page.locator('.production-page');
 const type=production.getByRole('combobox',{name:'Type',exact:true});
 const item=production.getByRole('combobox',{name:'Item',exact:true});
 const quantity=production.getByLabel('Quantity',{exact:true});
 const save=production.getByRole('button',{name:'Save',exact:true});
 await expect(type).toHaveValue('input');
 await item.selectOption(feed);
 await type.selectOption('output');
 await expect(item).toHaveValue('');
 await expect(item.getByRole('option',{name:'Feed (bag)',exact:true})).toHaveCount(0);
 await item.selectOption(milk);
 await production.getByRole('combobox',{name:'Receiving godown',exact:true}).selectOption(receiving);
 await production.getByLabel('Note',{exact:true}).fill('Verified milk batch');
 await quantity.fill('0');await save.click();
 await expect(production.getByText('Check date, item and quantity.',{exact:true})).toBeVisible();expect(saveCount()).toBe(1);
 await quantity.fill('500');await save.click();
 await expect(production.getByText('₹50.00 / litre',{exact:true})).toBeVisible();expect(saveCount()).toBe(2);
 const history=production.getByText('Production history',{exact:true});
 const batch=production.locator('article').filter({hasText:'Verified milk batch'});
 await expect(batch).toBeHidden();await history.click();
 await expect(batch).toBeVisible();await expect(batch).toContainText(/Milk.*500.*Milk room/);
 await history.click();await expect(batch).toBeHidden();expect(saveCount()).toBe(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:test.info().outputPath('production.png'),fullPage:true});
 await page.getByLabel('More options').click();await page.locator('.workspace-menu-panel').getByRole('button',{name:'Settings',exact:true}).click();await page.getByLabel('Enable production mode').uncheck();await page.getByRole('button',{name:'Save settings',exact:true}).click();await expect(page.getByRole('button',{name:'Production',exact:true})).toHaveCount(0);expect(docs).toHaveLength(3);
 await page.getByLabel('More options').click();await page.getByRole('button',{name:'Main home',exact:true}).click();await expect(page.getByRole('button',{name:/Khata Boi.*Open/})).toBeVisible();
 await page.getByLabel('More options').click();await page.getByRole('button',{name:'Appearance',exact:true}).click();await page.getByRole('button',{name:'New · blue',exact:true}).click();
 const appearance=page.getByRole('heading',{name:'Appearance',exact:true});
 const back=page.getByRole('button',{name:'Back',exact:true});
 await expect(appearance).toBeVisible();
 expect((await back.boundingBox())!.x).toBeLessThan((await appearance.boundingBox())!.x);
 const mono=page.getByRole('radio',{name:/Lottery Classic/});
 await mono.check();
 await expect(page.locator('main.phone')).toHaveAttribute('data-font','lottery-classic');
 await expect(page.locator('.font-preview')).toContainText('₹12,345.67');
 await expect(page.locator('.font-preview')).toContainText('মোট হিসাব');
 await expect(page.locator('.font-preview')).toContainText('कुल शेष');
 await page.screenshot({path:test.info().outputPath('font-preview.png'),fullPage:true});await expect(page.locator('main.phone')).toHaveAttribute('data-theme','smart');await page.screenshot({path:test.info().outputPath('new-blue-home.png'),fullPage:true});
 await page.reload();await page.getByLabel('More options').click();await page.getByRole('button',{name:'Appearance',exact:true}).click();await expect(page.getByRole('button',{name:'New · blue'})).toHaveAttribute('aria-pressed','true');
 await expect(mono).toBeChecked();
 await page.getByRole('radio',{name:/Khata Classic/}).check();
 await expect(page.locator('main.phone')).toHaveAttribute('data-font','khata-classic');
 const modern=page.getByRole('radio',{name:/ORBIS Modern.*Sans Serif/});
 await modern.check();
 await expect(page.locator('main.phone')).toHaveAttribute('data-font','orbis-modern');
 await expect(page.locator('.font-preview')).toHaveCSS('font-family',/system-ui/);
 await page.screenshot({path:test.info().outputPath('v18-modern-font.png'),fullPage:true});
 await page.reload();await page.getByLabel('More options').click();await page.getByRole('button',{name:'Appearance',exact:true}).click();
 await expect(modern).toBeChecked();
 await expect(page.getByRole('button',{name:'New · blue'})).toHaveAttribute('aria-pressed','true');await page.getByRole('button',{name:'Glass · green'}).click();await expect(page.locator('main.phone')).toHaveAttribute('data-theme','glass');await back.click();await expect(appearance).not.toBeVisible();expect(saveCount()).toBe(2);

});

test('company payment and invoice settings save only the validated scoped draft',async({page})=>{
 const {settingsWrites,saveCount}=await setupProduction(page);
 const nav=page.getByRole('navigation',{name:'Main navigation'});
 const workspace=page.locator('section.workspace-settings');
 await page.getByLabel('More options').click();
 await page.locator('.workspace-menu-panel').getByRole('button',{name:'Settings',exact:true}).click();
 await expect(workspace.getByLabel('Enable production mode')).not.toBeChecked();
 await workspace.getByLabel('Enable production mode').check();
 await workspace.getByText('Payment accounts',{exact:true}).click();
 const accounts=workspace.locator('details').filter({has:page.getByText('Payment accounts',{exact:true})});
 await expect(accounts.locator('select:disabled')).toHaveCount(2);
 await workspace.getByRole('button',{name:/Add account/}).click();
 await workspace.getByRole('button',{name:'Save settings',exact:true}).click();
 await expect(workspace.getByText('Check names and numbering.',{exact:true})).toBeVisible();
 expect(settingsWrites).toHaveLength(0);
 const newAccount=accounts.locator('fieldset').last();
 await newAccount.getByLabel('Account name',{exact:true}).fill('Drawer 2');
 await newAccount.getByRole('combobox',{name:'Type',exact:true}).selectOption('cash');
 await newAccount.getByLabel('Payment channel (optional)',{exact:true}).fill('Counter');
 await newAccount.getByLabel('Active',{exact:true}).uncheck();
 await workspace.getByText('Payment accounts',{exact:true}).click();
 await expect(newAccount).toBeHidden();
 await workspace.getByText('Bill settings',{exact:true}).click();
 await workspace.getByLabel('Invoice company name (optional)',{exact:true}).fill('Fixture invoice');
 await workspace.getByLabel('Address and phone (optional)',{exact:true}).fill('Test address');
 const modernBill=workspace.locator('input[name="bill-design"][value="modern"]');
 await modernBill.check();
 await expect(modernBill).toBeChecked();
 const kinds=['Sale','Purchase','Expense'];
 for(const [index,kind] of kinds.entries()){
  const section=workspace.getByRole('group',{name:kind,exact:true});
  await section.getByRole('combobox',{name:'Numbering mode',exact:true}).selectOption('manual');
  await section.getByLabel('Next serial',{exact:true}).fill(String(11+index));
 }
 await workspace.getByText('Bill settings',{exact:true}).click();
 await expect(modernBill).toBeHidden();
 await workspace.getByRole('button',{name:'Save settings',exact:true}).click();
 await expect.poll(()=>settingsWrites.length).toBe(1);
 expect(settingsWrites[0]).toMatchObject({action:'settings-save',settings:{production:true,accounts:[
  ...defaultSettings().accounts,{id:expect.stringMatching(/^[0-9a-f-]{36}$/),name:'Drawer 2',kind:'cash',channel:'Counter',active:false}
 ],invoice:{template:'modern',name:'Fixture invoice',details:'Test address'},mode:{sale:'manual',purchase:'manual',expense:'manual'},next:{sale:'11',purchase:'12',expense:'13'}}});
 await nav.getByRole('button',{name:'Home',exact:true}).click();
 await page.getByLabel('More options').click();
 await page.locator('.workspace-menu-panel').getByRole('button',{name:'Settings',exact:true}).click();
 await workspace.getByText('Payment accounts',{exact:true}).click();
 await expect(newAccount.getByLabel('Account name',{exact:true})).toHaveValue('Drawer 2');
 await expect(newAccount.getByRole('combobox',{name:'Type',exact:true})).toHaveValue('cash');
 await expect(newAccount.getByLabel('Active',{exact:true})).not.toBeChecked();
 await workspace.getByText('Bill settings',{exact:true}).click();
 await expect(modernBill).toBeChecked();
 await expect(workspace.getByRole('group',{name:'Expense',exact:true}).getByLabel('Next serial')).toHaveValue('13');
 expect(saveCount()).toBe(0);
});

test('company accounting policy opens eight sections and returns without a write',async({page})=>{
 const {settingsWrites,retireAttempts,saveCount}=await setupProduction(page);
 await page.getByLabel('More options').click();
 await page.locator('.workspace-menu-panel').getByRole('button',{name:'Settings',exact:true}).click();
 const workspace=page.locator('section.workspace-settings');
 const copy=accountingPolicyCopy('en');
 const policyLink=workspace.getByRole('button',{name:copy.title+' ↗',exact:true});
 await policyLink.click();
 const policy=page.getByRole('region',{name:copy.title,exact:true});
 await expect(policy.getByRole('heading',{name:copy.title,exact:true})).toBeVisible();
 for(const topic of ['stock','production','profit','asset','history','warning','warehouse','payment'] as const){
  const section=policy.locator('details').filter({has:page.locator('summary').filter({hasText:copy[`${topic}Title`]})});
  const summary=section.locator('summary');
  const body=section.getByText(copy[topic],{exact:true});
  await expect(body).toBeHidden();
  await summary.click();
  await expect(body).toBeVisible();
  await summary.click();
  await expect(body).toBeHidden();
 }
 await policy.getByRole('button',{name:'← '+copy.back,exact:true}).click();
 await expect(policy).toHaveCount(0);
 await expect(policyLink).toBeVisible();
 const manage=workspace.getByText('Company management',{exact:true});
 const remove=workspace.getByRole('button',{name:'Delete company',exact:true});
 await expect(remove).toBeHidden();
 await manage.click();
 await expect(remove).toBeVisible();
 await expect(manage.locator('..')).toContainText('Production farm');
 const dialogs:string[]=[];
 const reject=async(dialog:Dialog)=>{
  dialogs.push(dialog.message());
  if(dialog.type()==='prompt'){await dialog.accept('Wrong company name');return;}
  await dialog.accept();
 };
 page.on('dialog',reject);
 try{
  await remove.click();
  expect(dialogs).toEqual(['Delete this?\nProduction farm','Final confirmation — delete this?\nProduction farm','Type the company name: Production farm']);
 }finally{page.off('dialog',reject);}
 await expect(workspace).toBeVisible();
 await manage.click();
 await expect(remove).toBeHidden();
 expect(settingsWrites).toHaveLength(0);
 expect(retireAttempts).toHaveLength(0);
 expect(saveCount()).toBe(0);
});

test('production restores an uncertain dated entry and retries the same immutable command',async({page})=>{
 const {feed,attempts,docs}=await setupProduction(page,true);
 const open=async()=>{
  await page.getByLabel('More options').click();
  await page.locator('.workspace-menu-panel').getByRole('button',{name:'Production',exact:true}).click();
  return page.locator('.production-page');
 };
 let production=await open();
 const fill=async()=>{
  await production.getByLabel('Date',{exact:true}).fill('2026-10-24');
  await production.getByRole('combobox',{name:'Item',exact:true}).selectOption(feed);
  await production.getByLabel('Quantity',{exact:true}).fill('2');
  await production.getByLabel('Note',{exact:true}).fill('Recovery fixture');
  await production.getByRole('button',{name:'Save',exact:true}).click();
 };
 await fill();
 await expect(production.getByRole('heading',{name:'Unconfirmed save'})).toBeVisible();
 await production.getByRole('button',{name:'Edit',exact:true}).click();
 await expect(production.getByLabel('Date',{exact:true})).toBeVisible();
 expect(attempts).toHaveLength(1);expect(docs).toHaveLength(0);
 await fill();
 await expect(production.getByRole('button',{name:'Retry same entry'})).toBeVisible();
 await expect(production.getByRole('button',{name:'Edit',exact:true})).toHaveCount(0);
 expect(attempts).toHaveLength(2);expect(docs).toHaveLength(1);
 expect(attempts[0].id).not.toBe(attempts[1].id);
 await page.reload();
 await expect(page.getByRole('region',{name:'Khata Boi',exact:true})).toBeVisible();
 production=await open();
 await expect(production.getByText('2026-10-24 · Feed · 2 bag · Main',{exact:true})).toBeVisible();
 await production.getByRole('button',{name:'Retry same entry'}).click();
 await expect(production.getByText('Saved.',{exact:true})).toBeVisible();
 expect(attempts).toHaveLength(3);expect(docs).toHaveLength(1);
 expect(attempts[2]).toEqual(attempts[1]);
});

test('production report retry restores exact stock choices without posting',async({page})=>{
 const control={fail:false,reads:0};const {feed,docs,attempts,saveCount}=await setupProduction(page,true,control)
 await page.getByLabel('More options').click()
 const menu=page.locator('.workspace-menu-panel')
 await expect(menu.getByRole('button',{name:'Production',exact:true})).toBeVisible()
 control.fail=true;await menu.getByRole('button',{name:'Production',exact:true}).click()
 const alert=page.getByText('Report unavailable.',{exact:true})
 await expect(alert).toBeVisible();await expect(page.locator('.production-page')).toHaveCount(0)
 const before=control.reads;control.fail=false
 await alert.locator('..').getByRole('button',{name:'Retry',exact:true}).click()
 const production=page.locator('.production-page');await expect(production.getByRole('combobox',{name:'Item',exact:true}).locator('option[value="'+feed+'"]')).toBeAttached()
 expect(control.reads).toBeGreaterThan(before);expect(docs).toEqual([]);expect(attempts).toEqual([]);expect(saveCount()).toBe(0)
})
