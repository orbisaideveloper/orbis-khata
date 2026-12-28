import { emptyStatementRelay } from './statement-relay-fixture';
import {test,expect} from '@playwright/test';
import {shareCopy,type ShareText} from '../src/customer-view/copy';
for(const language of ['en','bn','hi'] as const){
 test(`shared statement refresh, navigation and layout (${language})`,async({page})=>{
 const t=(key:ShareText)=>shareCopy(language,key);
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};
 const link={id:'share-fixture',organization:'Statement fixture agency',party:'Statement fixture seller',partyType:'SELLER',recipient:customer.displayId,status:'accepted',outgoing:false};
 let payment='1000', shared=true;const reads:Record<string,unknown>[]=[];
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
 await page.clock.setFixedTime(new Date('2026-11-02T10:00:00Z'));
 await page.addInitScript(({customer,language})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1',language);},{customer,language});
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',async route=>{
        if(await emptyStatementRelay(route)) return;

  if(route.request().method()==='OPTIONS'){await route.fulfill({headers,status:204});return;}
  const {operation,input}=route.request().postDataJSON();expect(operation).toBe('party-sharing');reads.push(input);
  if(input.action==='list'){await route.fulfill({headers,json:{data:shared?[link]:[]}});return;}
  if(input.action==='decline'){
    expect(input).toEqual({action:'decline',id:link.id});
    shared=false;
    await route.fulfill({headers,json:{data:{saved:true}}});
    return;
  }
  expect(input.action).toBe('statement');expect(input.id).toBe(link.id);
  if(input.from==='2026-10-30'){
    const rows=Array.from({length:101},(_,index)=>({id:'row-'+index,date:'2026-10-31',reference:'PAGE-ROW-'+(index+1),kind:'DRAFT',business:'100',money:'0',balance:String(1100+index*100)}));
    const offset=Number(input.offset);expect([0,100]).toContain(offset);
    await route.fulfill({headers,json:{data:{party:link.party,source:link.organization,sourceRole:'Stockist',direction:'pay',from:input.from,to:input.to,opening:'1000',balance:'11100',rows:rows.slice(offset,offset+100),total:101,next:offset===0?100:null}}});
    return;
  }
  await route.fulfill({headers,json:{data:{party:link.party,source:link.organization,sourceRole:'Stockist',direction:'pay',from:input.from,to:input.to,opening:'1000',balance:String(3000n-BigInt(payment)),rows:[{id:'sale',date:'2026-10-31',reference:'SALE-FIXTURE',kind:'DRAFT',business:'2000',money:'0',quantity:'12',returned:'2',netQuantity:'10',rate:'200',commission:'0',tds:'0',balance:'3000'},{id:'payment',date:'2026-11-01',reference:'PAYMENT-FIXTURE',kind:'payment',business:'0',money:payment,balance:String(3000n-BigInt(payment)),split:{cashPaise:payment}}],total:2,next:null}}});
 });
 await page.goto('/');await page.locator('[data-workspace-card="customer"] button.module').click();await page.locator('.lottery-customer-senders').getByRole('button',{name:new RegExp(t('open'))}).click();
 await expect(page.getByRole('table')).toBeVisible();await expect(page.getByLabel(t('from'),{exact:true})).toHaveValue('2026-10-04');
 await expect(page.getByRole('columnheader',{name:t('unsold')})).toBeVisible();await expect(page.getByText('SALE-FIXTURE',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const table=page.getByRole('region',{name:t('entries')});if((page.viewportSize()?.width??0)<600)expect(await table.evaluate(e=>e.scrollWidth>e.clientWidth)).toBe(true);
 await table.evaluate(e=>{e.scrollLeft=e.scrollWidth;});await expect(page.getByText('PAYMENT-FIXTURE',{exact:true})).toBeAttached();
 await expect(page.getByRole('button',{name:/Save|Edit|Pay ₹/})).toHaveCount(0);
 payment='1500';await page.getByRole('button',{name:t('refresh'),exact:true}).click();await expect(page.getByText('₹15.00',{exact:true})).toHaveCount(2);
 await expect(page.getByText(new RegExp(t('checked')+':'))).toBeVisible();expect(reads.filter(r=>r.action==='statement')).toHaveLength(2);
 await page.screenshot({path:test.info().outputPath('shared-statement.png'),fullPage:true});
 const period=page.locator('form.customer-period');
 const from=period.getByLabel(t('from'),{exact:true}), to=period.getByLabel(t('to'),{exact:true});
 const requestCount=()=>reads.filter(r=>r.action==='statement').length;
 await period.getByRole('button',{name:t('previousMonth'),exact:true}).click();
 await expect(from).toHaveValue('2026-10-01');
 await expect(to).toHaveValue('2026-10-31');
 await expect(page.getByRole('table')).toHaveCount(0);
 await period.getByRole('button',{name:t('thisMonth'),exact:true}).click();
 await expect(from).toHaveValue('2026-11-01');
 await expect(to).toHaveValue('2026-11-02');
 await period.getByRole('button',{name:t('last30'),exact:true}).click();
 await expect(from).toHaveValue('2026-10-04');
 await expect(to).toHaveValue('2026-11-02');
 await from.fill('2026-10-30');
 await to.fill('2026-11-01');
 await expect(from).toHaveAttribute('max','2026-11-01');
 await expect(to).toHaveAttribute('min','2026-10-30');
 expect(requestCount()).toBe(2);
 await period.getByRole('button',{name:t('apply'),exact:true}).click();
 await expect(page.getByRole('table')).toBeVisible();
 expect(reads.at(-1)).toEqual({action:'statement',id:link.id,from:'2026-10-30',to:'2026-11-01',offset:0});
 expect(requestCount()).toBe(3);
 const previous=page.getByRole('button',{name:t('previous'),exact:true});
 const next=page.getByRole('button',{name:t('next'),exact:true});
 const entries=page.getByRole('table').locator('tbody tr');
 await expect(entries).toHaveCount(100);
 await expect(previous).toBeDisabled();
 await expect(next).toBeEnabled();
 await expect(entries.first()).toContainText('PAGE-ROW-1');
 await next.click();
 await expect(entries).toHaveCount(1);
 expect(reads.at(-1)).toEqual({action:'statement',id:link.id,from:'2026-10-30',to:'2026-11-01',offset:100});
 await expect(entries.first().locator('td').first()).toHaveText('101');
 await expect(entries.first()).toContainText('PAGE-ROW-101');
 await expect(entries.first()).toContainText('₹111.00');
 await expect(next).toBeDisabled();
 await expect(previous).toBeEnabled();
 await previous.click();
 await expect(entries).toHaveCount(100);
 expect(reads.at(-1)).toEqual({action:'statement',id:link.id,from:'2026-10-30',to:'2026-11-01',offset:0});
 await expect(entries.first().locator('td').first()).toHaveText('1');
 await expect(previous).toBeDisabled();
 expect(requestCount()).toBe(5);


 await page.getByRole('button',{name:t('back'),exact:true}).click();await expect(page.locator('.lottery-customer-senders').getByRole('button',{name:new RegExp(t('open'))})).toBeVisible();
 await page.reload();await page.locator('.lottery-customer-senders').getByRole('button',{name:new RegExp(t('open'))}).click();await expect(page.getByRole('table')).toBeVisible();
 await page.getByRole('button',{name:t('back'),exact:true}).click();
 await page.locator('.lottery-customer-management > summary').click();
 const remove=page.getByRole('button',{name:t('remove'),exact:true});
 const confirmation=page.getByRole('alertdialog',{name:t('confirm'),exact:true});
 await remove.click();
 await expect(confirmation).toBeVisible();
 await confirmation.getByRole('button',{name:t('cancel'),exact:true}).click();
 await expect(confirmation).toHaveCount(0);
 await expect(page.locator('.lottery-customer-senders').getByRole('button',{name:new RegExp(t('open'))})).toBeVisible();
 expect(reads.filter(r=>r.action==='decline')).toHaveLength(0);
 await remove.click();
 await confirmation.getByRole('button',{name:t('remove'),exact:true}).click();
 await expect(page.locator('.lottery-customer-empty')).toBeVisible();
 await expect(confirmation).toHaveCount(0);
 expect(reads.filter(r=>r.action==='decline')).toEqual([{action:'decline',id:link.id}]);
 });
}

