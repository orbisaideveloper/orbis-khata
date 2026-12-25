import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { BusinessEntryForm } from './BusinessEntryForm'
import { BusinessIntentRejected } from './business-accounts'
import type { BusinessIntent } from './business-intent'
import { post, type BusinessCategory, type BusinessDirection, type Command } from './journal'

afterEach(cleanup)

const header = () => ({ version:1 as const,id:crypto.randomUUID(),date:'2026-11-27',note:'' })
const party = { ...header(),kind:'businessParty',name:'Shiba',detail:'East' } as const
const category: BusinessCategory = {...header(),kind:'businessCategory',direction:'receive',name:'Milk collection'}
const payCategory: BusinessCategory = {...header(),kind:'businessCategory',direction:'payment',name:'Feed'}
const previous = {...header(),kind:'businessCash',direction:'receive',partyId:party.id,categoryId:category.id,amountMinor:'600000'} as const
const journal = [post(previous),post(category),post(payCategory),post(party)]
const submit = (name:string) => fireEvent.click(screen.getByRole('button',{name}))

it('keeps ambiguous save retries on the same operation ID and retains the submitted reference', async () => {
  const write = vi.fn().mockRejectedValueOnce(Error('connection closed')).mockResolvedValueOnce(undefined)
  const done = vi.fn()
  render(<BusinessEntryForm language="en" draft={{direction:'receive'}} entries={journal}
    onDirection={()=>{}} write={write} onDone={done}/>)
  expect(screen.getByLabelText('Last Balance')).toHaveTextContent('—')
  fireEvent.change(screen.getByRole('searchbox',{name:'Received from'}),{target:{value:'East'}})
  submit('Shiba · East')
  expect(screen.getByLabelText('Last Balance')).toHaveTextContent('₹6,000')
  fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'১২.৩৪'}})
  fireEvent.change(screen.getByRole('combobox',{name:'Category'}),{target:{value:category.id}})
  fireEvent.change(screen.getByLabelText('Bill / Reference No. (Optional)'),{target:{value:'INV-1'}})
  submit('Save receipt')
  expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed')
  const first = write.mock.calls[0][0] as Command
  expect(first).toMatchObject({kind:'businessCash',amountMinor:'1234',reference:'INV-1',partyId:party.id})
  expect(screen.getByLabelText('Amount (₹)')).toBeDisabled()
  submit('Retry the same entry')
  await waitFor(()=>expect(done).toHaveBeenCalledOnce())
  expect(write.mock.calls[1][0]).toEqual(first)
})

it('keeps selected existing party on edit and stores localized zero only via an atomic replacement', async () => {
  const write=vi.fn().mockResolvedValue(undefined)
  const done=vi.fn()
  render(<BusinessEntryForm language="hi" draft={{direction:'receive',original:previous}} entries={journal}
    onDirection={()=>{}} write={write} onDone={done}/>)
  expect(screen.getByLabelText('पिछला शेष')).toBeVisible()
  fireEvent.change(screen.getByRole('textbox',{name:/रकम/u}),{target:{value:'०'}})
  submit('बदलाव सहेजें')
  await waitFor(()=>expect(done).toHaveBeenCalledOnce())
  const [command,correction]=write.mock.calls[0]
  expect(command).toMatchObject({amountMinor:'0',correctionOf:previous.id})
  expect(correction).toMatchObject({replacement:command,reversal:{originalId:previous.id,date:previous.date}})
})

it('checks known duplicate or invalid input without discarding the draft, and cancels inline creation', async () => {
  const write=vi.fn().mockRejectedValue(Error('DAILY_BUSINESS_DUPLICATE'))
  render(<BusinessEntryForm language="en" draft={{direction:'payment'}} entries={journal}
    onDirection={()=>{}} write={write} onDone={()=>{}}/>)
  expect(screen.getByRole('combobox',{name:'Category'}).querySelector('option')).toHaveTextContent('Add category')
  expect(screen.getByRole('combobox',{name:'Sub-category (Optional)'})).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'100'}})
  submit('+ Add party')
  fireEvent.change(screen.getByLabelText('Add party'),{target:{value:'Shiba'}})
  fireEvent.change(screen.getByLabelText('Distinguishing detail for a shared name'),{target:{value:'East'}})
  submit('Add')
  expect(await screen.findByRole('alert')).toHaveTextContent('already exist')
  submit('Cancel')
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('100')
  submit('Save payment')
  expect(screen.getByRole('alert')).toHaveTextContent('Check the date')
  expect(write).toHaveBeenCalledOnce()
})

