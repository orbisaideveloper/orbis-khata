import { expect, it } from 'vitest'
import { emptyDeviceLocalSnapshot } from '../demo/store'
import { encryptFinancialBackup, financialBackupCodec, generateFinancialBackupKey, inspectFinancialBackup } from './financial-backup'

const actor = 'synthetic-account'
const recoveryKey = new Uint8Array(32).fill(51)

it('requires an owner, a supported snapshot version and a 256-bit recovery key before encrypting', async () => {
  const valid = emptyDeviceLocalSnapshot()
  await expect(encryptFinancialBackup('', valid, recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
  await expect(encryptFinancialBackup(actor, { ...valid, version: 8 as 1 }, recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
  await expect(encryptFinancialBackup(actor, valid, new Uint8Array(31))).rejects.toThrow('FINANCIAL_BACKUP_KEY_INVALID')
  const archive = await encryptFinancialBackup(actor, valid, recoveryKey)
  await expect(inspectFinancialBackup(archive, '', recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
  await expect(inspectFinancialBackup(archive, 'another-owner', recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
  await expect(inspectFinancialBackup(archive, actor, recoveryKey)).resolves.toEqual(valid)
})

it('does not accept backups for another archive family, short streams or modified authenticated bytes', async () => {
  const state = emptyDeviceLocalSnapshot()
  const foreign = await financialBackupCodec('orbis.khata.daily-ledger.backup.v1').encrypt(actor, state, recoveryKey)
  await expect(inspectFinancialBackup(foreign, actor, recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_ARCHIVE_INVALID')
  const archive = await encryptFinancialBackup(actor, state, recoveryKey)
  await expect(inspectFinancialBackup(archive.slice(0, 12), actor, recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_ARCHIVE_INVALID')
  const altered = archive.slice()
  altered[altered.length - 1] ^= 1
  await expect(inspectFinancialBackup(altered, actor, recoveryKey)).rejects.toMatchObject({ name: 'OperationError' })
  await expect(inspectFinancialBackup(archive, actor, new Uint8Array(32).fill(33))).rejects.toMatchObject({ name: 'OperationError' })
  await expect(inspectFinancialBackup(archive, actor, recoveryKey)).resolves.toEqual(state)
})

it('uses random recovery keys and re-encrypts the same ledger without a deterministic ciphertext', async () => {
  const generated = generateFinancialBackupKey()
  expect(generated).toHaveLength(32)
  expect(generateFinancialBackupKey()).not.toEqual(generated)
  const state = { ...emptyDeviceLocalSnapshot(), companies: [{ id: 'synthetic-shop', name: 'Synthetic shop' }] }
  const first = await encryptFinancialBackup(actor, state, generated)
  const second = await encryptFinancialBackup(actor, state, generated)
  expect(first).not.toEqual(second)
  await expect(inspectFinancialBackup(first, actor, generated)).resolves.toEqual(state)
  await expect(inspectFinancialBackup(second, actor, generated)).resolves.toEqual(state)
})

it('rejects an oversized snapshot or archive without accepting a partial ledger', async () => {
  const codec = financialBackupCodec('synthetic-size-boundary')
  const oversized = { fixture: 'x'.repeat(32 * 1024 * 1024) }
  await expect(codec.encrypt(actor, oversized, recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_TOO_LARGE')
  await expect(codec.inspect(new Uint8Array(33 * 1024 * 1024), actor, recoveryKey)).rejects.toThrow('FINANCIAL_BACKUP_ARCHIVE_INVALID')
})
