import { expect, it } from 'vitest'
import { personOpeningCommands } from './person-opening'

const person = () => ({ version: 1 as const, id: crypto.randomUUID(), kind: 'person' as const,
  date: '2026-12-01', name: '  Mira  ', note: '' })

it.each(['openingReceivable', 'openingPayable'] as const)('links %s to the new person with exact minor units', kind => {
  const p = person()
  const dueId = crypto.randomUUID()
  const [normalizedPerson, due] = personOpeningCommands({ person: p, due: { id: dueId, kind, amountMinor: '12345' } })
  expect(normalizedPerson).toMatchObject({ id: p.id, name: 'Mira' })
  expect(due).toEqual({ version: 1, id: dueId, date: p.date, note: '', kind,
    personId: p.id, amountMinor: '12345' })
})

it('rejects duplicate operation IDs and invalid opening balances before any write', () => {
  const p = person()
  expect(() => personOpeningCommands({ person: p, due: {
    id: p.id, kind: 'openingReceivable', amountMinor: '100',
  } })).toThrow('DAILY_COMMAND_INVALID')
  expect(() => personOpeningCommands({ person: p, due: {
    id: crypto.randomUUID(), kind: 'openingPayable', amountMinor: '0',
  } })).toThrow('DAILY_AMOUNT_INVALID')
})