test('pending legacy customer invitations affect only the chosen incoming link', async ({ page }) => {
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
 const links=[
  {id:'incoming-a',organization:'Shared agency',party:'First seller',partyType:'SELLER',recipient:customer.displayId,status:'pending',outgoing:false},
  {id:'incoming-b',organization:'Shared agency',party:'Other seller',partyType:'SELLER',recipient:customer.displayId,status:'pending',outgoing:false},
  {id:'outgoing-c',organization:'Private outgoing fixture',party:'Hidden seller',partyType:'SELLER',recipient:'ORB-U-98765432',status:'pending',outgoing:true},
 ];
 const actions: {action:string;id:string}[]=[];
 await page.addInitScript(customer=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));
  localStorage.setItem('orbis-khata-ui-language-v1','en');
 },customer);
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',async route=>{
  if(await emptyStatementRelay(route)) return;
  if(route.request().method()==='OPTIONS') {await route.fulfill({headers,status:204});return;}
  const {operation,input}=route.request().postDataJSON();
  expect(operation).toBe('party-sharing');
  if(input.action==='list'){
   await route.fulfill({headers,json:{data:links.filter(link=>link.status!=='declined')}});
   return;
  }
  expect([['accept','incoming-a'],['decline','incoming-b']]).toContainEqual([input.action,input.id]);
  expect(input).toEqual({action:input.action,id:input.id});
  const chosen=links.find(link=>link.id===input.id)!;
  expect(chosen.status).toBe('pending');expect(chosen.outgoing).toBe(false);
  actions.push(input);
  chosen.status=input.action==='accept'?'accepted':'declined';
  await route.fulfill({headers,json:{data:{saved:true}}});
 });
 await page.goto('/');
 await page.getByRole('button',{name:/Customer view/}).click();
 const invitations=page.locator('.lottery-customer-invitations');
 const first=invitations.getByRole('article').filter({hasText:'First seller'});
 const second=invitations.getByRole('article').filter({hasText:'Other seller'});
 await expect(invitations.getByRole('article')).toHaveCount(2);
 await expect(page.getByText('Private outgoing fixture')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/View statement/})).toHaveCount(0);
 await first.getByRole('button',{name:'Accept',exact:true}).click();
 await expect(invitations.getByRole('article')).toHaveCount(1);
 await expect(first).toHaveCount(0);
 await expect(second).toBeVisible();
 await expect(page.getByRole('button',{name:/Shared agency.*View statement/})).toHaveCount(1);
 await second.getByRole('button',{name:'Decline',exact:true}).click();
 await expect(invitations).toHaveCount(0);
 await expect(page.getByRole('button',{name:/Shared agency.*View statement/})).toHaveCount(1);
 await page.reload();
 await expect(page.getByRole('button',{name:/Shared agency.*View statement/})).toHaveCount(1);
 await expect(invitations).toHaveCount(0);
 expect(actions).toEqual([{action:'accept',id:'incoming-a'},{action:'decline',id:'incoming-b'}]);
});
