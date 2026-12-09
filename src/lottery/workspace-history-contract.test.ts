import { expect, it } from 'vitest'
import { historyFragmentSize, historyPage, historyPageRows, parseHistoryRequest } from './workspace-history'

const request = { organizationId: 'fixture-org', kind: 'ledger' }

it.each([
  { organizationId: '' }, { organizationId: 'x'.repeat(129) }, { organizationId: null },
  { kind: 'sales' }, { search: 17 }, { search: 'x'.repeat(101) },
  { revision: '8' }, { ordinal: '1', offset: '0' }, { revision: '7', ordinal: '3' },
  { revision: '9223372036854775808', ordinal: '1', offset: '0' },
  { revision: '7', ordinal: '9223372036854775808', offset: '0' },
  { revision: '7', ordinal: '3', offset: 0 }, { revision: '7', ordinal: '3', offset: '1000000000' },
])('rejects malformed or out-of-range scopes/cursors without falling back to an unpinned query (%j)', patch => {
  expect(parseHistoryRequest({ ...request, ...patch })).toBeNull()
})

it('retains scope and immutable bigint cursor values without precision loss', () => {
  expect(parseHistoryRequest({ ...request, kind: 'audit', revision: '9223372036854775807', ordinal: '9007199254740993', offset: '24000' }))
    .toEqual({ ...request, kind: 'audit', search: '', cursor: { revision: '9223372036854775807', ordinal: '9007199254740993', offset: 24000 } })
})

it('resumes a fragmented ledger record before moving to the next ordinal of the same revision', () => {
  const first = { id: 'bill', ordinal: '4', json: 'x'.repeat(historyFragmentSize), length: historyFragmentSize + 1, offset: 0 }
  const next = { id: 'receipt', ordinal: '5', json: 'paid', length: 4, offset: 0 }
  const head = historyPage('99', [first, next])
  expect(head.entries).toEqual([{ id: 'bill', json: first.json, offset: 0, complete: false }])
  expect(head.next).toEqual({ revision: '99', ordinal: '4', offset: historyFragmentSize })
  const tail = historyPage('99', [{ ...first, json: 'x', offset: historyFragmentSize }, next])
  expect(tail.entries).toEqual([
    { id: 'bill', json: 'x', offset: historyFragmentSize, complete: true },
    { id: 'receipt', json: 'paid', offset: 0, complete: true },
  ])
  expect(tail.next).toBeNull()
})

it('paginates at the exact row boundary without losing or duplicating entries', () => {
  const input = Array.from({ length: historyPageRows + 1 }, (_, index) => ({
    id: `ledger-${index}`, ordinal: String(index + 1), length: 2, json: '{}', offset: 0,
  }))
  const first = historyPage('18', input)
  expect(first.next).toEqual({ revision: '18', ordinal: String(historyPageRows + 1), offset: 0 })
  const tail = historyPage('18', input.slice(historyPageRows))
  expect([...first.entries, ...tail.entries].map(row => row.id)).toEqual(input.map(row => row.id))
  expect(tail.next).toBeNull()
})
