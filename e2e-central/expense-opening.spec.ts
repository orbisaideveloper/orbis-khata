import { expect, test } from '@playwright/test'
import { defaultSettings } from '../src/accounting/workspace-contract'
import { emptyProfiles, profileCommand, runProfiles, type ProfileCommand } from '../src/expense-profiles/model'
import { emptyStatementRelay } from './statement-relay-fixture'

test('scheduled expense opening advance saves exactly without a cash posting', async ({ page }) => {
 const day = '2026-11-30'
 const company = { id: '22222222-2222-4222-8222-222222222222', name: 'Expense opening fixture' }
 const actor = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
 const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' }
 let accounts = emptyProfiles()
 const mutations: ProfileCommand[] = []
 const posts: unknown[] = []
 await page.clock.setFixedTime(new Date(day + 'T10:00:00Z'))
 await page.addInitScript(customer => {
  localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now()+3600000 }))
  localStorage.setItem('orbis-khata-ui-language-v1', 'en')
 }, actor)
 await page.route('https://admin.example.test/**', route => route.fulfill({ headers: cors, json: { version:'orbis.customer.v1', customer:actor } }))
 await page.route('https://data.example.test/**', async route => {
  if (await emptyStatementRelay(route)) return
  if (route.request().method()==='OPTIONS') return route.fulfill({ headers:cors,status:204 })
  const { operation, input } = route.request().postDataJSON()
  let data: unknown
  switch (operation) {
   case 'companies': data=[company];break
   case 'retired-companies': data=[];break
   case 'masters': data={parties:[],items:[]};break
   case 'expense-report': data={balances:{},categories:[],bills:[],entries:[],count:0};break
   case 'report': data={parties:[],entries:[],balances:{},ledger_balances:{},count:0,as_of:day};break
   case 'inventory-report': data={items:[],warehouses:[],stocks:[],documents:[],count:0};break
   case 'workspace': expect(input.action).toBe('settings');data=defaultSettings();break
   case 'expense-profiles':
    expect(input.company).toBe(company.id)
    expect(profileCommand(input)).toBe(true)
    if(input.action!=='list')mutations.push(input)
    accounts=await runProfiles(accounts,input as ProfileCommand,async row=>{posts.push(row)})
    data=accounts
    break
   default: throw new Error('Unexpected operation '+operation)
  }
  await route.fulfill({headers:cors,json:{data}})
 })
 const expenses=page.getByRole('region',{name:'Business expenses',exact:true})
 const category=expenses.getByLabel('Category',{exact:true})
 const payee=expenses.getByLabel('Paid to / owed to',{exact:true})
 const opening=expenses.getByText('Opening balance',{exact:true})
 const amount=expenses.getByLabel('Profile opening amount',{exact:true})
 const direction=expenses.getByLabel('Profile opening direction',{exact:true})
 const date=expenses.getByLabel('Profile opening date',{exact:true})
 const save=expenses.getByRole('button',{name:'Save',exact:true})
 const worker=expenses.getByRole('button',{name:/Fixture supplier/})
 async function openSchedules() {
  await page.getByLabel('More options').click()
  await page.locator('.workspace-menu-panel').getByRole('button',{name:'Expenses',exact:true}).click()
  await category.fill('Services')
  await payee.fill('Fixture supplier')
  await expenses.getByRole('checkbox',{name:'Track monthly / scheduled payments'}).check()
 }
 await page.goto('/')
 await page.getByRole('button',{name:/Khata Boi.*Open/}).click()
 await openSchedules()
 await expect(amount).toBeHidden()
 await opening.click()
 await expect(direction).toHaveValue('due')
 await direction.selectOption('advance')
 await amount.fill('250.75')
 await date.fill('2026-11-20')
 await opening.click()
 await expect(amount).toBeHidden()
 await opening.click()
 await expect(direction).toHaveValue('advance')
 await expect(amount).toHaveValue('250.75')
 await expect(date).toHaveValue('2026-11-20')
 expect(mutations).toEqual([])
 await expenses.getByLabel('Expense schedule',{exact:true}).selectOption('VARIABLE')
 await expenses.getByLabel('Schedule start',{exact:true}).fill('2026-12-01')
 await save.click()
 await expect(worker).toBeVisible()
 expect(mutations).toEqual([expect.objectContaining({action:'save',company:company.id,profile:expect.objectContaining({name:'Fixture supplier',opening:'-25075',openingDate:'2026-11-20'})})])
 const profile=accounts.profiles[0]
 expect(profile).toMatchObject({opening:'-25075',openingDate:'2026-11-20'})
 expect(posts).toEqual([])
 await page.reload()
 await openSchedules()
 await worker.click()
 await expect(expenses.getByText('Advance: ₹250.75',{exact:true})).toBeVisible()
 await expenses.getByRole('button',{name:'Edit',exact:true}).click()
 await opening.click()
 await expect(direction).toHaveValue('advance')
 await expect(amount).toHaveValue('250.75')
 await expect(date).toHaveValue('2026-11-20')
 await amount.fill('999')
 await expenses.getByRole('button',{name:'Cancel',exact:true}).click()
 await expect(expenses.getByText('Advance: ₹250.75',{exact:true})).toBeVisible()
 expect(accounts.profiles).toEqual([profile])
 expect(mutations).toHaveLength(1)
 expect(posts).toEqual([])
})
