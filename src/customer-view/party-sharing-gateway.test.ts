import { describe, expect, it } from 'vitest'
import { advertiseRecentStatement, partySharingDatabaseCommand } from './party-sharing-gateway'

describe('customer recent-statement command adapter', () => {
  it('forwards only the signed-link lookup and canonical read window to the existing SQL authorization', () => {
    const command = { action: 'recent-statement', id: 'share-fixture', organizationId: 'other-company',
      partyId: 'other-party', recipient: 'other-user', offset: 2, from: '2026-01-01', to: '2026-01-31' }
    expect(partySharingDatabaseCommand(command)).toEqual({
      action: 'statement', id: 'share-fixture', from: '0001-01-01', to: '9999-12-31', offset: 0,
    })
    expect(command).toMatchObject({ action: 'recent-statement', recipient: 'other-user' })
  })

  it('preserves the existing explicit statement window and other consent commands', () => {
    const legacy = { action: 'statement', id: 'share-fixture', from: '2026-11-01', to: '2026-11-30', offset: 100 }
    const accept = { action: 'accept', id: 'share-fixture' }
    expect(partySharingDatabaseCommand(legacy)).toBe(legacy)
    expect(partySharingDatabaseCommand(accept)).toBe(accept)
  })

  it('adds only the read capability to list entries without changing their permissions', () => {
    const entries = Object.freeze([
      Object.freeze({ id: 'active', status: 'accepted', outgoing: false }),
      Object.freeze({ id: 'revoked', status: 'revoked', outgoing: true }),
    ])
    expect(advertiseRecentStatement(entries)).toEqual(entries.map(entry => ({ ...entry, recentStatement: true })))
    expect(entries.every(entry => !('recentStatement' in entry))).toBe(true)
    expect(advertiseRecentStatement(null)).toBeNull()
  })
})
