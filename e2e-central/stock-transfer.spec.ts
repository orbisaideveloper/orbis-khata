import { emptyStatementRelay } from './statement-relay-fixture';
import {test,expect} from '@playwright/test';
import {translations} from '../src/i18n';
import {inventoryCopy} from '../src/inventory/copy';
import {booksLabels} from '../src/books-navigation';
import {defaultSettings} from '../src/accounting/workspace-contract';
for(const language of ['en','bn','hi'] as const){
 test(`stock values, direct input, optional godown and payment preview (${language})`,async({page})=>{
 const l=(bn:string,hi:string,en:string)=>({bn,hi,en})[language];
 const company='22222222-2222-4222-8222-222222222222',item='33333333-3333-4333-8333-333333333333',warehouse='44444444-4444-4444-8444-444444444444',party='55555555-5555-4555-8555-555555555555',profileId='66666666-6666-4666-8666-666666666666',category='77777777-7777-4777-8777-777777777777';
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};
 let stock=20000000n,moved=0n;const warehouses=[{id:warehouse,name:'Main',code:'M'}],items=[{id:item,company,name:'Feed',code:'F',unit:'kg'}],parties=[{id:party,name:'Trader',kind:'both',receivable:'10000',payable:'5000'}];
 const documents=[{id:'88888888-8888-4888-8888-888888888888',company,kind:'purchase',date:'2026-11-01',total:'60000',reversed:false,lines:[{item,warehouse,to:null,quantity:'20000000',rate:'3000'}]}];
 let failScopedRead=false, failedReads=0, writes=0;
 const initialReads:unknown[]=[],transferAttempts:unknown[]=[];
 const profiles={categories:[{id:category,name:'Salary'}],profiles:[{id:profileId,categoryId:category,name:'Worker',opening:'0',openingDate:'2026-11-01',schedule:{kind:'SALARY',mode:'CALENDAR',start:'2026-11-01',amount:'100000',changes:[]}}],payments:[]};
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'};
 await page.clock.setFixedTime(new Date('2026-11-30T10:00:00Z'));
 await page.addInitScript(({customer,language})=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1',language);},{customer,language});
 await page.route('https://admin.example.test/**',route=>route.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',async route=>{
        if(await emptyStatementRelay(route)) return;

  if(route.request().method()==='OPTIONS'){await route.fulfill({headers,status:204});return;}
  const {operation,input}=route.request().postDataJSON();let data:unknown;
  if(operation==='companies')data=[{id:company,name:'Stock fixture'}];
  if(operation==='masters')data={parties,items};
  if(operation==='report')data={balances:{},ledger_balances:{},parties,entries:[],count:0,as_of:'2026-11-30'};
  if(operation==='expense-report')data={balances:{},categories:[],bills:[],entries:[],count:0};
  if(operation==='inventory-report'&&input.company===company&&input.from==='0001-01-01'&&input.offset===0&&stock===20000000n){
   initialReads.push(input);
   if(failScopedRead){failedReads++;await route.fulfill({headers,status:503,json:{error:'stock temporarily unavailable'}});return;}
  }
  if(operation==='inventory-report')data={items,warehouses,stocks:[{item,warehouse,closing:String(stock),incoming:String(stock),outgoing:'0',opening:'0'},...warehouses.slice(1).map(w=>({item,warehouse:w.id,closing:String(moved),incoming:String(moved),outgoing:'0',opening:'0'}))],documents,count:documents.length};
  if(operation==='retired-companies')data=[];
  if(operation==='party-balance')data=input.kind==='sale'?'10000':'5000';
  if(operation==='expense-profiles')data=profiles;
  if(operation==='workspace'){
   data={...defaultSettings(),production:true};
   if(input.action==='production'){writes++;expect(input.kind).toBe('input');expect(input.quantity).toBe('15000000');stock-=BigInt(input.quantity);documents.push({id:input.id,company,kind:'production-input',date:input.date,total:'0',reversed:false,lines:[{item,warehouse,to:null,quantity:input.quantity,rate:'0'}]});data={};}
  }
  if(operation==='inventory-post'){
   writes++;
   if(input.kind==='warehouse'){warehouses.push({id:input.id,name:input.name,code:input.code});}
   else{
    transferAttempts.push(input);
    if(transferAttempts.length===2){
     expect(input).toEqual(transferAttempts[0]);
     data=input.id;
     await route.fulfill({headers,json:{data}});
     return;
    }
    expect(transferAttempts).toHaveLength(1);
    expect(moved).toBe(0n);
    expect(input).toMatchObject({company,kind:'transfer',date:'2026-11-29',lines:[{item,warehouse,to:warehouses[1].id,quantity:'2000000',rate:'0'}]});
    moved=2000000n;stock-=moved;
    // Commit once in the fixture, but lose the acknowledgement.
    await new Promise(resolve=>setTimeout(resolve,650));
    await route.abort('failed');
    return;
   }
   data=input.id;
  }
  expect(data,'Unexpected '+operation).toBeDefined();await route.fulfill({headers,json:{data}});
 });
 const menu=l('আরও বিকল্প','अन्य विकल्प','More options');
 await page.goto('/');await page.getByRole('button',{name:new RegExp(translations[language].khata)}).click();await page.getByLabel(menu).click();failScopedRead=true;await page.locator('.workspace-menu-panel').getByRole('button',{name:l('স্টক ট্রান্সফার','स्टॉक ट्रांसफर','Stock transfer'),exact:true}).click();
 const stockPage=page.locator('.stock-workspace');
 const stockError=page.getByRole('alert').filter({hasText:l('সম্পূর্ণ স্টক পড়া যায়নি।','पूरा स्टॉक उपलब्ध नहीं।','Complete stock unavailable.')});
 await expect(stockError).toBeVisible();
 await expect(stockPage).toHaveCount(0);
 expect(failedReads).toBeGreaterThan(0);
 expect(writes).toBe(0);
 const beforeRetry=initialReads.length;
 failScopedRead=false;
 await stockError.getByRole('button',{name:l('আবার চেষ্টা','फिर कोशिश','Retry'),exact:true}).click();
 await expect(stockError).toHaveCount(0);
 await expect(stockPage.locator('tfoot')).toContainText('₹600.00');await expect(stockPage.getByRole('cell',{name:'20',exact:true})).toBeVisible();
 expect(initialReads.slice(beforeRetry)).toEqual([initialReads[beforeRetry-1]]);
 expect(writes).toBe(0);
 await stockPage.getByRole('combobox',{name:l('আইটেম','आइटम','Item'),exact:true}).selectOption(item);await stockPage.getByLabel(l('পরিমাণ','मात्रा','Quantity'),{exact:true}).fill('15');await stockPage.getByRole('button',{name:l('সেভ করুন','सहेजें','Save'),exact:true}).click();await expect(stockPage.locator('tfoot')).toContainText('₹150.00');
 await stockPage.getByText(l('+ গোডাউন তৈরি করুন','+ गोदाम बनाएँ','+ Create godown'),{exact:true}).click();await stockPage.getByLabel(l('গোডাউনের নাম','गोदाम का नाम','Godown name')).fill('Shop');await stockPage.getByRole('button',{name:l('গোডাউন যোগ করুন','गोदाम जोड़ें','Add godown')}).click();await expect(stockPage.getByRole('combobox',{name:l('গোডাউন','गोदाम','Godown'),exact:true}).getByRole('option',{name:'Shop'})).toHaveCount(1);
 const transfer=stockPage.locator('.stock-transfer'),sendTo=transfer.getByLabel(l('কোথায় পাঠাবেন','कहाँ भेजें','Send to')),source=transfer.getByLabel(l('যে গোডাউন থেকে','स्रोत गोदाम','Source godown')),destination=transfer.getByLabel(l('যে গোডাউনে যাবে','गंतव्य गोदाम','Destination godown'));
 const shop=await source.getByRole('option',{name:'Shop'}).getAttribute('value');
 if(!shop) throw new Error('Missing Shop warehouse ID');
 await sendTo.selectOption('warehouse');await expect(destination).toBeVisible();
 await destination.selectOption(shop);
 await source.selectOption(shop);await expect(destination).toHaveValue('');await expect(destination.getByRole('option',{name:'Shop'})).toHaveCount(0);
 await source.selectOption(warehouse);await destination.selectOption(shop);
 await transfer.getByRole('combobox',{name:l('আইটেম','आइटम','Item'),exact:true}).selectOption(item);
 await transfer.getByLabel(l('তারিখ','तारीख','Date'),{exact:true}).fill('2026-11-29');
 await transfer.getByLabel(l('পরিমাণ','मात्रा','Quantity'),{exact:true}).fill('2');
 const updatedStock=page.waitForResponse(async response=>{
  if(!response.ok()||response.request().method()!=='POST'||!response.url().startsWith('https://data.example.test/'))return false;
  const body=response.request().postDataJSON();
  if(body?.operation!=='inventory-report'||body.input?.company!==company||body.input?.from!=='0001-01-01')return false;
  const {data}=await response.json();
  return data?.stocks?.some((row:{item:string;warehouse:string;closing:string})=>row.item===item&&row.warehouse===shop&&row.closing==='2000000')&&
   data.stocks.some((row:{item:string;warehouse:string;closing:string})=>row.item===item&&row.warehouse===warehouse&&row.closing==='3000000');
 });
 const priorWrites=writes;
 await transfer.getByRole('button',{name:l('সেভ করুন','सहेजें','Save'),exact:true}).click();
 const retryTransfer=transfer.getByRole('button',{name:l('একই এন্ট্রি আবার পাঠান','वही एंट्री फिर भेजें','Retry same entry'),exact:true});
 await expect(retryTransfer).toBeEnabled();
 await expect(transfer.getByRole('button',{name:l('সেভ করুন','सहेजें','Save'),exact:true})).toHaveCount(0);
 expect(transferAttempts).toHaveLength(1);
 await retryTransfer.click();
 await updatedStock;
 await expect(retryTransfer).toHaveCount(0);
 expect(transferAttempts).toHaveLength(2);
 expect(transferAttempts[1]).toEqual(transferAttempts[0]);
 expect(writes).toBe(priorWrites+2);
 expect([stock,moved]).toEqual([3000000n,2000000n]);
 await expect(stockPage.locator('.stock-table').getByRole('cell',{name:'5',exact:true})).toBeVisible();
 const stockGodown=stockPage.getByRole('combobox',{name:l('গোডাউন','गोदाम','Godown'),exact:true});
 await stockGodown.selectOption(shop);
 await expect(stockPage.getByRole('cell',{name:'2',exact:true})).toBeVisible();
 await stockGodown.selectOption(warehouse);
 await expect(stockPage.getByRole('cell',{name:'3',exact:true})).toBeVisible();
 const findItem=stockPage.getByRole('textbox',{name:l('আইটেম খুঁজুন','आइटम खोजें','Find item'),exact:true});
 await findItem.fill('No matching fixture item');
 await expect(stockPage.locator('.stock-table').getByRole('button',{name:'Feed',exact:true})).toHaveCount(0);
 await findItem.fill('F');
 await expect(stockPage.locator('.stock-table').getByRole('button',{name:'Feed',exact:true})).toBeVisible();
 await expect(stockPage.locator('.stock-table').getByRole('cell',{name:'3',exact:true})).toBeVisible();
 expect([stock,moved]).toEqual([3000000n,2000000n]);
 const beforeDetail=writes;
 await stockPage.locator('.stock-table').getByRole('button',{name:'Feed',exact:true}).click();
 const itemLedger=page.locator('.ledger-explorer');
 await expect(itemLedger.getByRole('heading',{name:'Feed',exact:true})).toBeVisible();
 const itemStocks=itemLedger.locator('.item-stock');
 await expect(itemStocks.getByRole('row').filter({hasText:'Main'})).toContainText('3 kg');
 await expect(itemStocks.getByRole('row').filter({hasText:'Shop'})).toContainText('2 kg');
 await itemLedger.getByRole('button',{name:l('তালিকায় ফিরুন','सूची पर लौटें','Back to list'),exact:true}).click();
 await expect(itemLedger).toHaveCount(0);
 await expect(stockPage.locator('.stock-table').getByRole('cell',{name:'5',exact:true})).toBeVisible();
 expect(writes).toBe(beforeDetail);
 await page.evaluate(()=>document.fonts.ready);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:test.info().outputPath('stock-values-'+language+'.png'),fullPage:true});
 await page.getByLabel(menu).click();await page.locator('.workspace-menu-panel').getByRole('button',{name:booksLabels[language].ledger,exact:true}).click();
 const payment=page.locator('.workspace-settings').filter({has:page.getByRole('heading',{name:l('জমা / পেমেন্ট','जमा / भुगतान','Receive / pay'),exact:true})});
 await payment.getByRole('combobox',{name:l('পার্টি','पार्टी','Party'),exact:true}).selectOption(party);await payment.getByLabel(l('টাকা','रकम','Amount'),{exact:true}).fill('25.50');await expect(payment.locator('.outstanding-preview')).toContainText('₹74.50');
 await payment.getByRole('combobox',{name:l('ধরন','प्रकार','Type'),exact:true}).selectOption('payment');await payment.getByRole('combobox',{name:l('পার্টি','पार्टी','Party'),exact:true}).selectOption(party);await payment.getByLabel(l('টাকা','रकम','Amount'),{exact:true}).fill('60');await expect(payment.locator('.outstanding-preview')).toContainText('₹10.00');
 await payment.getByRole('combobox',{name:l('ধরন','प्रकार','Type'),exact:true}).selectOption('expense');await payment.getByRole('combobox',{name:l('কাকে দেওয়া','किसे दिया','Paid to'),exact:true}).selectOption(profileId);await payment.getByLabel(l('টাকা','रकम','Amount'),{exact:true}).fill('200');await expect(payment.locator('.outstanding-preview')).toContainText('₹800.00');
 await page.evaluate(()=>document.fonts.ready);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:test.info().outputPath('outstanding-'+language+'.png'),fullPage:true});
 const inv=inventoryCopy[language];
 await page.getByLabel(menu).click();
 await page.locator('.workspace-menu-panel').getByRole('button',{name:booksLabels[language]['all-ledgers'],exact:true}).click();
 await page.getByRole('button',{name:l('গোডাউন ও স্টক','गोदाम और स्टॉक','Godown & stock'),exact:true}).click();
 const inventory=page.getByRole('region',{name:inv.title});
 await expect(inventory.locator('.stock-workspace tfoot')).toContainText('₹150.00');
 // The production shell hides the subpanel tabs. Its inactive cards must not
 // enter the DOM; the standalone Inventory test covers opening/paging History.
 await expect(inventory.locator('article.inventory-stock')).toHaveCount(0);
 });
}
