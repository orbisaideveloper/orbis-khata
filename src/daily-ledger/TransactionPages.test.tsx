import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TransactionPages } from './TransactionPages'

afterEach(cleanup)
const rows = Array.from({length:34},(_,i)=>i+1)
const view = (items: readonly number[], key = 'full') => <TransactionPages key={key} language="en" rows={items}>
  {visible => <ul>{visible.map(n=><li key={n}>{n}</li>)}</ul>}
</TransactionPages>

it('switches discrete pages, keeps print complete and resets after filters narrow the result', () => {
  const { rerender } = render(view(rows))
  const shown = () => within(screen.getByRole('list')).getAllByRole('listitem').map(item=>Number(item.textContent))
  expect(shown()).toEqual(rows.slice(0,15))
  fireEvent.click(screen.getByRole('button',{name:'Show more'}))
  expect(shown()).toEqual(rows.slice(15,30))
  expect(screen.getByText('Page 2 / 3')).toHaveFocus()
  fireEvent.click(screen.getByRole('button',{name:'Next page'}))
  expect(shown()).toEqual(rows.slice(30))
  expect(screen.getByRole('button',{name:'Next page'})).toBeDisabled()
  fireEvent(window,new Event('beforeprint'))
  expect(shown()).toEqual(rows)
  fireEvent(window,new Event('afterprint'))
  expect(shown()).toEqual(rows.slice(30))
  fireEvent.click(screen.getByRole('button',{name:'Previous page'}))
  expect(shown()).toEqual(rows.slice(15,30))
  rerender(view(rows.slice(0,15),'shorter'))
  expect(shown()).toEqual(rows.slice(0,15))
  expect(screen.queryByRole('navigation',{name:'Transaction pages'})).toBeNull()
})
