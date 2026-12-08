import {cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach,expect, it, vi} from 'vitest'
import {BusinessOverview, type BusinessRow} from './BusinessOverview'

const sample:readonly BusinessRow[]=[
  {id:'2',date:'2026-12-08',name:'A collection',kind:'collection',minor:120_500n},
  {id:'1',date:'2026-12-08',name:'An expense',kind:'expense',minor:150_000n,category:'Fixture category',note:'Fixture note'},
  {id:'3',date:'2026-11-30',name:'Outside period',kind:'collection',minor:500_000n},
]
const period={from:'2026-12-01',through:'2026-12-08'}
afterEach(cleanup)

it('uses explicit business rows only, with exact period net, signed values and stable order',()=>{
  const onFilter=vi.fn()
  const {rerender}=render(<BusinessOverview language="en" filter="all" onFilter={onFilter} {...period} businessRows={sample}/>)
  expect(within(screen.getByRole('region',{name:'Net cash loss'})).getByText('−₹295')).toBeVisible()
  expect(within(screen.getByRole('region',{name:'Net cash loss'})).getByText('₹1,205')).toBeVisible()
  expect(screen.queryByText('Outside period')).toBeNull()
  const rows=screen.getAllByRole('button',{expanded:false})
  expect(rows[0]).toHaveTextContent('An expense')
  expect(rows[0]).toHaveTextContent('−₹1,500')
  fireEvent.click(rows[0])
  expect(rows[0]).toHaveAttribute('aria-expanded','true')
  expect(screen.getByText('Fixture note')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Close'}))
  expect(screen.queryByText('Fixture note')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Collections'}))
  expect(onFilter).toHaveBeenCalledWith('collection')
  rerender(<BusinessOverview language="en" filter="collection" onFilter={onFilter} {...period} businessRows={sample}/>)
  expect(screen.queryByText('An expense')).toBeNull()
  expect(screen.getByText('A collection')).toBeVisible()
  expect(screen.getByText('−₹295')).toBeVisible()
})

it('distinguishes unavailable records from a confirmed empty period and never offers a write',()=>{
  const {rerender}=render(<BusinessOverview language="en" filter="all" onFilter={vi.fn()} {...period}/>)
  expect(screen.getByText(/Separate business records/)).toBeVisible()
  expect(screen.queryByText('₹0')).toBeNull()
  expect(screen.getByRole('button',{name:'+ Collection'})).toBeDisabled()
  expect(screen.getByRole('button',{name:'+ Expense'})).toBeDisabled()
  rerender(<BusinessOverview language="en" filter="all" onFilter={vi.fn()} {...period} businessRows={[]}/>)
  expect(screen.getAllByText('₹0')).toHaveLength(3)
  expect(screen.getByText('No transactions in this period.')).toBeVisible()
})