it('creates and selects a party, category and child before posting one exact receipt', async () => {
  const done = vi.fn()
  const write = vi.fn()
  function Form() {
    const [entries, setEntries] = useState(journal)
    return <BusinessEntryForm language="en" draft={{direction:'receive'}} entries={entries}
      onDirection={()=>{}} onDone={done} write={async (command, correction)=>{
        write(command, correction)
        setEntries(prior=>[post(command), ...prior])
      }}/>
  }
  render(<Form/>)
  const choose = (field:string, value:string) => fireEvent.change(screen.getByLabelText(field),{target:{value}})
  expect(screen.getByRole('group',{name:'Type'}).tagName).toBe('FIELDSET')
  choose('Received from','New counterparty')
  submit('+ Add party')
  expect(screen.getByLabelText('Add party')).toHaveValue('New counterparty')
  submit('Add')
  await waitFor(()=>expect(screen.getByLabelText('Received from')).toHaveValue('New counterparty'))
  expect(screen.getByLabelText('Last Balance')).toHaveTextContent('₹0')
  choose('Category','add')
  choose('Add category','Wholesale')
  submit('Add')
  const parent = await screen.findByRole('option',{name:'Wholesale'})
  await waitFor(()=>expect(screen.getByLabelText('Category')).toHaveValue(parent.getAttribute('value')))
  choose('Sub-category (Optional)','add')
  choose('Add sub-category','Milk')
  submit('Add')
  const child = await screen.findByRole('option',{name:'Milk'})
  await waitFor(()=>expect(screen.getByLabelText('Sub-category (Optional)')).toHaveValue(child.getAttribute('value')))
  choose('Amount (₹)','0.01')
  choose('Note (Optional)','Collected cash')
  choose('Bill / Reference No. (Optional)','  ')
  submit('Save receipt')
  await waitFor(()=>expect(done).toHaveBeenCalledOnce())
  const [buyer, main, sub, cash] = write.mock.calls.map(([command])=>command as Command)
  expect(write).toHaveBeenCalledTimes(4)
  expect(buyer).toMatchObject({kind:'businessParty',name:'New counterparty'})
  expect(main).toMatchObject({kind:'businessCategory',direction:'receive',name:'Wholesale'})
  expect(sub).toMatchObject({kind:'businessCategory',parentId:main.id,name:'Milk'})
  expect(cash).toMatchObject({kind:'businessCash',direction:'receive',partyId:buyer.id,
    categoryId:main.id,subcategoryId:sub.id,amountMinor:'1',note:'Collected cash'})
  expect(cash).not.toHaveProperty('reference')
})

it('retains the recipient and amount when switching direction but clears category and open add controls', async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  function Form() {
    const [direction,setDirection] = useState<BusinessDirection>('receive')
    return <BusinessEntryForm draft={{direction}} entries={journal} language="en" onDirection={setDirection}
      write={write} onDone={()=>{}}/>
  }
  render(<Form/>)
  submit('Shiba · East')
  fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'12'}})
  fireEvent.change(screen.getByLabelText('Category'),{target:{value:category.id}})
  fireEvent.change(screen.getByLabelText('Sub-category (Optional)'),{target:{value:'add'}})
  expect(screen.getByLabelText('Add sub-category')).toBeVisible()
  submit('Payment')
  expect(screen.queryByLabelText('Add sub-category')).toBeNull()
  expect(screen.getByLabelText('Paid to')).toHaveValue('Shiba · East')
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('12')
  expect(screen.getByLabelText('Category')).toHaveValue('')
  expect(screen.getByLabelText('Sub-category (Optional)')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Category'),{target:{value:payCategory.id}})
  submit('Save payment')
  await waitFor(()=>expect(write).toHaveBeenCalledOnce())
  expect(write.mock.calls[0][0]).toMatchObject({direction:'payment',categoryId:payCategory.id,amountMinor:'1200'})
})

