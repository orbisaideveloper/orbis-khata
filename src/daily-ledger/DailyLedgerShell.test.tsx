import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import DailyLedger from './DailyLedger'
import {DailyLedgerShell} from './DailyLedgerShell'
import type {LedgerShellLinks} from './shell-navigation'
import {post, type Command, type Entry} from './journal'
import type {LedgerStore} from './ledger-store'
import {recoverBusinessIntent, type BusinessIntent} from './business-intent'
import {today} from '../accounting/model'

const header = () => ({id:crypto.randomUUID(),version:1 as const,note:'Synthetic evidence',date:today()})
const person = () => post({...header(),kind:'person',name:'Synthetic Person'})
const currency='₹'
const layers = () => screen.getByRole('dialog')
const nav = () => within(screen.getByRole('navigation',{name:'Daily Ledger shortcuts'}))
const click = (name: string|RegExp, scope = screen) => fireEvent.click(scope.getByRole('button',{name}))
const clickIn = (name: string|RegExp) => fireEvent.click(within(layers()).getByRole('button',{name}))
const menu = () => {
  click('Open navigation')
  fireEvent.click(within(layers()).getByText('More options',{selector:'summary'}))
}
const entryContext = (direction:'Receive'|'Payment') => { menu(); clickIn(new RegExp('^'+direction+'\\s*›$','u')) }
const back = () => window.dispatchEvent(new Event('orbis-native-back',{cancelable:true}))

beforeEach(()=>{window.history.replaceState({khataView:'daily'},'')})
afterEach(()=>{cleanup();vi.restoreAllMocks();window.history.replaceState(null,'','/')})

function setup(initial:readonly Entry[] = [], overrides:Partial<LedgerStore>={}, web=false) {
  const links:LedgerShellLinks={
    onHome:vi.fn(),onModule:vi.fn(),onBackup:vi.fn(),onHelp:vi.fn(),settings:<p>Existing account settings</p>,
    modules:[{id:'daily',label:'Daily Ledger'},{id:'khata',label:'Khata Boi'}],
  }
  const journal=[...initial]
  const save=vi.fn(async(command:Command)=>{
    const original=command.kind==='loanRepay'?journal.find(row=>row.command.id===command.obligationId):undefined
    const entry=post(command,original)
    journal.unshift(entry)
    return entry
  })
  const list=vi.fn(async()=>[...journal])
  const store:LedgerStore={list,save,...overrides}
  const view=render(<DailyLedger store={store} language="en" shell={links} shellView={DailyLedgerShell} web={web}/>)
  return {links,store,list,save,journal,view}
}

const selectSection=(section:string,action:string)=>{
  menu()
  const heading=within(layers()).getByText(section,{selector:'summary',exact:true})
  fireEvent.click(heading)
  fireEvent.click(within(heading.closest('details')!).getByRole('button',{name:action}))
}

