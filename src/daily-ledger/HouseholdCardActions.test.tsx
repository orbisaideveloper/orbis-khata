import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {HouseholdCardActions, householdCardPreferences, saveHouseholdCardPreference} from './HouseholdCardActions'

afterEach(()=>{cleanup();localStorage.clear()})

it('renames and hides only this owner’s card, and can restore the same name',()=>{
  saveHouseholdCardPreference('owner-a','home',{name:'Car'})
  saveHouseholdCardPreference('owner-a','home',{hidden:true})
  expect(householdCardPreferences('owner-a').home).toEqual({name:'Car',hidden:true})
  expect(householdCardPreferences('owner-b')).toEqual({})
  saveHouseholdCardPreference('owner-a','home',{hidden:false})
  expect(householdCardPreferences('owner-a').home).toEqual({name:'Car'})
})

it('shows the Bengali history warning on the second step and does not write on cancel',()=>{
  const update=vi.fn(), close=vi.fn()
  render(<HouseholdCardActions name="খাবার" language="bn" hasRecords close={close} update={update}/>)
  fireEvent.click(screen.getByRole('button',{name:'কার্ড সরান'}))
  expect(update).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toHaveTextContent('পুরোনো লেনদেন')
  fireEvent.click(screen.getByRole('button',{name:'বাতিল'}))
  expect(close).toHaveBeenCalledOnce()
  expect(update).not.toHaveBeenCalled()
})

it('confirms a removal once and does not need a history warning for an unused card',()=>{
  const update=vi.fn()
  render(<HouseholdCardActions name="Home" language="en" hasRecords={false} close={vi.fn()} update={update}/>)
  fireEvent.click(screen.getByRole('button',{name:'Remove card'}))
  expect(update).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Confirm removing this card'}))
  expect(update).toHaveBeenCalledExactlyOnceWith({hidden:true})
})
