import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { BusinessEntryForm } from './BusinessEntryForm'
import { post, type BusinessCategory, type Command } from './journal'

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
