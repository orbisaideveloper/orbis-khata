import {expect,test} from '@playwright/test'
import {emptyStatementRelay} from './statement-relay-fixture'
import {defaultSettings} from '../src/accounting/workspace-contract'
test('isolated expense invoice captures description category payment and exact print paper',async({page})=>{
 const actor={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'},company='22222222-2222-4222-8222-222222222222',party='33333333-3333-4333-8333-333333333333'
 const writes:Record<string,unknown>[]=[]
 const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(actor=>{localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer:actor,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
 const printed:string[]=[];Object.defineProperty(window,'orbisPrintedPaper',{value:printed});const obs=new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.srcdoc)printed.push(node.srcdoc)});obs.observe(document,{childList:true,subtree:true})
 },actor)
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer:actor}}))
 await page.route('https://data.example.test/**',async r=>{
  if(await emptyStatementRelay(r))return
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
  const {operation,input}=r.request().postDataJSON();let data:unknown=null
  if(operation==='inventory-report')data={stocks:[],items:[],warehouses:[],documents:[],count:0}
  if(operation==='party-balance')data='0'
  if(operation==='workspace'){
   if(input.action==='settings')data=defaultSettings()
   if(input.action==='number-preview')data='7'
   if(input.action==='invoice-save'){writes.push(input.command);data={id:input.command.id,reference:'7'}}
  }
  await r.fulfill({headers,json:{data}})
 })
 await page.goto('/e2e-central/fixtures/legacy-expense-invoice.html')
 const invoice=page.locator('.invoice-page')
 await expect(invoice.getByLabel('Bill number',{exact:true})).toHaveValue('7')
 await invoice.getByRole('combobox',{name:'Party',exact:true}).selectOption(party)
 await invoice.locator('label').filter({hasText:'Expense account'}).locator('input').fill('Rent fixture')
 await invoice.locator('label').filter({hasText:'Payment'}).locator('select').selectOption('bank')
 await invoice.getByLabel('Description 1',{exact:true}).fill('Workshop rent')
 await invoice.getByLabel('Quantity 1',{exact:true}).fill('2')
 await invoice.getByLabel('Amount 1',{exact:true}).fill('125.50')
 await invoice.locator('input[type=date]').fill('2026-10-22')
 await invoice.getByRole('button',{name:'Review bill',exact:true}).click()
 const review=page.locator('.bill-review')
 await expect(review).toContainText('Workshop rent');await expect(review).toContainText('₹125.50');expect(writes).toEqual([])
 await review.getByRole('button',{name:'Confirm & save',exact:true}).click()
 await expect(page.getByText('Bill saved.',{exact:true})).toBeVisible()
 expect(writes).toHaveLength(1);expect(writes[0]).toMatchObject({action:'expense',command:{company,date:'2026-10-22',amount:'12550',category:'Rent fixture',payee:'Expense supplier',method:'bank'},lines:[{description:'Workshop rent',quantity:'2000000',rate:'6275'}]})
 await review.locator('.bill-print-button').click()
 await expect.poll(()=>page.evaluate(()=>Reflect.get(window,'orbisPrintedPaper').length)).toBe(1)
 const paper=await page.evaluate(()=>Reflect.get(window,'orbisPrintedPaper')[0])
 expect(paper).toContain('Workshop rent');expect(paper).toContain('₹125.50');expect(paper).not.toContain('Confirm &amp; save');expect(writes).toHaveLength(1)
})