it('shows a negative balance and rejects a future date or invalid cash amount without a write', async ()=>{
  const pastPayment={...previous,id:crypto.randomUUID(),direction:'payment',categoryId:payCategory.id,amountMinor:'600100'} as const
  const write=vi.fn().mockRejectedValue(new Error('DAILY_REFERENCE_INVALID'))
  render(<BusinessEntryForm language="en" draft={{direction:'payment'}} entries={[post(pastPayment),...journal]}
    onDirection={()=>{}} write={write} onDone={()=>{}}/>)
  submit('Shiba · East')
  expect(screen.getByLabelText('Last Balance')).toHaveAttribute('data-tone','red')
  fireEvent.change(screen.getByLabelText('Category'),{target:{value:payCategory.id}})
  const date=screen.getByLabelText('Date')
  const today=date.getAttribute('max')
  const form=screen.getByRole('form',{name:'Simple Business Accounts'})
  fireEvent.change(date,{target:{value:'2099-01-01'}})
  fireEvent.submit(form)
  expect(screen.getByRole('alert')).toHaveTextContent('Check the date')
  expect(write).not.toHaveBeenCalled()
  fireEvent.change(date,{target:{value:today}})
  fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'not money'}})
  fireEvent.submit(form)
  expect(write).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'1'}})
  fireEvent.submit(form)
  await waitFor(()=>expect(write).toHaveBeenCalledOnce())
  await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Check the date'))
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('1')
  expect(screen.queryByRole('button',{name:'Retry the same entry'})).toBeNull()
})

it('does not post while durable storage is unavailable', async () => {
  const write = vi.fn()
  const intents = {read: vi.fn().mockRejectedValue(new Error('storage unavailable')),
    stage: vi.fn(), clear: vi.fn(), acknowledge: vi.fn()}
  render(<BusinessEntryForm draft={{direction: 'receive'}} entries={[]} language="en"
    onDirection={() => {}} write={write} onDone={() => {}} intents={intents}/>)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not check the saved entry')
  expect(screen.getByRole('button', {name:'Save receipt'})).toBeDisabled()
  fireEvent.click(screen.getByRole('button', {name:'Retry the same entry'}))
  await waitFor(() => expect(intents.read).toHaveBeenCalledTimes(2))
  expect(write).not.toHaveBeenCalled()
})

function mountDurable(write = vi.fn(), overrides: Partial<{
  read: () => Promise<BusinessIntent | undefined>
  stage: (intent: BusinessIntent) => Promise<boolean>
  clear: (id: string) => Promise<void>
}> = {}) {
  const intents = {
    read: vi.fn(async (): Promise<BusinessIntent | undefined> => undefined),
    stage: vi.fn(async () => true),
    clear: vi.fn(async () => undefined),
    acknowledge: vi.fn(),
    ...overrides,
  }
  const done = vi.fn()
  const view = render(<BusinessEntryForm draft={{direction:'receive'}} entries={journal} language="en"
    onDirection={() => {}} write={write} onDone={done} intents={intents}/>)
  return {write, intents, done, view}
}

async function stageReceipt(amount = '2.50') {
  await waitFor(() => expect(screen.getByRole('button', {name:'Save receipt'})).toBeEnabled())
  submit('Shiba · East')
  fireEvent.change(screen.getByLabelText('Amount (₹)'), {target:{value:amount}})
  fireEvent.change(screen.getByLabelText('Category'), {target:{value:category.id}})
  submit('Save receipt')
}

it('fails closed when staging fails before sending a payment and allows editing when storage recovers', async () => {
  const stage = vi.fn().mockRejectedValueOnce(Error('storage full')).mockResolvedValueOnce(true)
  const {write, intents, done} = mountDurable(vi.fn().mockResolvedValue(undefined), {stage})
  await stageReceipt()
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not check the saved entry')
  expect(write).not.toHaveBeenCalled()
  expect(intents.acknowledge).not.toHaveBeenCalled()
  submit('Retry the same entry')
  await waitFor(() => expect(screen.getByRole('button', {name:'Save receipt'})).toBeEnabled())
  expect(screen.getByLabelText('Amount (₹)')).toHaveValue('2.50')
  submit('Save receipt')
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({amountMinor:'250'}), undefined, false)
  expect(intents.acknowledge).toHaveBeenCalledWith(write.mock.calls[0][0].id)
})

it('shows the other open tab’s pending intent without posting the losing draft or generating a new retry ID', async () => {
  const retained: BusinessIntent = {command:{...previous,id:crypto.randomUUID(),amountMinor:'450'}}
  const read = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(retained)
  const {write, intents, done} = mountDurable(vi.fn().mockResolvedValue(undefined), {read, stage:vi.fn().mockResolvedValue(false)})
  await stageReceipt()
  expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed')
  expect(screen.getByRole('button', {name:'Save receipt'})).toBeDisabled()
  expect(write).not.toHaveBeenCalled()
  submit('Retry the same entry')
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  expect(write).toHaveBeenCalledExactlyOnceWith(retained.command, undefined, true)
  expect(intents.stage).toHaveBeenCalledOnce()
  expect(intents.acknowledge).toHaveBeenCalledExactlyOnceWith(retained.command.id)
})