it('opens Monthly Budget overview and returns Home before opening categories',async()=>{
  const {save,view}=setup([person()])
  await screen.findByRole('region',{name:'Current balance'})
  selectSection('Monthly Budget','Budget overview')
  expect(view.container.querySelector('.daily-budget-dashboard')).toBeVisible()
  fireEvent.click(nav().getByRole('button',{name:'Home'}))
  expect(screen.getByRole('region',{name:'Current balance'})).toBeVisible()
  selectSection('Monthly Budget','Categories')
  expect(screen.getByRole('button',{name:'Budget categories'})).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

it('opens Monthly Budget bills, savings and transaction history',async()=>{
  const {save,view}=setup([person()])
  await screen.findByRole('region',{name:'Current balance'})
  selectSection('Monthly Budget','Monthly bills')
  expect(view.container.querySelector('.daily-panel')).toBeVisible()
  selectSection('Monthly Budget','Savings')
  expect(screen.getByRole('button',{name:'Set savings amount'})).toBeVisible()
  selectSection('Monthly Budget','Transaction history')
  expect(view.container.querySelector('.daily-history-scroll')??view.container.querySelector('.daily-ledger-filters')).toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
})

it('routes Debts & Dues filters, person details, native Back and transaction history',async()=>{
  const {save,view}=setup([person()])
  await screen.findByRole('region',{name:'Current balance'})
  selectSection('Debts & Dues','Receivables')
  expect(view.container.querySelector('button[data-direction="lend"]')).toHaveAttribute('aria-pressed','true')
  selectSection('Debts & Dues','Payables')
  expect(view.container.querySelector('button[data-direction="borrow"]')).toHaveAttribute('aria-pressed','true')
  selectSection('Debts & Dues','People')
  click(/Synthetic Person/)
  expect(view.container.querySelector('.daily-person-page')).toBeVisible()
  act(()=>{expect(back()).toBe(false)})
  expect(view.container.querySelector('.daily-person-page')).toBeNull()
  selectSection('Debts & Dues','Transaction history')
  expect(save).not.toHaveBeenCalled()
})

it('routes Business overview and collections without enabling writes',async()=>{
  const {save}=setup([person()])
  await screen.findByRole('region',{name:'Current balance'})
  selectSection('Simple Business Accounts','Business overview')
  expect(screen.getByText(/Separate business records and statements/)).toBeVisible()
  menu()
  const disabled=within(layers()).getByText('Simple Business Accounts',{selector:'summary'}).closest('details')!
  expect(disabled).not.toHaveAttribute('open')
  expect(within(layers()).queryByRole('button',{name:/Home/})).toBeNull()
  fireEvent.click(within(disabled).getByText('Simple Business Accounts'))
  expect(within(disabled).getByRole('button',{name:'Business statement'})).toBeDisabled()
  fireEvent.click(within(disabled).getByRole('button',{name:'Collections'}))
  expect(screen.getByRole('button',{name:'Collections'})).toHaveAttribute('aria-pressed','true')
  expect(screen.getByRole('button',{name:'+ Collection'})).toBeDisabled()
  expect(screen.getByRole('button',{name:'+ Expense'})).toBeDisabled()
  expect(screen.getByRole('region',{name:'Net cash profit'})).toHaveTextContent('—')
  expect(save).not.toHaveBeenCalled()
})

it('opens Reports and hands off backup, help and canonical settings',async()=>{
  const {save,links}=setup([person()])
  await screen.findByRole('region',{name:'Current balance'})
  menu()
  clickIn(/Reports/)
  expect(nav().queryByRole('button',{current:'page'})).not.toBeInTheDocument()
  const overview=screen.getByRole('region',{name:'All accounts overview'})
  for (const section of ['Budget','Debts & Dues','Simple Business Accounts']) {
    expect(within(overview).getByRole('heading',{name:section})).toBeVisible()
  }
  const weekly=screen.getByText('Weekly expense breakdown').closest('details')
  expect(weekly).not.toHaveAttribute('open')
  menu();clickIn(/Backup & Restore/)
  menu();clickIn(/Help & Tutorials/)
  expect(links.onBackup).toHaveBeenCalledOnce()
  expect(links.onHelp).toHaveBeenCalledOnce()
  menu();clickIn(/Settings/)
  expect(screen.getByText('Existing account settings')).toBeVisible()
  clickIn('Opening balance')
  expect(screen.getByRole('button',{name:/Opening balance · Cash/})).toBeVisible()
  fireEvent.click(nav().getByRole('button',{name:'Home'}))
  expect(screen.getByRole('region',{name:'Current balance'})).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

it('keeps the active module and hands off Khata and Main Home',async()=>{
  const {save,links}=setup([person()])
  await screen.findByRole('region',{name:'Current balance'})
  menu();clickIn(/^Modules/u);clickIn(/Daily Ledger/)
  expect(links.onModule).not.toHaveBeenCalled()
  menu();clickIn(/^Modules/u);clickIn('Khata Boi')
  expect(links.onModule).toHaveBeenCalledWith('khata')
  click('Home')
  expect(links.onHome).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
})

it('sets and validates monthly and custom periods using existing journal entries; ignores invalid route state',async()=>{
  const {view,save}=setup([post({...header(),kind:'income',wallet:'cash',amountMinor:'100500'})])
  expect(await screen.findByText(currency+'1,005.00',{selector:'.ms-cash'})).toBeVisible()
  fireEvent.click(view.container.querySelector('.dl-r3-toolbar .dl-r3-period')!)
  const month=layers().querySelector('input[type=month]')!
  fireEvent.change(month,{target:{value:'2025-01'}})
  clickIn('Apply')
  expect(view.container.querySelector('.ms-cash')).toHaveTextContent('₹0.00')
  fireEvent.change(screen.getByLabelText('Date range'),{target:{value:'range'}})
  const from=layers().querySelector('input[name=start]')!, to=layers().querySelector('input[name=end]')!
  fireEvent.change(from,{target:{value:'2025-12-31'}})
  fireEvent.change(to,{target:{value:'2025-12-01'}})
  clickIn('Apply')
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a valid date range.')
  fireEvent.change(to,{target:{value:today()}})
  clickIn('Apply')
  expect(view.container.querySelector('.ms-cash')).toHaveTextContent('₹1,005.00')
  act(()=>{
    window.history.replaceState({khataView:'daily',dailyLocation:{page:'not-a-route'}},'')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.getByRole('heading',{name:'Daily Ledger'})).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

it('selects the exact transaction context before any write and preserves the single receipt',async()=>{
  const who=person()
  const original=post({...header(),kind:'borrow',wallet:'cash',amountMinor:'3000',personId:who.command.id})
  const {save,view}=setup([original,who])
  await screen.findByRole('region',{name:'Current balance'})
  const groupAction=(group:string,label:string)=>{
    menu()
    const heading=within(layers()).getByText(group,{selector:'summary',exact:true})
    fireEvent.click(heading)
    fireEvent.click(within(heading.closest('details')!).getByRole('button',{name:label}))
  }
  groupAction('Monthly Budget','Income')
  expect(view.container.querySelector('form[data-flow=income]')).toBeVisible()
  act(()=>{expect(back()).toBe(false)})
  groupAction('Monthly Budget','Expenses')
  expect(view.container.querySelector('form[data-flow=expense]')).toBeVisible()
  act(()=>{back()})
  groupAction('Debts & Dues','Receive payment')
  expect(within(layers()).getByRole('button',{name:'Save'})).toBeDisabled()
  act(()=>{back()})
  groupAction('Debts & Dues','Make payment')
  act(()=>{back()})
  entryContext('Receive')
  clickIn('Monthly Budget')
  act(()=>{back()})
  entryContext('Payment')
  expect(within(layers()).getByRole('button',{name:'Simple Business Accounts'})).toBeDisabled()
  clickIn('Debts & Dues')
  const form=view.container.querySelector<HTMLFormElement>('.daily-form')!
  const saveButton=within(form).getByRole('button',{name:'Save'})
  expect(saveButton).toBeDisabled()
  fireEvent.change(form.querySelector('select')!,{target:{value:who.command.id}})
  expect(saveButton).toBeDisabled()
  fireEvent.change(form.querySelectorAll('select')[1],{target:{value:original.command.id}})
  fireEvent.change(form.querySelector('[name=amount]')!,{target:{value:'5.50'}})
  await act(async()=>{fireEvent.click(saveButton);fireEvent.click(saveButton)})
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'loanRepay',obligationId:original.command.id,amountMinor:'550'}))
  expect(view.container.querySelector('.ms-cash')).toHaveTextContent('₹24.50')
})

it('retries a failed list without exposing a write and closes overlays on native Back',async()=>{
  const list=vi.fn<LedgerStore['list']>().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce([])
  const h=setup([],{list})
  await screen.findByRole('alert')
  expect(screen.queryByRole('button',{name:/Money received Record income/})).toBeNull()
  entryContext('Receive')
  expect(within(layers()).getByRole('button',{name:'Monthly Budget'})).toBeDisabled()
  act(()=>{back()})
  click('Try again')
  await screen.findByRole('region',{name:'Current balance'})
  menu()
  act(()=>{expect(back()).toBe(false)})
  expect(screen.queryByRole('dialog')).toBeNull()
  const historyBack=vi.spyOn(window.history,'back').mockImplementation(()=>{})
  click('Back')
  expect(historyBack).toHaveBeenCalledOnce()
  expect(h.save).not.toHaveBeenCalled()
})

const businessParty = {...header(),kind:'businessParty',name:'Synthetic receipt party'} as const
const businessCategory = {...header(),kind:'businessCategory',direction:'receive',name:'Business income'} as const
const businessJournal = [post(businessParty),post(businessCategory)]

function inMemoryIntent() {
  let retained: BusinessIntent | undefined
  const clear=vi.fn(async (id:string) => {if (retained?.command.id===id) retained=undefined})
  const get=()=>retained
  const port = recoverBusinessIntent({
    read:async()=>retained,
    stage:async intent=>{if (retained) return false; retained=intent; return true},
    clear,
  })
  return {get,port,clear}
}

async function openBusinessReceipt() {
  await screen.findByRole('region',{name:'Current balance'})
  entryContext('Receive')
  clickIn('Simple Business Accounts')
  const save = await screen.findByRole('button',{name:'Save receipt'})
  await screen.findByRole('button',{name:'Synthetic receipt party'})
  click('Synthetic receipt party')
  fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'2.50'}})
  fireEvent.change(screen.getByLabelText('Category'),{target:{value:businessCategory.id}})
  return save
}

it('does not treat a mismatched receipt as a confirmed post and retries only the retained command', async () => {
  const intent=inMemoryIntent()
  const entries=[...businessJournal]
  const save=vi.fn(async (command:Command)=>{
    if (command.kind!=='businessCash') throw Error('not a cash command')
    if (save.mock.calls.length===1) return post({...command,amountMinor:'750'})
    const entry=post(command)
    entries.unshift(entry)
    return entry
  })
  setup(entries,{businessAccounts:true,businessIntents:intent.port, list:async()=>[...entries], save},true)
  fireEvent.click(await openBusinessReceipt())
  expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed')
  const original=intent.get()?.command
  expect(original).toMatchObject({amountMinor:'250',partyId:businessParty.id})
  expect(intent.clear).not.toHaveBeenCalled()
  expect(entries).toHaveLength(2)
  click('Retry the same entry')
  expect(await screen.findByRole('button',{name:/Synthetic receipt party.*₹2.50/})).toBeVisible()
  expect(save.mock.calls).toEqual([[original],[original]])
  expect(entries.filter(row=>row.command.kind==='businessCash')).toHaveLength(1)
})

it.each([422,401,409])('handles a %d response without converting an inconclusive refusal into a new receipt', async status => {
  const intent=inMemoryIntent()
  const save=vi.fn().mockRejectedValue(Object.assign(Error('DAILY_REFERENCE_INVALID'),{status}))
  const list=vi.fn(async()=>[...businessJournal])
  setup(businessJournal,{businessAccounts:true,businessIntents:intent.port,list,save},true)
  const button=await openBusinessReceipt()
  fireEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent(status===422?'Check the date':'Save not confirmed')
  const prior=save.mock.calls[0][0]
  if (status===422) {
    expect(list).toHaveBeenCalledTimes(2)
    expect(intent.clear).toHaveBeenCalledExactlyOnceWith(prior.id)
    expect(intent.get()).toBeUndefined()
    expect(button).toBeEnabled()
  } else {
    expect(intent.clear).not.toHaveBeenCalled()
    expect(intent.get()?.command).toEqual(prior)
    expect(button).toBeDisabled()
    expect(save).toHaveBeenCalledOnce()
  }
})

it('rejects a future month and keeps business cash in the main balance but outside Income across a custom period',async ()=>{
  const date='2026-12-07', inPeriod='2026-12-02'
  const partyId=businessParty.id, categoryId=businessCategory.id
  const receipt=(day:string,minor:string)=>post({...header(),date:day,kind:'businessCash',direction:'receive',
    amountMinor:minor,partyId,categoryId})
  const payCategory=post({...header(),kind:'businessCategory',direction:'payment',name:'Business expense'})
  const payment=post({...header(),date:inPeriod,kind:'businessCash',direction:'payment',amountMinor:'800',partyId,categoryId:payCategory.command.id})
  const personal=post({...header(),date:inPeriod,kind:'income',amountMinor:'700',wallet:'cash'})
  vi.setSystemTime(new Date(date+'T09:00Z'))
  try{
    const data=[receipt(date,'2400'),receipt(inPeriod,'2000'),receipt('2026-11-07','4400'),payment,personal,payCategory,...businessJournal]
    const {save,view}=setup(data,{businessAccounts:true})
    await screen.findByRole('region',{name:'Current balance'})
    const openBusiness=()=>{ menu(); clickIn('Simple Business Accounts') }
    const profit=()=>screen.getByRole('region',{name:'Net cash profit'})
    expect(screen.getByRole('region',{name:'Current balance'})).toHaveTextContent('₹87.00')
    expect(screen.getByRole('button',{name:/Income.*₹7.00/u})).toBeVisible()
    openBusiness()
    expect(profit()).toHaveTextContent(/Net cash profit₹36Total collections₹44Total expenses₹8/u)
    fireEvent.click(nav().getByRole('button',{name:'Home'}))
    fireEvent.click(view.container.querySelector('.dl-r3-toolbar .dl-r3-period')!)
    const month=layers().querySelector('input[type=month]')!
    fireEvent.change(month,{target:{value:'2027-01'}})
    fireEvent.submit(month.closest('form')!)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a valid date range.')
    expect(screen.getByRole('button',{name:/Income.*₹7.00/u})).toBeVisible()
    clickIn('Close')
    fireEvent.change(screen.getByLabelText('Date range'),{target:{value:'range'}})
    const from=layers().querySelector('input[name=start]')!, through=layers().querySelector('input[name=end]')!
    fireEvent.change(from,{target:{value:'2026-12-01'}})
    fireEvent.change(through,{target:{value:inPeriod}})
    clickIn('Apply')
    openBusiness()
    expect(screen.queryByRole('region',{name:'Current balance'})).toBeNull()
    expect(screen.getByRole('region',{name:'Net cash profit'})).toHaveTextContent(/Net cash profit₹12Total collections₹20Total expenses₹8/u)
    click('+ Expense')
    expect(await screen.findByRole('button',{name:'Save payment'})).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  }finally{vi.useRealTimers()}
})

it('reopens the budget from Categories without creating a journal entry', async () => {
  const {save,view}=setup([])
  await screen.findByRole('region',{name:'Current balance'})
  menu()
  const section=within(layers()).getByText('Monthly Budget',{selector:'summary',exact:true})
  fireEvent.click(section)
  fireEvent.click(within(section.closest('details')!).getByRole('button',{name:'Categories'}))
  click('Budget categories')
  expect(view.container.querySelector('.daily-budget-dashboard')).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

it('selects the correct debt direction from the People shortcuts without posting',async()=>{
  const party=person()
  const {save,view}=setup([party])
  await screen.findByRole('region',{name:'Current balance'})
  menu()
  const section=within(layers()).getByText('Debts & Dues',{selector:'summary',exact:true})
  fireEvent.click(section)
  fireEvent.click(within(section.closest('details')!).getByRole('button',{name:'People'}))
  const actions=within(view.container.querySelector<HTMLElement>('.daily-actions')!)
  for (const [label,kind] of [['Borrowed','income'],['Lent','expense']]) {
    fireEvent.click(actions.getByRole('button',{name:label}))
    const form=view.container.querySelector<HTMLFormElement>('form[data-flow='+kind+']')!
    expect(form).toBeVisible()
    const fields=within(form)
    expect(fields.getByRole('button',{name:'Save'})).toBeDisabled()
    fireEvent.change(fields.getByLabelText('Person’s name'),{target:{value:party.command.id}})
    expect(within(fields.getByLabelText('Loan action')).getByRole('option',{name:label})).toBeVisible()
    act(()=>{expect(back()).toBe(false)})
    expect(view.container.querySelector('form[data-flow='+kind+']')).toBeNull()
  }
  expect(save).not.toHaveBeenCalled()
})

it('acceptance uses the dedicated savings page and saves only the confirmed allocation without spending it',async()=>{
 const bank=post({...header(),kind:'opening',wallet:'bank',amountMinor:'98500'})
 const {save}=setup([bank])
 await screen.findByRole('region',{name:'Current balance'})
 menu()
 fireEvent.click(within(layers()).getByText('Monthly Budget',{selector:'summary'}))
 clickIn('Savings')
 click('Set savings amount')
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'40.25'}})
 expect(save).not.toHaveBeenCalled()
 click('Save')
 expect(await screen.findByText('Savings within bank · ₹40.25')).toBeVisible()
 expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'bankSavings',amountMinor:'4025'}))
})

