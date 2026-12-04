import { expect, it, vi } from 'vitest'
import { applyPartyCorrection, partyCorrectionCommands } from './party-correction'
import { post, type Command, type Entry } from './journal'

const header = { version: 1, date: '2026-11-03', note: '' } as const
const expense = { ...header, id: crypto.randomUUID(), kind: 'expense', wallet: 'cash', amountMinor: '425' } as const
const reversal = { ...header, id: crypto.randomUUID(), kind: 'reversal', originalId: expense.id } as const
const replacement = { ...expense, id: crypto.randomUUID(), correctionOf: expense.id, amountMinor: '600' }
const pair = partyCorrectionCommands({ reversal, replacement })
const original = post(expense)

it.each([
  { reversal: expense, replacement },
  { reversal, replacement, categoryId: 'invalid' },
  { reversal, replacement: { ...replacement, kind: 'transfer', from: 'cash', to: 'bank' }, categoryId: crypto.randomUUID() },
  { reversal, replacement: { ...replacement, correctionOf: crypto.randomUUID() } },
  { reversal: { ...reversal, id: replacement.id }, replacement },
] satisfies { reversal: Command; replacement: Command; categoryId?: string }[])('rejects unrelated commands, category assignments or reused operation IDs %#', input => {
  expect(() => partyCorrectionCommands(input)).toThrow('DAILY_CORRECTION_INVALID')
})

it.each(['missing', 'wrong-kind', 'different-date', 'half-replay'] as const)('denies %s corrections before appending either command', async scenario => {
  const lookup = new Map<string, Entry>([[expense.id, original]])
  if (scenario === 'missing') lookup.delete(expense.id)
  if (scenario === 'wrong-kind') lookup.set(expense.id, post({ ...expense, kind: 'income' }))
  if (scenario === 'different-date') lookup.set(expense.id, post({ ...expense, date: '2026-11-02' }))
  if (scenario === 'half-replay') lookup.set(reversal.id, post(reversal, original))
  const append = vi.fn()
  await expect(applyPartyCorrection(pair, async id => lookup.get(id), append)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  expect(append).not.toHaveBeenCalled()
})

it('passes reversal before replacement to the existing transaction', async () => {
  const append = vi.fn().mockResolvedValueOnce('reversal receipt').mockResolvedValueOnce('replacement receipt')
  await expect(applyPartyCorrection(pair, async id => id === expense.id ? original : undefined, append)).resolves.toBe('replacement receipt')
  expect(append.mock.calls).toEqual([[pair[0]], [pair[1]]])
})
