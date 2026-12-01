import { expect, it } from 'vitest'
import { normalize, post } from './journal'

const original = { kind: 'person' as const, version: 1 as const, id: crypto.randomUUID(),
  name: 'Asha', note: '', date: '2026-11-30' }

it('preserves older serialized person command exactly when optional contact is omitted', () => {
  expect(normalize(original)).toEqual(original)
  expect(post(normalize(original)).postings).toEqual([])
})

it('validates and normalizes optional contact without monetary postings', () => {
  const person = normalize({ ...original, phone: '  9876543210  ', address: '  Home Road  ' })
  expect(person).toMatchObject({ kind: 'person', phone: '9876543210', address: 'Home Road' })
  expect(post(person).postings).toEqual([])
  expect(normalize({ ...original, phone: '' })).toEqual(original)
  expect(() => normalize({ ...original, phone: 'a'.repeat(33) })).toThrow('DAILY_COMMAND_INVALID')
  expect(() => normalize({ ...original, address: 'a'.repeat(241) })).toThrow('DAILY_COMMAND_INVALID')
  expect(() => normalize({ ...original, phone: 'hi\nthere' })).toThrow('DAILY_COMMAND_INVALID')
})
