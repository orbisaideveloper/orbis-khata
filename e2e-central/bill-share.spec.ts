import { emptyStatementRelay } from './statement-relay-fixture';
import {defaultSettings} from '../src/accounting/workspace-contract';
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
test('bill settings stay collapsed and export the selected Bengali invoice as a PDF', async ({ page }) => {
    test.setTimeout(60000);
    const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' };
    const company = { id: '22222222-2222-4222-8222-222222222222', name: 'পরীক্ষার দোকান' };
    const party = { id: '33333333-3333-4333-8333-333333333333', company: company.id, name: 'গোপাল ডেইরি', kind: 'supplier', phone: '', email: '', address: '', receivable: '0', payable: '0', credit_limit: null, credit_days: null, opening_amount: '0', opening_side: 'none', opening_date: '', opening_account: 'payable' };
    const item = { id: '44444444-4444-4444-8444-444444444444', company: company.id, name: 'দুধ', unit: 'litre', code: '', default_rate: '5000' };
    const warehouse = { id: '55555555-5555-4555-8555-555555555555', name: 'Main' };
    const headers = { 'access-control-allow-origin': 'http://127.0.0.1:4187', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' };
    await page.addInitScript(({ customer }) => {
        const shares: { title?: string; name: string; type: string; sha: string }[] = [];
        Object.defineProperty(window, 'orbisTestBillShares', { value: shares });
        Object.defineProperty(navigator, 'canShare', { configurable: true, value: (data: ShareData) => data.files?.length === 1 && data.files[0].type === 'application/pdf' });
        Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: ShareData) => {
            const file = data.files?.[0];
            if (!file) throw new Error('No PDF file received');
            const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
            shares.push({title:data.title,name:file.name,type:file.type,sha:Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,'0')).join('')});
            throw new DOMException('Cancelled by fixture', 'AbortError');
        } });
        localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }));
        localStorage.setItem('orbis-khata-ui-language-v1', 'en');
    }, { customer });
    await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer } }));
    let savedBill: Record<string, any> | null = null
    const numberRequests: unknown[] = [], inventoryReads: unknown[] = [], corrections:unknown[]=[];
    let saveRequests = 0;
  await page.route('https://data.example.test/**', async (route) => {
        if(await emptyStatementRelay(route)) return;

        if (route.request().method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers });
            return;
        }
        const { operation, input } = route.request().postDataJSON()
    if(operation==='inventory-report')inventoryReads.push(input);
    if(operation==='workspace'&&input.action==='correct'){corrections.push(input);return route.fulfill({headers,status:400,json:{code:'UNEXPECTED_CORRECTION'}});}
    if(operation==='workspace'&&input.action==='number-preview'){
        numberRequests.push(input);
        if(numberRequests.length===1){
            await route.fulfill({headers,status:503,json:{error:'number temporarily unavailable'}});
            return;
        }
    }
    if(operation==='workspace'&&input.action==='invoice-save'){saveRequests++;savedBill=input.command.bill;}
        const results: Record<string, unknown> = {
            companies: [company], masters: { parties: [party], items: [item] },
            report: { balances: {}, ledger_balances: {}, parties: [party], entries: [], count: 0 },
            'inventory-report': { items: [item], warehouses: [warehouse], stocks: [], documents: [], count: 0 },
            'expense-report': { balances: {}, categories: [], bills: [], entries: [], count: 0 },
            workspace: operation==='workspace'&&input.action==='number-preview'?'1':operation==='workspace'&&input.action==='settings'?{...defaultSettings(),invoice:{template:'modern',name:'',details:''}}:null, 'retired-companies': [], 'party-balance': '0', 'inventory-post': 'saved',
        };
        if(operation==='workspace'&&input.action==='invoice-save')results.workspace={id:savedBill?.id,reference:'1'};
        if(savedBill){const voucher={id:savedBill.id,party_id:party.id,party_name:party.name,kind:'purchase',effective_date:savedBill.date,amount_minor:'10000',debit_account:'purchases',credit_account:'payable',reference:savedBill.reference,note:'',reversed:false};results.report={balances:{},ledger_balances:{payable:{opening:'0',closing:'-6000'}},parties:[party],entries:[{...voucher,id:'old',reversed:true,reverses_id:null},{...voucher,id:'reverse',kind:'reversal',reverses_id:'old',debit_account:'payable',credit_account:'purchases'},voucher,{...voucher,id:'linked',kind:'payment',debit_account:'payable',credit_account:'cash',amount_minor:'4000',note:'Payment with bill',reverses_id:null}],count:4};if(operation==='workspace'&&input.action==='detail')results.workspace={voucher,bill:{...savedBill,total:'10000'},payments:[],company_name:company.name,party_name:party.name,item_names:{[item.id]:item.name}};}
    expect(Object.hasOwn(results, operation)).toBe(true);
        await route.fulfill({ headers, json: { data: results[operation] } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Khata Boi.*Open/ }).click();
    await page.getByRole('button', { name: 'Purchase', exact: true }).click();
    await expect(page.getByLabel('Modern')).not.toBeVisible();
    await expect(page.getByText('Bill settings',{exact:true})).toHaveCount(0);
    const numberAlert = page.getByRole('alert').filter({hasText:'Bill number or settings unavailable.'});
    await expect(numberAlert).toBeVisible();
    await expect(page.getByLabel('Bill number',{exact:true})).toHaveValue('');
    expect(numberRequests).toHaveLength(1);
    expect(saveRequests).toBe(0);
    await numberAlert.getByRole('button',{name:'Retry number',exact:true}).click();
    await expect(page.getByLabel('Bill number',{exact:true})).toHaveValue('1');
    await expect(numberAlert).toHaveCount(0);
    expect(numberRequests).toEqual([numberRequests[0],numberRequests[0]]);
    expect(numberRequests[0]).toMatchObject({company:company.id,kind:'purchase',action:'number-preview'});
    expect(saveRequests).toBe(0);
    await expect(page.getByLabel('Bill number',{exact:true})).toHaveAttribute('readonly','');
    await page.getByRole('combobox', { name: 'Party', exact: true }).selectOption(party.id);
    await page.getByLabel('Item name 1', { exact: true }).selectOption(item.id);
    await page.getByLabel('Quantity 1', { exact: true }).click();await page.keyboard.type('2');await expect(page.getByLabel('Quantity 1',{exact:true})).toHaveValue('2');
    const entryBox=await page.locator('.invoice-page').boundingBox();expect(entryBox!.height).toBeLessThan(page.viewportSize()!.height);
    await page.screenshot({path:test.info().outputPath('compact-invoice-entry.png'),fullPage:true});
    expect(await page.locator('.invoice-table').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.getByRole('button', { name: 'Review bill', exact: true }).click();
    await expect(page.locator('.bill-template-modern')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm & save', exact: true }).click();
    await expect(page.getByText('Bill saved.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Share bill', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open PDF', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Prepare bill PDF', exact: true }).click();
    const button = page.getByRole('button', { name: 'Open PDF', exact: true });
    await expect(button).toBeVisible({ timeout: 30000 });
    await page.evaluate(() => { window.open = () => null; }); // Exercise the supported popup-blocked download fallback.
    const downloaded = page.waitForEvent('download');
    await button.click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toMatch(/\.pdf$/u);
    const pdfPath=test.info().outputPath('bill.pdf');
    await file.saveAs(pdfPath);
    const pdf=await readFile(pdfPath);
    expect(pdf.subarray(0,5).toString()).toBe('%PDF-');
    await page.getByRole('button',{name:'Share bill',exact:true}).click();
    const shareCalls=()=>page.evaluate(()=>Reflect.get(window,'orbisTestBillShares'));
    await expect.poll(shareCalls).toEqual([{
        title:expect.any(String),name:file.suggestedFilename(),type:'application/pdf',
        sha:createHash('sha256').update(pdf).digest('hex'),
    }]);
    await expect(button).toBeEnabled();
    await expect(page.getByText('Could not prepare or share the PDF.',{exact:false})).toHaveCount(0);
    expect(saveRequests).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  await page.getByLabel('More options').click()
  await page.locator('.workspace-menu-panel').getByRole('button',{name:'Ledger',exact:true}).click()
  await page.getByRole('button',{name:new RegExp(party.name+' Party')}).click()
  await expect(page.locator('.professional-ledger tbody tr')).toHaveCount(1)
  await expect(page.locator('.professional-ledger tfoot')).toContainText('₹100.00')
  await expect(page.locator('.professional-ledger tfoot')).toContainText('₹40.00')
  await expect(page.locator('.professional-ledger tfoot')).toContainText('−₹60.00')
  const ledgerDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel', exact: true }).click();
  const ledgerFile = await ledgerDownload;
  const exported = unzipSync(await readFile((await ledgerFile.path())!));
  const sheet = strFromU8(exported['xl/worksheets/sheet1.xml']);
  expect(sheet).toContain('r="E6" t="inlineStr"><is><t xml:space="preserve">₹100.00<');
  expect(sheet).toContain('r="F6" t="inlineStr"><is><t xml:space="preserve">₹40.00<');
  expect(sheet).toContain('r="G6" t="inlineStr"><is><t xml:space="preserve">−₹60.00<');
  await page.locator('.professional-ledger tbody td:nth-child(2) button').click()
  const dialog=page.getByRole('dialog',{name:'Entry details'})
  await expect(dialog.locator('.record-items table')).toBeVisible()
  const preview=dialog.getByText('Print preview',{exact:true});
  const paper=dialog.locator('.record-print-preview .bill-template-modern');
  await expect(paper).toBeHidden();
  await preview.click();
  await expect(paper).toBeVisible();
  await expect(paper).toContainText('Purchase invoice');
  await expect(paper).toContainText(item.name);
  await expect(paper).toContainText('₹100.00');
  await preview.click();
  await expect(paper).toBeHidden();
  const stockLink=dialog.getByRole('button',{name:item.name,exact:true});
  await stockLink.click();
  const drilled=dialog.getByRole('region',{name:'Ledger',exact:true});
  await expect(drilled.getByRole('heading',{name:item.name,exact:true})).toBeVisible();
  await expect(drilled.getByText('Unit: litre',{exact:true})).toBeVisible();
  expect(inventoryReads).toContainEqual({company:company.id,from:'0001-01-01',to:savedBill?.date,offset:0});
  await drilled.getByRole('button',{name:'Back to list',exact:true}).click();
  await expect(stockLink).toBeVisible();
  await expect(drilled).toHaveCount(0);
  const pageBox=await dialog.boundingBox();expect(pageBox?.x).toBe(0);expect(pageBox?.width).toBe(page.viewportSize()?.width)
  await expect(page.locator('.professional-ledger thead th').last()).toHaveText('Actions')
  await expect(page.locator('.professional-ledger tbody td').first()).toHaveText(/\d{2}\.\d{2}\.\d{2}/)
  await expect(dialog.getByLabel('Quantity',{exact:true})).toHaveCount(0)
  expect(await page.evaluate(()=>document.body.style.overflow)).toBe('hidden')
  await dialog.getByRole('button',{name:'Edit',exact:true}).click()
  await expect(dialog.getByLabel('Quantity',{exact:true})).toBeVisible()
  await expect(dialog.locator('fieldset')).toHaveCount(0)
  await expect(dialog.getByLabel('Received / paid',{exact:true})).toBeVisible()
  await dialog.getByLabel('Quantity',{exact:true}).fill('3');
  await expect(dialog.locator('.record-edit-lines tbody tr')).toContainText('₹150.00');
  await dialog.getByLabel('Less / discount',{exact:true}).fill('5');
  const settlement=dialog.locator('.record-settlement');
  await expect(settlement.getByText('₹145.00',{exact:true}).first()).toBeVisible();
  await dialog.getByLabel('Received / paid',{exact:true}).fill('40');
  await expect(settlement).toContainText(/Remaining\s*₹105\.00/);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  expect(corrections).toHaveLength(0);expect(saveRequests).toBe(1);
  await page.locator('.professional-ledger tbody td:nth-child(2) button').click();
  await expect(dialog.locator('.record-items tfoot')).toContainText('₹100.00');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  expect(await page.evaluate(()=>document.body.style.overflow)).not.toBe('hidden')
  await page.getByRole('button',{name:'Back',exact:true}).click()
  await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible()
  await page.locator('.kh-brand').click()
  await expect(page.getByRole('heading',{name:'At a glance'})).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test('invoice row controls preserve date warehouse payment account and exact newly selected party',async({page})=>{
 const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
 const company={id:'22222222-2222-4222-8222-222222222222',name:'Invoice fixture'}
 const first={id:'33333333-3333-4333-8333-333333333333',company:company.id,name:'Original party',kind:'customer',phone:'',email:'',address:'',receivable:'0',payable:'0',credit_limit:null,credit_days:null,opening_amount:'0',opening_side:'none',opening_date:'',opening_account:'receivable'}
 const item={id:'44444444-4444-4444-8444-444444444444',company:company.id,name:'Milk',unit:'litre',code:'',default_rate:'5000'}
 const warehouses=[{id:'55555555-5555-4555-8555-555555555555',name:'Main'},{id:'66666666-6666-4666-8666-666666666666',name:'Depot'}]
 let parties=[first];const masterWrites:Record<string,any>[]=[],bills:Record<string,any>[]=[],numbers:unknown[]=[],reads:unknown[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(actor=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));localStorage.setItem('orbis-khata-ui-language-v1','en')},actor)
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async r=>{
  if(await emptyStatementRelay(r))return
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
  const {operation,input}=r.request().postDataJSON();let data:unknown=null
  if(operation==='companies')data=[company]
  if(operation==='masters')data={parties,items:[item]}
  if(operation==='report')data={balances:{},ledger_balances:{},parties,entries:[],count:0}
  if(operation==='inventory-report'){reads.push(input);data={items:[item],warehouses,stocks:warehouses.map(w=>({item:item.id,warehouse:w.id,closing:'100000000'})),documents:[],count:0}}
  if(operation==='expense-report')data={balances:{},categories:[],bills:[],entries:[],count:0}
  if(operation==='party-balance')data='0'
  if(operation==='party-save'){masterWrites.push(input);expect(input.company).toBe(company.id);parties=[...parties,input];data=input.id}
  if(operation==='workspace'){
   if(input.action==='settings')data=defaultSettings()
   if(input.action==='number-preview'){numbers.push(input);data='9'}
   if(input.action==='invoice-save'){bills.push(input.command);data={id:input.command.bill.id,reference:'9'}}
  }
  await r.fulfill({headers,json:{data}})
 })
 await page.goto('/');await page.getByRole('button',{name:/Khata Boi.*Open/}).click();await page.getByRole('button',{name:'Sale',exact:true}).click()
 const invoice=page.locator('.invoice-page')
 await expect(invoice.getByLabel('Bill number',{exact:true})).toHaveValue('9')
 await invoice.getByRole('button',{name:/Add party/}).click();await page.getByLabel('Name',{exact:true}).fill('Cancelled party');await page.getByRole('button',{name:'Cancel',exact:true}).click()
 expect(masterWrites).toEqual([]);await expect(invoice).toBeVisible()
 await invoice.getByRole('button',{name:/Add party/}).click();await page.getByLabel('Name',{exact:true}).fill('New invoice party');await page.getByRole('button',{name:'Save',exact:true}).click()
 await expect(invoice.getByRole('combobox',{name:'Party',exact:true})).toHaveValue(masterWrites[0].id);expect(masterWrites).toHaveLength(1)
 await invoice.locator('input[type=date]').fill('2026-10-22')
 await expect.poll(()=>numbers.some(x=>(x as any).date==='2026-10-22')).toBe(true)
 await expect.poll(()=>reads.some(x=>JSON.stringify(x)===JSON.stringify({company:company.id,from:'2026-10-22',to:'2026-10-22',offset:0}))).toBe(true)
 await invoice.locator('label').filter({hasText:'Godown'}).locator('select').selectOption(warehouses[1].id)
 await invoice.getByLabel('Item name 1',{exact:true}).selectOption(item.id);await invoice.getByLabel('Quantity 1',{exact:true}).fill('2');await invoice.getByLabel('Amount 1',{exact:true}).fill('125.50')
 await expect(invoice.locator('.invoice-table tfoot')).toContainText('₹125.50')
 await expect(invoice.getByRole('button',{name:'Remove 1',exact:true})).toBeDisabled()
 await invoice.locator('.memo-add-row').click();await expect(invoice.locator('tbody tr')).toHaveCount(2)
 page.once('dialog',d=>d.dismiss());await invoice.getByRole('button',{name:'Remove 2',exact:true}).click();await expect(invoice.locator('tbody tr')).toHaveCount(2)
 const accept=async(d:import('@playwright/test').Dialog)=>{await d.accept()};page.on('dialog',accept);await invoice.getByRole('button',{name:'Remove 2',exact:true}).click();page.off('dialog',accept);await expect(invoice.locator('tbody tr')).toHaveCount(1)
 await invoice.getByLabel('Received now',{exact:true}).fill('25.50');await invoice.locator('.bill-payment select').selectOption('bank')
 await invoice.locator('.invoice-notes summary').click();await invoice.locator('.invoice-notes textarea').fill('Exact invoice note')
 await expect(invoice.locator('.bill-payment')).toContainText('₹100.00')
 await invoice.getByRole('button',{name:'Review bill',exact:true}).click();expect(bills).toEqual([])
 await expect(page.locator('.bill-review')).toContainText('Exact invoice note')
 await page.locator('.bill-review').getByRole('button',{name:'Back',exact:true}).click();expect(bills).toEqual([])
 await page.getByRole('button',{name:'Sales invoice',exact:true}).click()
 await expect(invoice).toBeVisible();await invoice.locator('.memo-back').click();expect(bills).toEqual([])
 await page.reload();await page.getByRole('button',{name:'Sale',exact:true}).click()
 await invoice.getByRole('combobox',{name:'Party',exact:true}).selectOption(masterWrites[0].id);await invoice.locator('input[type=date]').fill('2026-10-22');await invoice.locator('label').filter({hasText:'Godown'}).locator('select').selectOption(warehouses[1].id)
 await invoice.getByLabel('Item name 1',{exact:true}).selectOption(item.id);await invoice.getByLabel('Quantity 1',{exact:true}).fill('2');await invoice.getByLabel('Amount 1',{exact:true}).fill('125.50');await invoice.getByLabel('Received now',{exact:true}).fill('25.50');await invoice.locator('.bill-payment select').selectOption('bank');await invoice.locator('.invoice-notes summary').click();await invoice.locator('.invoice-notes textarea').fill('Exact invoice note')
 await invoice.getByRole('button',{name:'Review bill',exact:true}).click();await page.getByRole('button',{name:'Confirm & save',exact:true}).click();await expect(page.getByText('Bill saved.',{exact:true})).toBeVisible()
 expect(bills).toHaveLength(1);expect(bills[0]).toMatchObject({paid:'2550',account:'bank',bill:{company:company.id,party:masterWrites[0].id,date:'2026-10-22',note:'Exact invoice note',lines:[{item:item.id,warehouse:warehouses[1].id,quantity:'2000000',rate:'6275'}]}})
})
