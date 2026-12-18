import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { LotteryStatementHome } from './LotteryStatementHome'
import type { Cache, LocalLink } from './relay/model'
import { clearRelayStages, rememberRelayStages } from './relay/status'
import { readRelayCache } from './relay/storage'
vi.mock('./relay/storage', () => ({ readRelayCache: vi.fn() }))
afterEach(() => { cleanup(); vi.resetAllMocks() })

function entry(id: string, company: string, partyName: string, outgoing = true): LocalLink {
  return { revision: 0, link: { id, company, party: id, partyName, companyName: 'Same agency', module: 'lottery',
    outgoing, recipient: 'TEST', status: 'accepted', revision: 0, acknowledged: 0, resync: false } }
}
function send(item: LocalLink, reference: string): LocalLink {
  const { company, party, module, partyName, companyName } = item.link
  const dataset = { scope: { company, party, module, partyName, companyName }, rows: [
    { id: reference, date: '2026-11-20', reference, kind: 'POSTED', account: 'receivable' as const, amount: '200' },
  ] }
  return item.link.outgoing ? { ...item, published: dataset, publishedRevision: 1 } : { ...item, dataset, revision: 1 }
}
it('groups separate company IDs and shows only the actual sent and received copies', async () => {
  const one = send(entry('a', 'A', 'First recipient'), 'SENT-SAVED')
  const second = entry('b', 'A', 'Awaiting party')
  const other = entry('c', 'B', 'Separate recipient')
  const retired = entry('retired', 'A', 'Revoked party')
  retired.link.status = 'revoked'
  const supplier = send(entry('d', 'C', 'Incoming supplier', false), 'RECEIVED-SAVED')
  const cache: Cache = { version: 1, links: { a:one, b:second, c:other, retired, d:supplier } }
  vi.mocked(readRelayCache).mockResolvedValue(cache)
  const openLegacy = vi.fn()
  const duplicate = { id: 'legacy-d', organizationId: 'C', partyId: 'd', party: 'Same supplier',
    organization: 'Delivered duplicate', outgoing: false, status: 'accepted' as const, partyType: 'SELLER' as const, recipient: 'TEST' }
  const unrelated = { ...duplicate, id: 'legacy-other', organizationId: 'X', organization: 'Other company' }
  render(<LotteryStatementHome actor="owner" language="en" incoming={{ links:[duplicate, unrelated],
    language:'en', outgoing:false, busy:false, showEmpty:true, onOpen:openLegacy, onCommand:vi.fn(), onRemove:vi.fn() }}/>)
  const incoming = await screen.findByRole('button', { name: 'Incoming supplier' })
  expect(screen.queryByRole('button', { name: /Delivered duplicate/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Other company/ }))
  expect(openLegacy).toHaveBeenCalledExactlyOnceWith('legacy-other')
  expect(screen.queryByText('RECEIVED-SAVED')).not.toBeInTheDocument()
  fireEvent.click(incoming)
  expect(screen.getByRole('region',{name:'Party statement'})).toHaveTextContent('₹2.00')
  fireEvent.click(screen.getByRole('button',{name:'Back to statement list'}))
  fireEvent.click(screen.getByRole('button', { name: 'Sent by me' }))
  const headings = screen.getAllByRole('heading', { name: 'Same agency' })
  expect(headings).toHaveLength(2)
  expect(within(headings[0].parentElement!).getByText('Awaiting party')).toBeVisible()
  expect(within(headings[1].parentElement!).getByText('Separate recipient')).toBeVisible()
  expect(screen.queryByText('Revoked party')).not.toBeInTheDocument()
  const open = screen.getByRole('button', { name: 'First recipient Sent, awaiting receipt' })
  fireEvent.click(open)
  expect(screen.getByRole('region',{name:'Party statement'})).toHaveTextContent('₹2.00')
  expect(screen.queryByText('RECEIVED-SAVED')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Awaiting party/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Back to statement list'}))
  expect(screen.queryByRole('region',{name:'Party statement'})).not.toBeInTheDocument()
})
it('does not show a late previous-owner load or a mismatched cached statement', async () => {
  let finish!: (value: Cache) => void
  const bad = send(entry('c', 'C', 'Mismatched copy'), 'WRONG-SCOPE')
  bad.published!.scope.company = 'other-company'
  vi.mocked(readRelayCache).mockImplementation(actor => actor === 'old' ?
    new Promise(resolve => { finish = resolve }) : Promise.resolve({ version:1, links: {c:bad} }))
  const renderFor = (actor: string) => <LotteryStatementHome actor={actor} language="en"/>
  const view = render(renderFor('old'))
  view.rerender(renderFor('new'))
  fireEvent.click(screen.getByRole('button', { name: 'Sent by me' }))
  await screen.findByText('Mismatched copy')
  fireEvent.click(screen.getByRole('button', { name: /Mismatched copy/ }))
  expect(screen.getByRole('status')).toHaveTextContent('No statement copy on this device yet.')
  expect(screen.getByRole('status').tagName).toBe('OUTPUT')
  expect(screen.queryByRole('region',{name:'Lottery ledger'})).not.toBeInTheDocument()
  await act(async () => finish({ version:1, links: {a:send(entry('a','A','Old owner recipient'), 'OLD')} }))
  expect(screen.queryByText('Old owner recipient')).not.toBeInTheDocument()
})

it('shows a source failure on the affected party without hiding another delivered copy', async () => {
 const broken=entry('bad','A','Failed source')
 const delivered=send(entry('ok','B','Successful sender'),'STILL-AVAILABLE')
 delivered.link.revision=1;delivered.link.acknowledged=1
 vi.mocked(readRelayCache).mockResolvedValue({version:1,links:{bad:broken,ok:delivered}})
 rememberRelayStages('one',new Map([[broken.link.id,'source']]))
 const view=render(<LotteryStatementHome actor="one" language="en"/>)
 try {
  fireEvent.click(screen.getByRole('button',{name:'Sent by me'}))
  fireEvent.click(await screen.findByRole('button',{name:/Failed source/}))
  const statuses=within(screen.getByRole('region',{name:'Party statement'})).getAllByRole('status')
  expect(statuses.map(node=>node.tagName)).toEqual(['OUTPUT','OUTPUT'])
  expect(statuses[0]).toHaveTextContent('Could not read this party’s account')
  expect(statuses[1]).toHaveTextContent('No statement copy on this device yet.')
  fireEvent.click(screen.getByRole('button',{name:'Back to statement list'}))
  fireEvent.click(screen.getByRole('button',{name:'Successful sender Delivered'}))
  expect(screen.getByRole('region',{name:'Party statement'})).toHaveTextContent('₹2.00')
  view.rerender(<LotteryStatementHome actor="other" language="en"/>)
  await screen.findByRole('button',{name:/Failed source/})
  expect(screen.queryByText('Could not read this party’s account')).not.toBeInTheDocument()
 } finally { clearRelayStages('one') }
})
