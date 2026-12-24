import {expect,test} from '@playwright/test'
import {runLottery} from '../src/lottery/service'

test('owner historical Grid saves one scoped correction and preserves subsequent statement amounts',async({page})=>{
 test.setTimeout(90_000)
 const owner='11111111-1111-7111-8111-111111111111'
 const date='2026-12-15',today='2026-12-24'
 const now=()=>new Date(today+'T10:00:00Z')
 let state:unknown={}
 const run=async(method:string,payload:Record<string,unknown>,operationId=crypto.randomUUID())=>{
  const result=await runLottery(state,{method,payload,operationId},owner,now)
  state=result.state
  return result.result
 }
 const org=await run('createOrganization',{name:'Historical synthetic'})
 const seller=await run('createParty',{organizationId:org.id,name:'Seller history',partyType:'SELLER',ticketRatePaise:'1000'})
 const stockist=await run('createParty',{organizationId:org.id,name:'Stockist history',partyType:'STOCKIST',ticketRatePaise:'500'})
 await run('saveDailyStockistEntry',{organizationId:org.id,partyId:stockist.id,occurredAt:date,purchaseQuantity:'200',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
 const quantities={organizationId:org.id,partyId:seller.id,occurredAt:date,dispatchQuantity:'100',morningReturnQuantity:'10',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'}
 await run('recordSale',quantities)
 await run('recordSale',{...quantities,occurredAt:today,dispatchQuantity:'20',morningReturnQuantity:'0'})
 const receipt=await run('recordPayment',{organizationId:org.id,partyId:seller.id,occurredAt:date,direction:'RECEIPT',totalAmountPaise:'50000',methodSplit:{cashPaise:'50000'}})
 const payable=await run('recordPayment',{organizationId:org.id,partyId:stockist.id,occurredAt:date,direction:'PAYMENT',totalAmountPaise:'5000',methodSplit:{cashPaise:'5000'}})
 let writes=0
 let unavailableProjection=false
 await page.clock.setFixedTime(now())
 await page.exposeFunction('callLottery',async(method:string,payload:Record<string,unknown>)=>{
  if(method==='correctPartyDay'){
   writes++
   return run(method,payload,String(payload.nativeDayOperationId))
  }
  expect(['listOrganizations','getWorkspace']).toContain(method)
  const result=await run(method,payload)
  return method==='getWorkspace'?{...result,organization:unavailableProjection?{...result.organization,name:'x'.repeat(600)}:result.organization,serviceCapabilities:{...result.serviceCapabilities,partyDayCorrectionV1:true}}:result
 })
 await page.goto('/e2e-central/fixtures/owner-day-correction.html')
 await expect(page.getByLabel('Accounting organization')).toContainText('Historical synthetic')
 await page.getByLabel('Accounting organization').selectOption(org.id)
 await page.getByRole('button',{name:'Ledger',exact:true}).click()
 await page.getByLabel('Ledger Party').selectOption(seller.id)
 await page.getByRole('button',{name:'Month',exact:true}).click()
 const statement=page.getByRole('region',{name:'Lottery ledger',exact:true})
 await expect(statement.getByText('Closing balance:').locator('..')).toContainText('₹600.00')
 await statement.getByRole('button',{name:'15/12/26'}).click()
 const dialog=page.getByRole('dialog',{name:'Owner day entry'})
 const cash=dialog.getByLabel(receipt.payment.reference+' Cash',{exact:true})
 await expect(cash).toHaveValue('500.00')
 await expect(cash).toBeDisabled()
 await expect(dialog.getByRole('button',{name:'Save',exact:true})).toHaveCount(0)
 await dialog.getByRole('button',{name:'Edit',exact:true}).click()
 await dialog.getByLabel('Seller history morning return').fill('9')
 await cash.fill('0')
 expect(writes).toBe(0)
 page.once('dialog',async warning=>{expect(warning.message()).toContain('Leave without saving');await warning.dismiss()})
 await dialog.getByRole('button',{name:'Back',exact:true}).click()
 await expect(dialog).toBeVisible()
 await expect(cash).toHaveValue('0')
 page.once('dialog',async warning=>{expect(warning.message()).toContain('Leave without saving');await warning.dismiss()})
 await page.keyboard.press('Escape')
 await expect(dialog).toBeVisible()
 await dialog.getByRole('button',{name:'Save',exact:true}).click()
 await expect(dialog.getByText('Correction saved',{exact:true})).toBeVisible()
 expect(writes).toBe(1)
 await expect(dialog.getByText('Closing balance:',{exact:false})).toContainText('₹910.00')
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true)
 await page.screenshot({path:test.info().outputPath('owner-corrected-grid.png')})
 await dialog.getByRole('button',{name:'Back',exact:true}).click()
 await expect(statement.getByText('Closing balance:').locator('..')).toContainText('₹1,110.00')
 await expect(statement.getByRole('button',{name:'24/12/26'}).locator('xpath=ancestor::tr')).toContainText('₹1,110.00')
 const w=await run('getWorkspace',{organizationId:org.id})
 expect(w.sales.filter((row:{partyId:string})=>row.partyId===seller.id)).toHaveLength(2)
 // Stockist selection must display only its own full day grid.
 await page.getByLabel('Ledger Book',{exact:true}).selectOption('stockist')
 await page.getByLabel('Ledger Party').selectOption(stockist.id)
 await page.getByRole('button',{name:'Month',exact:true}).click()
 // Date-group control is the established LedgerStatement path.
 const day=page.getByRole('button',{name:/15.*Dec|15\/12\/26|15\/12\/2026/i})
 await day.first().click()
 await expect(dialog.getByLabel('Stockist history purchase')).toHaveValue('200')
 await expect(dialog.getByLabel('Stockist history purchase')).toBeDisabled()
 await expect(dialog.getByLabel('Seller history dispatch')).toHaveCount(0)
 await expect(dialog.getByLabel(payable.payment.reference+' Cash')).toHaveValue('50.00')
 await dialog.getByRole('button',{name:'Edit',exact:true}).click()
 await dialog.getByLabel('Stockist history morning return').fill('1')
 await dialog.getByLabel(payable.payment.reference+' Cash').fill('25')
 await dialog.getByRole('button',{name:'Save',exact:true}).click()
 await expect(dialog.getByText('Correction saved',{exact:true})).toBeVisible()
 await expect(dialog.getByText('Closing balance:',{exact:false})).toContainText('₹970.00')
 expect(writes).toBe(2)
 await page.screenshot({path:test.info().outputPath('stockist-corrected-grid.png')})
 await dialog.getByRole('button',{name:'Back',exact:true}).click()
 const after=await run('getWorkspace',{organizationId:org.id})
 expect(after.stockistEntries[0]).toMatchObject({morningReturnQuantity:'1',netPayablePaise:'99500'})
 expect(after.summary.stock.closing).toBe('88')
 // An invalid statement projection must not remove access to original ledger.
 unavailableProjection=true
 await page.getByLabel('Ledger Book',{exact:true}).selectOption('seller')
 await page.getByLabel('Ledger Party').selectOption(seller.id)
 await page.getByRole('button',{name:'Refresh accounting workspace'}).click()
 await page.getByRole('button',{name:'Open transaction details',exact:true}).click()
 await expect(page.getByText('Corrections / Drafts',{exact:true})).toBeVisible()
 await expect(page.locator('details[open]').getByRole('table')).toBeVisible()
})
