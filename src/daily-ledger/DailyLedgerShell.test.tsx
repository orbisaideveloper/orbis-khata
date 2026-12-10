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
const menu = () => click('Open navigation')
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

it('routes the exact menu groups to existing panels, keeps business writes inactive, and hands off canonical settings, backup, and help',async()=>{
  const {links,save,view}=setup([person()])
  await screen.findByRole('region',{name:'Current cash'})
  const selectSection=(section:string,action:string)=>{
    menu()
    const heading=within(layers()).getByText(section,{selector:'summary',exact:true})
    fireEvent.click(heading)
    fireEvent.click(within(heading.closest('details')!).getByRole('button',{name:action}))
  }
  selectSection('Monthly Budget','Budget overview')
  expect(view.container.querySelector('.daily-budget-dashboard')).toBeVisible()
  fireEvent.click(nav().getByRole('button',{name:'Home'}))
  expect(screen.getByRole('region',{name:'Current cash'})).toBeVisible()
  selectSection('Monthly Budget','Categories')
  expect(screen.getByRole('button',{name:'Budget categories'})).toBeVisible()
  selectSection('Monthly Budget','Monthly bills')
  expect(view.container.querySelector('.daily-panel')).toBeVisible()
  selectSection('Monthly Budget','Savings')
  expect(screen.getByRole('button',{name:'Set savings amount'})).toBeVisible()
  selectSection('Monthly Budget','Transaction history')
  expect(view.container.querySelector('.daily-history-scroll')??view.container.querySelector('.daily-ledger-filters')).toBeInTheDocument()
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
  menu()
  clickIn(/Reports/)
  expect(nav().getByRole('button',{name:'Reports'})).toHaveAttribute('aria-current','page')
  menu();clickIn(/Backup & Restore/)
  menu();clickIn(/Help & Tutorials/)
  expect(links.onBackup).toHaveBeenCalledOnce()
  expect(links.onHelp).toHaveBeenCalledOnce()
  menu();clickIn(/Settings/)
  expect(screen.getByText('Existing account settings')).toBeVisible()
  clickIn('Opening balance')
  expect(screen.getByRole('button',{name:/Opening balance · Cash/})).toBeVisible()
  fireEvent.click(nav().getByRole('button',{name:'Home'}))
  expect(screen.getByRole('region',{name:'Current cash'})).toBeVisible()
  click('Modules');clickIn(/Daily Ledger/)
  expect(links.onModule).not.toHaveBeenCalled()
  click('Modules');clickIn('Khata Boi')
  expect(links.onModule).toHaveBeenCalledWith('khata')
  click('Home')
  expect(links.onHome).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
})

it('sets and validates monthly and custom periods using existing journal entries; ignores invalid route state',async()=>{
  const {view,save}=setup([post({...header(),kind:'income',wallet:'cash',amountMinor:'100500'})])
  expect(await screen.findByText(currency+'1,005.00',{selector:'.ms-cash'})).toBeVisible()
  const prev=screen.getByRole('button',{name:'Previous month'})
  fireEvent.click(prev)
  expect(view.container.querySelector('.ms-cash')).toHaveTextContent('₹0.00')
  click('Next month')
  expect(view.container.querySelector('.ms-cash')).toHaveTextContent('₹1,005.00')
  click(/^Select month,/)
  const month=layers().querySelector('input[type=month]')!
  fireEvent.change(month,{target:{value:'2025-01'}})
  clickIn('Apply')
  expect(view.container.querySelector('.ms-cash')).toHaveTextContent('₹0.00')
  click('Date range')
  click(/^Date range,/)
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
  expect(screen.getByRole('heading',{name:'ORBIS Daily Ledger'})).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

it('selects the exact transaction context before any write and preserves the single receipt',async()=>{
  const who=person()
  const original=post({...header(),kind:'borrow',wallet:'cash',amountMinor:'3000',personId:who.command.id})
  const {save,view}=setup([original,who])
  await screen.findByRole('region',{name:'Current cash'})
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
  fireEvent.click(nav().getByRole('button',{name:'Receive'}))
  clickIn('Monthly Budget')
  act(()=>{back()})
  fireEvent.click(nav().getByRole('button',{name:'Payment'}))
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
  expect(nav().getByRole('button',{name:'Receive'})).toBeDisabled()
  click('Try again')
  await screen.findByRole('region',{name:'Current cash'})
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
  await screen.findByRole('region',{name:'Current cash'})
  fireEvent.click(nav().getByRole('button',{name:'Receive'}))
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

it('rejects a future month and keeps business cash separate from personal budget across a custom period',async ()=>{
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
    const {save}=setup(data,{businessAccounts:true})
    await screen.findByRole('region',{name:'Current cash'})
    const card=()=>screen.getByRole('button',{name:/Simple Business Accounts.*Collections/u})
    expect(card()).toHaveTextContent('₹44.00')
    expect(card()).toHaveTextContent('₹8.00')
    expect(card()).toHaveTextContent('₹36.00')
    expect(screen.getByRole('button',{name:/Monthly Budget.*Income/u})).toHaveTextContent('₹7.00')
    click(/^Select month,/)
    const month=layers().querySelector('input[type=month]')!
    fireEvent.change(month,{target:{value:'2027-01'}})
    fireEvent.submit(month.closest('form')!)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a valid date range.')
    expect(card()).toHaveTextContent('₹44.00')
    clickIn('Close')
    click('Date range')
    click(/^Date range,/)
    const from=layers().querySelector('input[name=start]')!, through=layers().querySelector('input[name=end]')!
    fireEvent.change(from,{target:{value:'2026-12-01'}})
    fireEvent.change(through,{target:{value:inPeriod}})
    clickIn('Apply')
    expect(card()).toHaveTextContent('₹20.00')
    expect(card()).toHaveTextContent('₹12.00')
    fireEvent.click(card())
    expect(screen.queryByRole('region',{name:'Current cash'})).toBeNull()
    expect(screen.getByRole('region',{name:'Net cash profit'})).toHaveTextContent(/Net cash profit₹12Total collections₹20Total expenses₹8/u)
    fireEvent.click(nav().getByRole('button',{name:'Payment'}))
    expect(await screen.findByRole('button',{name:'Save payment'})).toBeVisible()
    expect(save).not.toHaveBeenCalled()
  }finally{vi.useRealTimers()}
})

it('reopens the budget from Categories without creating a journal entry', async () => {
  const {save,view}=setup([])
  await screen.findByRole('region',{name:'Current cash'})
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
  await screen.findByRole('region',{name:'Current cash'})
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
 await screen.findByRole('region',{name:'Current cash'})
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
 await screen.findByRole('region',{name:'Current cash'})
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
 await screen.findByRole('region',{name:'Current cash'})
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