it.each([true,false])('only returns to editing after a definitive no-write rejection and successful clear (%s)', async (cleared) => {
  const clear = cleared ? vi.fn().mockResolvedValue(undefined) : vi.fn().mockRejectedValue(Error('storage failure'))
  const {write, done, intents} = mountDurable(vi.fn().mockRejectedValue(new BusinessIntentRejected('DAILY_BUSINESS_NOT_POSTED')), {clear})
  await stageReceipt()
  expect(await screen.findByRole('alert')).toHaveTextContent(cleared ? 'Check the date' : 'Save not confirmed')
  expect(write).toHaveBeenCalledOnce()
  expect(clear).toHaveBeenCalledExactlyOnceWith(write.mock.calls[0][0].id)
  expect(intents.acknowledge).not.toHaveBeenCalled()
  expect(done).not.toHaveBeenCalled()
  if (cleared) {
    expect(screen.getByRole('button', {name:'Save receipt'})).toBeEnabled()
  } else {
    expect(screen.getByRole('button', {name:'Save receipt'})).toBeDisabled()
    expect(screen.getByRole('button', {name:'Retry the same entry'})).toBeEnabled()
  }
})

it('does not begin a financial write if the old owner form unmounts during staging', async () => {
  let complete: (accepted: boolean) => void = () => {}
  const stage = vi.fn(() => new Promise<boolean>(resolve => { complete = resolve }))
  const {write, done, intents, view} = mountDurable(vi.fn().mockResolvedValue(undefined), {stage})
  await stageReceipt()
  expect(stage).toHaveBeenCalledOnce()
  view.unmount()
  await act(async () => { complete(true) })
  expect(write).not.toHaveBeenCalled()
  expect(intents.acknowledge).not.toHaveBeenCalled()
  expect(done).not.toHaveBeenCalled()
})

it('R7 opens and collapses the party selector without committing or changing the selected amount',()=>{
 const write=vi.fn()
 render(<BusinessEntryForm language="en" draft={{direction:'receive'}} entries={journal}
  onDirection={()=>{}} write={write} onDone={()=>{}}/>)
 const toggle=screen.getByRole('button',{name:/find|search/i})
 const controls=toggle.getAttribute('aria-controls')!
 const menu=document.getElementById(controls)!
 const selected=toggle.getAttribute('aria-expanded')==='true'
 fireEvent.change(screen.getByLabelText('Amount (₹)'),{target:{value:'23.50'}})
 fireEvent.click(toggle)
 expect(toggle).toHaveAttribute('aria-expanded',String(!selected))
 expect(menu.hidden).toBe(selected)
 fireEvent.click(toggle)
 expect(toggle).toHaveAttribute('aria-expanded',String(selected))
 expect(screen.getByLabelText('Amount (₹)')).toHaveValue('23.50')
 expect(write).not.toHaveBeenCalled()
})

it('renames selected business masters by stable ID, cancels retirement and then removes only the new-entry option', async () => {
  const write = vi.fn()
  function Form() {
    const [entries,setEntries] = useState(journal)
    return <BusinessEntryForm language="en" draft={{direction:'receive'}} entries={entries} masterLifecycle
      onDirection={()=>{}} onDone={()=>{}} write={async command=>{
        write(command)
        setEntries(prior=>[post(command),...prior])
      }}/>
  }
  render(<Form/>)
  submit('Shiba · East')
  submit('Rename · Shiba')
  fireEvent.change(screen.getByLabelText('New name'),{target:{value:'Shiba new'}})
  expect(screen.getByRole('button',{name:'Save receipt'})).toBeDisabled()
  submit('Save changes')
  await waitFor(()=>expect(screen.getByLabelText('Received from')).toHaveValue('Shiba new · East'))
  expect(screen.getByLabelText('Last Balance')).toHaveTextContent('₹6,000')
  expect(write.mock.calls[0][0]).toMatchObject({kind:'businessMasterChange',targetId:party.id,previousId:party.id,action:'rename',name:'Shiba new'})
  submit('Retire · Shiba new')
  expect(screen.getByText(/keep existing accounts and history/u)).toBeVisible()
  submit('Cancel')
  expect(write).toHaveBeenCalledTimes(1)
  submit('Retire · Shiba new')
  submit('Retire')
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Shiba new · East'})).toBeNull())
  expect(write.mock.calls[1][0]).toMatchObject({action:'retire',targetId:party.id,previousId:write.mock.calls[0][0].id})
})