it('acceptance opening balance route disables active Cash and targets the original reversed Bank opening',async()=>{
 const cash=post({...header(),kind:'opening',wallet:'cash',amountMinor:'8500'})
 const bank=post({...header(),kind:'opening',wallet:'bank',amountMinor:'9500'})
 const reversal=post({...header(),kind:'reversal',originalId:bank.command.id},bank)
 const {save}=setup([reversal,bank,cash])
 await screen.findByRole('region',{name:'Current balance'})
 menu();clickIn(/Settings/);clickIn('Opening balance')
 expect(screen.getByRole('button',{name:'Opening balance · Cash'})).toBeDisabled()
 click('Opening balance · Bank')
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'61.11'}})
 fireEvent.change(screen.getByLabelText('Enter the source of the opening balance'),{target:{value:'Synthetic bank correction'}})
 expect(save).not.toHaveBeenCalled()
 click('Save')
 await vi.waitFor(()=>expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'opening',wallet:'bank',amountMinor:'6111',correctionOf:bank.command.id})))
})

it.each(['categories','budget'] as const)('acceptance refreshes the stable category on %s without rewriting the journal',async target=>{
 const old={id:crypto.randomUUID(),parentId:null,name:'Original supplies',revision:1,retired:false}
 const replacement={...old,name:'Selected supplies',revision:2}
 let category=old
 const read=vi.fn(async()=>[category])
 const saveCategory=vi.fn(async()=>{category=replacement;return category})
 const existing=post({...header(),kind:'expense',wallet:'cash',category:'other',categoryLabel:old.name,amountMinor:'975'})
 const {save,journal}=setup([existing],{categoryMaster:{list:read,save:saveCategory}})
 await screen.findByRole('region',{name:'Current balance'})
 act(()=>{window.dispatchEvent(new CustomEvent('orbis-daily-navigate',{detail:target}))})
 const before=await screen.findByText(old.name,{selector:'.daily-category-master li > span'})
 const startedReads=read.mock.calls.length
 fireEvent.click(within(before.closest('li')!).getByRole('button',{name:'Rename'}))
 fireEvent.change(screen.getByLabelText('Category name'),{target:{value:replacement.name}})
 expect(saveCategory).not.toHaveBeenCalled()
 click('Save category')
 expect(await screen.findByText(replacement.name,{selector:'.daily-category-master li > span'})).toBeVisible()
 expect(saveCategory).toHaveBeenCalledExactlyOnceWith({id:old.id,parentId:null,name:replacement.name,expectedRevision:1,retire:false})
 await vi.waitFor(()=>expect(read.mock.calls.length).toBeGreaterThan(startedReads+1))
 expect(journal).toEqual([existing])
 expect(save).not.toHaveBeenCalled()
})

