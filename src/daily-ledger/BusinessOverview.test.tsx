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

it('keeps filters accessible and dispatches actions only for the explicitly opened row',()=>{
  const onReceive=vi.fn(), onPayment=vi.fn(), onEdit=vi.fn(), onDelete=vi.fn(), onFilter=vi.fn()
  const businessRows:readonly BusinessRow[]=[
    {id:'later',order:1,date:period.through,name:'Second',kind:'collection',minor:450n},
    {id:'earlier',order:0,date:period.through,name:'First',kind:'collection',minor:550n,reference:'B-1'},
  ]
  render(<BusinessOverview language="en" filter="all" onFilter={onFilter} {...period}
    businessRows={businessRows} onReceive={onReceive} onPayment={onPayment} onEdit={onEdit} onDelete={onDelete}/>)
  const group=screen.getByRole('group',{name:'Business transactions filter'})
  expect(group.tagName).toBe('FIELDSET')
  expect(within(group).getByRole('button',{name:'All'})).toHaveAttribute('aria-pressed','true')
  expect(screen.getByRole('region',{name:'Net cash profit'})).toHaveTextContent('₹10')
  const [first,second]=screen.getAllByRole('button',{expanded:false})
  expect(first).toHaveTextContent('First')
  expect(second).toHaveTextContent('Second')
  fireEvent.click(screen.getByRole('button',{name:'+ Collection'}))
  fireEvent.click(screen.getByRole('button',{name:'+ Expense'}))
  expect(onReceive).toHaveBeenCalledOnce()
  expect(onPayment).toHaveBeenCalledOnce()
  fireEvent.click(first)
  expect(screen.getByText('B-1')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Edit'}))
  fireEvent.click(screen.getByRole('button',{name:'Delete'}))
  expect(onEdit).toHaveBeenCalledExactlyOnceWith('earlier')
  expect(onDelete).toHaveBeenCalledExactlyOnceWith('earlier')
  fireEvent.click(screen.getByRole('button',{name:'Close'}))
  expect(first).toHaveFocus()
  fireEvent.click(second)
  fireEvent.click(within(group).getByRole('button',{name:'Expenses'}))
  expect(second).toHaveAttribute('aria-expanded','false')
  expect(onFilter).toHaveBeenCalledExactlyOnceWith('expense')
})