it('shows the fixed R3 navigation order, one current tab, the approved header controls and exact account balance',async()=>{
  const wallet=(kind:'cash'|'bank',value:string)=>post({...header(),kind:'opening',wallet:kind,amountMinor:value})
  const {save,view}=setup([wallet('cash','4500'),wallet('bank','5535')])
  expect(await screen.findByRole('region',{name:'Current balance'})).toHaveTextContent('₹100.35')
  const banner=within(screen.getByRole('banner'))
  expect(banner.getByText('ORBIS')).toBeVisible()
  expect(banner.getByRole('heading',{name:'Daily Ledger'})).toBeVisible()
  expect(banner.getAllByRole('button').map(b=>b.getAttribute('aria-label'))).toEqual(['Open navigation','Back'])
  const tabs=nav().getAllByRole('button')
  expect(tabs.map(x=>x.textContent)).toEqual(['Home','Business','Budget','Debts & Dues'])
  expect(tabs.filter(x=>x.hasAttribute('aria-current'))).toEqual([tabs[0]])
  fireEvent.click(tabs[1])
  expect(tabs[1]).toHaveAttribute('aria-current','page')
  expect(screen.getByRole('region',{name:'Business overview'})).toBeVisible()
  expect(screen.queryByRole('button',{name:'Modules'})).not.toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Monthly'})).toBeVisible()
  expect(screen.queryByRole('heading',{name:'Transaction history'})).not.toBeInTheDocument()
  fireEvent.click(tabs[0])
  fireEvent.change(screen.getByRole('combobox',{name:'Accounts'}),{target:{value:'bank'}})
  expect(screen.getByRole('region',{name:'Current balance · Bank'})).toHaveTextContent('₹55.35')
  click('Open navigation')
  expect([...layers().querySelectorAll('.dl-r3-menurow')].map(x=>x.textContent)).toEqual([
    'Daily Ledger','Budget','Debts & Dues','Categories','Simple Business Accounts','Monthly bills','Reports','Accounts','Settings','Help & Tutorials',
  ])
  act(()=>{back()})
  fireEvent.click(view.container.querySelector('[data-action=today]')!)
  click('Money received')
  expect(view.container.querySelector('form[data-flow=income]')).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

it('opens the selected period picker and keeps the committed filter until a valid range is applied',async()=>{
  vi.useFakeTimers({toFake:['Date']})
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'))
  try {
    const {view,save}=setup([post({...header(),date:'2026-12-07',kind:'income',wallet:'cash',amountMinor:'200'})])
    await screen.findByRole('region',{name:'Current balance'})
    const toolbar=within(view.container.querySelector('.dl-r3-toolbar')!)
    const mode=toolbar.getByRole('combobox',{name:'Date range'})
    const select=(value:string)=>fireEvent.change(mode,{target:{value}})
    expect(toolbar.getByRole('button',{name:'December'})).toBeVisible()
    select('range')
    expect(layers()).toHaveAccessibleName('Date range')
    clickIn('Close')
    expect(mode).toHaveValue('month')
    select('range')
    const start=within(layers()).getByLabelText('Start date')
    const end=within(layers()).getByLabelText('End date')
    fireEvent.change(start,{target:{value:'2026-12-07'}})
    fireEvent.change(end,{target:{value:'2026-12-09'}})
    fireEvent.submit(end.closest('form')!)
    expect(screen.getByRole('alert')).toBeVisible()
    fireEvent.change(end,{target:{value:'2026-12-07'}})
    clickIn('Apply')
    expect(toolbar.getByRole('button',{name:/07.*12.*26.*07.*12.*26/u})).toBeVisible()
    expect(screen.getByRole('button',{name:/Income.*₹2.00/u})).toBeVisible()
    select('all')
    expect(toolbar.queryByRole('button')).toBeNull()
    select('month')
    expect(layers()).toHaveAccessibleName('Select month')
    clickIn('Apply')
    expect(toolbar.getByRole('button',{name:'December'})).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  } finally {vi.useRealTimers()}
})

it('labels closing balances by account, distinguishes flows, and never shows fake budget progress',async()=>{
  vi.setSystemTime(new Date('2026-12-08T12:00:00Z'))
  try {
    const {view}=setup([
      post({...header(),kind:'income',wallet:'bank',date:'2026-11-02',amountMinor:'4500'}),
      post({...header(),kind:'income',wallet:'cash',date:'2026-12-03',amountMinor:'500'}),
    ])
    await screen.findByRole('region',{name:'Current balance'})
    expect(screen.getByText('No budget set')).toBeVisible()
    expect(view.container.querySelector('.dl-r3-budgetbody progress')).toBeNull()
    fireEvent.change(screen.getByRole('combobox',{name:'Accounts'}),{target:{value:'bank'}})
    expect(screen.getByRole('region',{name:'Current balance · Bank'})).toHaveTextContent('₹45.00')
    expect(screen.getByText('Dues include all accounts.')).toBeVisible()
    expect(screen.getByRole('button',{name:/Income.*₹0.00/u})).toBeVisible()
    click('December')
    fireEvent.change(layers().querySelector('input[type=month]')!,{target:{value:'2026-11'}})
    clickIn('Apply')
    expect(screen.getByRole('region',{name:/Closing balance · Bank · .*Nov 2026/u})).toHaveTextContent('₹45.00')
    expect(screen.getByRole('button',{name:/Income.*₹45.00/u})).toBeVisible()
    fireEvent.click(nav().getByRole('button',{name:'Budget'}))
    expect(screen.getByText('No budget set')).toBeVisible()
    expect(view.container.querySelector('.daily-budget-status progress')).toBeNull()
    expect(view.container.querySelector('.daily-budget-totals')).not.toHaveTextContent('Over budget')
  } finally {vi.useRealTimers()}
})

it('updates one live quick-entry preview without writing or creating a pending receipt',async()=>{
  const {save,view}=setup()
  await screen.findByRole('region',{name:'Current balance'})
  fireEvent.click(view.container.querySelector('[data-action=today]')!)
  click('Money received')
  const form=view.container.querySelector<HTMLFormElement>('form[data-flow=income]')!
  const amount=form.querySelector('input[name=amount]')!
  fireEvent.change(amount,{target:{value:'30.25'}})
  expect(within(form).getByText('Entry preview',{exact:true})).toBeInTheDocument()
  expect(within(form).queryByRole('button',{name:'Entry preview'})).not.toBeInTheDocument()
  expect(form.querySelector('output')).toHaveTextContent('Money received ₹30.25')
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(amount,{target:{value:'40.25'}})
  expect(form.querySelector('output')).toHaveTextContent('Money received ₹40.25')
  expect(save).not.toHaveBeenCalled()
  fireEvent.submit(form)
  await screen.findByRole('region',{name:'Today’s transactions'})
  expect(save).toHaveBeenCalledOnce()
  expect(save.mock.calls[0][0]).toMatchObject({kind:'income',wallet:'cash',amountMinor:'4025'})
})


it('opens a read-only full-page balance explanation without changing the journal', async()=>{
  const income=post({...header(),kind:'income',wallet:'cash',amountMinor:'8000'})
  const {save}=setup([income])
  await screen.findByRole('region',{name:'Current balance'})
  click('How this balance is calculated')
  const region=within(screen.getByRole('region',{name:'How this balance is calculated'}))
  expect(region.getByText('Closing balance').parentElement).toHaveTextContent('₹80.00')
  expect(region.getByText(/A past debt added/u)).toBeInTheDocument()
  expect(region.getByText(/Business receipts and payments change the main balance, but do not count as Income/u)).toBeInTheDocument()
  expect(region.queryByRole('button')).not.toBeInTheDocument()
  expect(save).not.toHaveBeenCalled()
})

it('reports budget spending and business cash separately from outstanding party dues', async () => {
  const party=person()
  const loan=post({...header(),kind:'openingReceivable',personId:party.command.id,amountMinor:'9000'})
  const settlement=post({...header(),kind:'loanRepay',obligationId:loan.command.id,wallet:'cash',amountMinor:'2000'},loan)
  const budget=post({...header(),kind:'expense',wallet:'cash',category:'food',amountMinor:'4500'})
  const business=post({...header(),kind:'businessCash',direction:'receive',partyId:businessParty.id,
    categoryId:businessCategory.id,amountMinor:'1500'})
  const {save}=setup([business,budget,settlement,loan,party,...businessJournal],{businessAccounts:true})
  await screen.findByRole('region',{name:'Current balance'})
  menu();clickIn(/Reports/)
  const overview=within(screen.getByRole('region',{name:'All accounts overview'}))
  for(const [name,amount] of [['Budget spending','45'],['Receivable','70'],['Payable','0'],['Total collections','15'],['Total expenses','0']]) {
    expect(overview.getByText(name).nextElementSibling).toHaveTextContent(new RegExp('^₹'+amount+'(?:\\.00)?$','u'))
  }
  expect(save).not.toHaveBeenCalled()
})
