import type { DeviceLocalSnapshot } from '../demo/store'
import type { RelayPorts } from '../customer-view/relay/sync'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fixture = vi.hoisted(() => ({
  ensureSchema:vi.fn(),ownsConnection:vi.fn(),closeConnection:vi.fn(),
  rows: new Map<string, Uint8Array>(),
  qualityBuildInfo: vi.fn(),
  hardwareStatus: vi.fn(),
  hasWrappedSecret: vi.fn(),
  credential: vi.fn(),
  deviceLockStatus: vi.fn(),
  encryptionConfigured: vi.fn(),
  secretStored: vi.fn(),
  databaseExists: vi.fn(),
  keyStatus: vi.fn(),
  createPassphrase: vi.fn(),
  setEncryptionSecret: vi.fn(),
  request: vi.fn(),
  masters: vi.fn(),
  restore: vi.fn(),
  journal: vi.fn(),
  registerScope: vi.fn(),
  outbox: new Map<string, string>(),
  failManifest: vi.fn(),
  chunkWrites:vi.fn(),
  state: undefined as unknown as DeviceLocalSnapshot,
}))

vi.mock('@capacitor-community/sqlite', () => ({
  CapacitorSQLite: {},
  SQLiteConnection: class {
    isInConfigEncryption() { return fixture.encryptionConfigured() }
    isSecretStored() { return fixture.secretStored() }
    isDatabase(name: string) { return fixture.databaseExists(name) }
    setEncryptionSecret(secret: string) { return fixture.setEncryptionSecret(secret) }
  },
}))
vi.mock('@capacitor/core', () => ({
  registerPlugin: () => ({
    deviceLockStatus: fixture.deviceLockStatus,
    status: fixture.keyStatus,
    getOrCreatePassphrase: fixture.createPassphrase,
  }),
}))
vi.mock('../local-db/android-sqlcipher-runtime', () => ({ createAndroidSqlcipherRuntime: () => ({ hasKeystoreWrappedSecret: fixture.hasWrappedSecret,ownsConnection:fixture.ownsConnection,close:fixture.closeConnection }) }))
vi.mock('../quality-centre/build-info',()=>({readQualityBuildInfo:fixture.qualityBuildInfo}))
vi.mock('../local-db/native-cipher-gate', () => ({
  openVerifiedAndroidSqlcipher: async () => ({
    all: async (sql:string,params:string[]) => sql.includes('FROM local_snapshots') && sql.includes('state-part-%')
      ? [...fixture.rows.keys()].filter(key=>key.startsWith(params[0]+':state-part-')).map(key=>({object_id:key.split(':')[1]}))
      : [],
    get: async (sql: string, params: string[]) => {
      if (sql.includes('count(*) AS total FROM personal_ledger_outbox_v1')) return { total: 0 }
      if (sql.includes('FROM local_outbox')) {
        const state = fixture.outbox.get(params.join(':'))
        return state && (!sql.includes("state<>'synced'") || state !== 'synced') ? { operation_id: 'test-operation' } : null
      }
      const bytes = fixture.rows.get(`${params[0]}:${params[3]}`)
      return bytes ? { sealed_hex: Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('') } : null
    },
    run: async (sql: string, params: [string, string, string, string, string, Uint8Array]) => {
      if (sql.includes('INSERT INTO local_outbox')) return fixture.journal()
      if(sql.includes('DELETE FROM local_snapshots')){
        const prefix=params[0]+':state-part-'
        if(sql.includes("LIKE 'state-part-%'")) for(const key of fixture.rows.keys()){if(key.startsWith(prefix))fixture.rows.delete(key)}
        else fixture.rows.delete(params[0]+':'+params[3])
      }
      if (sql.includes('INSERT INTO local_snapshots')) {
        if(params[3].startsWith('state-part-'))fixture.chunkWrites(params[3])
        if (sql.includes('ON CONFLICT') && !params[3].startsWith('state-part-')) fixture.failManifest()
        fixture.rows.set(`${params[0]}:${params[3]}`, params[5])
      }
      return { changes: 1 }
    },
    transaction: async <T>(work: () => Promise<T>) => {
      const prior = new Map(fixture.rows)
      try {
        return await work()
      } catch (error) {
        fixture.rows = prior
        throw error
      }
    },
  }),
}))
vi.mock('../local-db/sqlite-repository', () => ({
  ensureLocalSchema: fixture.ensureSchema,
  createLocalSqliteRepository: () => ({ registerScope: fixture.registerScope }),
}))
vi.mock('../offline-integration/android-hardware-codec', () => ({
  createAndroidHardwareRecordCodec: () => ({
    verifyDeviceCredential: fixture.credential,
    hardwareStatus: fixture.hardwareStatus,
    seal: async (text: string) => new TextEncoder().encode(text.padEnd(29)),
    unseal: async (bytes: Uint8Array) => new TextDecoder().decode(bytes).trimEnd(),
  }),
}))
vi.mock('../demo/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../demo/store')>(),
  demoRequest: fixture.request,
  demoMasters: fixture.masters,
  readDeviceLocalSnapshot: () => structuredClone(fixture.state),
  restoreDeviceLocalSnapshot: (state: typeof fixture.state) => {
    fixture.restore(state)
    fixture.state = structuredClone(state)
  },
}))

const { emptyDeviceLocalSnapshot } = await vi.importActual<typeof import('../demo/store')>('../demo/store')
const demoCompany = { id: 'demo-company', name: 'Demo' }

const actor = '01234567-89ab-7def-8123-456789abcdef'
const displayId = 'ORB-U-ABCDEFGH'
const hint = 'orbis.khata.android.local.actor.v1'

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  fixture.ensureSchema.mockResolvedValue(undefined)
  fixture.ownsConnection.mockReturnValue(false)
  fixture.closeConnection.mockResolvedValue(undefined)
  localStorage.clear()
  fixture.rows.clear()
  fixture.outbox.clear()
  fixture.state = emptyDeviceLocalSnapshot()
  fixture.deviceLockStatus.mockResolvedValue({ secure: true })
  fixture.encryptionConfigured.mockResolvedValue({ result: true })
  fixture.secretStored.mockResolvedValue({ result: true })
  fixture.databaseExists.mockResolvedValue({ result: false })
  fixture.keyStatus.mockResolvedValue({ nativePlatform: 'android', hardwareBacked: true, secretPresent: true })
  fixture.credential.mockResolvedValue(true)
  fixture.journal.mockResolvedValue({ changes: 1 })
})

describe('Android local accounting runtime', () => {
  it('requires valid central identity and a device credential', async () => {
    const runtime = await import('./runtime')
    await expect(runtime.enrollVerifiedCentralIdentity('invalid', displayId))
      .rejects.toThrow('ANDROID_LOCAL_CENTRAL_IDENTITY_INVALID')
    expect(fixture.credential).not.toHaveBeenCalled()
    fixture.credential.mockResolvedValue(false)
    await expect(runtime.enrollVerifiedCentralIdentity(actor, displayId))
      .rejects.toThrow('ANDROID_DEVICE_CREDENTIAL_REQUIRED')
    expect(localStorage.getItem(hint)).toBeNull()
  })

  it('enrolls, persists a mutation, and restores it after a fresh module load', async () => {
    const runtime = await import('./runtime')
    expect(await runtime.restoreNativeOfflineIdentity()).toBeNull()
    await runtime.enrollVerifiedCentralIdentity(actor, displayId)
    expect(runtime.nativeLocalActor()).toBe(actor)
    expect(runtime.nativeLocalDisplayId()).toBe(displayId)

    fixture.request.mockImplementationOnce(async () => {
      fixture.state.companies.push(demoCompany)
      return { saved: true }
    })
    await expect(runtime.nativeLocalRequest('create', { table: 'khata_companies', row: { id: 'demo-company' } }))
      .resolves.toEqual({ saved: true })
    expect(fixture.journal).toHaveBeenCalledOnce()

    vi.resetModules()
    fixture.state = emptyDeviceLocalSnapshot()
    const restarted = await import('./runtime')
    await expect(restarted.restoreNativeOfflineIdentity()).resolves.toEqual({ actorId: actor, displayId })
    expect(fixture.state.companies).toEqual([demoCompany])
    fixture.masters.mockReturnValue({ parties: [] })
    await expect(restarted.nativeLocalRequest('masters', { company: 'demo-company' }))
      .resolves.toEqual({ parties: [] })
    expect(fixture.journal).toHaveBeenCalledOnce()

    restarted.lockNativeOfflineIdentity()
    expect(restarted.nativeLocalDisplayId()).toBeNull()
    await expect(restarted.nativeLocalRequest('companies', {})).rejects.toThrow('ANDROID_LOCAL_UNLOCK_REQUIRED')
  })

  it('restores the durable snapshot after a journal write fails and permits a retry', async () => {
    const runtime = await import('./runtime')
    await runtime.enrollVerifiedCentralIdentity(actor, displayId)
    fixture.request.mockImplementation(async () => {
      fixture.state.companies.push(demoCompany)
      return { saved: true }
    })
    fixture.journal.mockResolvedValueOnce({ changes: 0 })
    const input = { table: 'khata_companies', row: { id: 'demo-company' } }
    await expect(runtime.nativeLocalRequest('create', input))
      .rejects.toThrow('ANDROID_LOCAL_SAVE_UNCERTAIN_REVIEW_LEDGER')
    expect(fixture.state.companies).toEqual([])
    await expect(runtime.nativeLocalRequest('create', input)).resolves.toEqual({ saved: true })
    expect(fixture.state.companies).toEqual([demoCompany])
  })

  it('fails closed when an enrolled snapshot loses a chunk', async () => {
    const runtime = await import('./runtime')
    await runtime.enrollVerifiedCentralIdentity(actor, displayId)
    fixture.rows.delete(`${actor}:state-part-0`)
    vi.resetModules()
    const restarted = await import('./runtime')
    await expect(restarted.restoreNativeOfflineIdentity()).rejects.toThrow('ANDROID_LOCAL_STATE_CHUNK_MISSING')
    expect(restarted.nativeLocalActor()).toBeNull()
  })
})

it('restores an encrypted identity after restart without a screen lock until explicit sign-out', async () => {
  fixture.deviceLockStatus.mockResolvedValue({ secure: false })
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  vi.resetModules()
  const restarted = await import('./runtime')
  await expect(restarted.restoreNativeOfflineIdentity()).resolves.toEqual({ actorId: actor, displayId })
  expect(fixture.credential).not.toHaveBeenCalled()
  restarted.lockNativeOfflineIdentity()
  await expect(restarted.restoreNativeOfflineIdentity()).resolves.toBeNull()
})

it('does not reopen an expired offline identity on a phone without a screen lock', async () => {
  fixture.deviceLockStatus.mockResolvedValue({ secure: false })
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  vi.resetModules()
  const restarted = await import('./runtime')
  const future = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 366 * 86_400_000)
  try {
    await expect(restarted.restoreNativeOfflineIdentity()).rejects.toThrow('ANDROID_LOCAL_IDENTITY_EXPIRED_OR_INVALID')
    expect(restarted.nativeLocalActor()).toBeNull()
  } finally {
    future.mockRestore()
  }
})

it('previews and restores an authenticated backup once without overwriting existing books', async () => {
  const runtime = await import('./runtime')
  const { encryptFinancialBackup, generateFinancialBackupKey, inspectFinancialBackup } = await import('../sync/financial-backup')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const snapshot = emptyDeviceLocalSnapshot()
  snapshot.companies.push({ id: 'demo-company', name: 'Demo' })
  const lotteryState = { organizations: [{ id: 'lottery-shop', name: 'Lottery shop' }] }
  snapshot.workspaceEvents['android-lottery:state'] = { payload: '', result: lotteryState }
  const key = generateFinancialBackupKey()
  const archive = await encryptFinancialBackup(actor, snapshot, key)
  await expect(runtime.previewNativeFinancialBackup(archive, actor, key)).resolves.toEqual({ companies: 1, entries: 0 })
  await expect(runtime.openNativeFinancialBackupCopy(archive, actor, key)).resolves.toEqual([{ ...snapshot.companies[0], entries: [], selectable: [] }])
  expect(fixture.state.companies).toEqual([])
  await runtime.restoreNativeFinancialBackup(archive, actor, key)
  expect(fixture.state.companies).toEqual(snapshot.companies)
  expect(fixture.state.workspaceEvents['android-lottery:state'].result).toEqual(lotteryState)
  const exported = await runtime.exportNativeFinancialBackup(key, actor)
  await expect(inspectFinancialBackup(exported, actor, key)).resolves.toEqual(snapshot)
  await expect(runtime.restoreNativeFinancialBackup(archive, actor, key)).resolves.toBeUndefined()
  expect(fixture.state.companies).toEqual(snapshot.companies)
  snapshot.companies[0].name = 'Older name'
  const divergent = await encryptFinancialBackup(actor, snapshot, key)
  await expect(runtime.restoreNativeFinancialBackup(divergent, actor, key)).rejects.toThrow('FINANCIAL_RESTORE_COMPANY_CONFLICT')
  expect(fixture.state.companies).toEqual([{ id: 'demo-company', name: 'Demo' }])
})

it('restores an independent company into existing books without creating duplicates', async () => {
  const runtime = await import('./runtime')
  const { encryptFinancialBackup, generateFinancialBackupKey } = await import('../sync/financial-backup')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const key = generateFinancialBackupKey()
  const { emptyPartyDetails } = await import('../demo/master-model')
  const current = { ...emptyDeviceLocalSnapshot(), companies: [demoCompany] }
  const oldCompany = { id: 'archived-shop', name: 'Archived shop' }
  const archivedItem = { id: 'archived-item', company: oldCompany.id, name: 'Archived item', unit: 'pc', code: '', default_rate: null }
  const party = { ...emptyPartyDetails, id: 'archived-customer', company: oldCompany.id, name: 'Customer', kind: 'customer' as const, receivable: '0', payable: '0' }
  const entry = {
    id: 'archived-sale', company: oldCompany.id, party_id: party.id, party_name: party.name,
    kind: 'sale' as const, effective_date: '2026-10-25', amount_minor: '10000',
    debit_account: 'receivable' as const, credit_account: 'sales' as const, reference: '', note: '', reversed: false,
  }
  const archived = { ...emptyDeviceLocalSnapshot(), companies: [oldCompany], items: [archivedItem], parties: [party], entries: [entry] }
  await runtime.restoreNativeFinancialBackup(await encryptFinancialBackup(actor, current, key), actor, key)
  const archive = await encryptFinancialBackup(actor, archived, key)
  fixture.outbox.set(actor + ':' + oldCompany.id, 'pending')
  await expect(runtime.restoreNativeFinancialBackup(archive, actor, key)).rejects.toThrow('FINANCIAL_RESTORE_PENDING_CHANGES')
  expect(fixture.state).toEqual(current)
  fixture.outbox.delete(actor + ':' + oldCompany.id)
  fixture.outbox.set(actor + ':' + demoCompany.id, 'pending')
  await runtime.restoreNativeFinancialBackup(archive, actor, key)
  await runtime.restoreNativeFinancialBackup(archive, actor, key)
  expect(fixture.outbox.get(actor + ':' + demoCompany.id)).toBe('pending')
  expect(fixture.state.companies).toEqual([demoCompany, oldCompany])
  expect(fixture.state.items).toEqual([archivedItem])
  expect(fixture.state.entries).toEqual([entry])
})

it('rejects an older backup that contains a locally deleted master', async () => {
  const runtime = await import('./runtime')
  const { encryptFinancialBackup, generateFinancialBackupKey } = await import('../sync/financial-backup')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const key = generateFinancialBackupKey()
  const item = { id: 'old-item', company: demoCompany.id, name: 'Old item', unit: 'pc', code: '', default_rate: null }
  const current = {
    ...emptyDeviceLocalSnapshot(), companies: [demoCompany],
    deletedMasters: [{ company: item.company, id: item.id, kind: 'item' as const }],
  }
  const older = { ...emptyDeviceLocalSnapshot(), companies: [demoCompany], items: [item] }
  await runtime.restoreNativeFinancialBackup(await encryptFinancialBackup(actor, current, key), actor, key)
  const archive = await encryptFinancialBackup(actor, older, key)
  await expect(runtime.restoreNativeFinancialBackup(archive, actor, key))
    .rejects.toThrow('FINANCIAL_RESTORE_DELETED_MASTER_CONFLICT')
  expect(fixture.state).toEqual(current)
})

it('reads the device backup key after restart only for its unlocked owner', async () => {
  const runtime = await import('./runtime')
  const key = 'ab'.repeat(32)
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  await expect(runtime.readNativeDriveRecoveryKey(actor)).resolves.toBeNull()
  await expect(runtime.saveNativeDriveRecoveryKey(actor, 'invalid')).rejects.toThrow('FINANCIAL_BACKUP_KEY_INVALID')
  await runtime.saveNativeDriveRecoveryKey(actor, key)
  expect(JSON.stringify(localStorage)).not.toContain(key)
  vi.resetModules()
  const restarted = await import('./runtime')
  await expect(restarted.readNativeDriveRecoveryKey(actor)).rejects.toThrow('ANDROID_LOCAL_UNLOCK_REQUIRED')
  await restarted.restoreNativeOfflineIdentity()
  await expect(restarted.readNativeDriveRecoveryKey(actor)).resolves.toBe(key)
  await expect(restarted.readNativeDriveRecoveryKey('other')).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(restarted.saveNativeDriveRecoveryKey('other', key)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
})

it('reads the unlocked company list without writing to the encrypted journal', async () => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  fixture.request.mockResolvedValue([{ id: 'local-shop', name: 'Local shop' }])
  await expect(runtime.readNativeCompaniesForComparison('other')).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.readNativeCompaniesForComparison(actor)).resolves.toEqual([{ id: 'local-shop', name: 'Local shop' }])
  expect(fixture.request).toHaveBeenCalledExactlyOnceWith('companies', {})
  expect(fixture.journal).not.toHaveBeenCalled()
})

it('updates a linked company in durable storage without duplicating it or overwriting a local edit', async () => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const company = demoCompany.id
  const archive = {
    ...emptyDeviceLocalSnapshot(),
    actor, company: demoCompany, settings: null, unsupported: false,
    expenseProfiles: null, productionRoutes: {}, balances: {},
  }
  await expect(runtime.readNativeSyncCompanies(actor)).resolves.toEqual([])
  await runtime.importNativeCompany(actor, company, archive)
  await expect(runtime.readNativeSyncCompanies(actor)).resolves.toEqual([demoCompany])
  const updated = { ...archive, company: { ...demoCompany, name: 'Updated on web' } }
  await expect(runtime.syncNativeCompany(actor, company, updated)).resolves.toMatchObject({ changed: true })

  vi.resetModules()
  const restarted = await import('./runtime')
  await restarted.restoreNativeOfflineIdentity()
  expect(fixture.state.companies).toEqual([updated.company])
  await expect(restarted.syncNativeCompany(actor, company, updated)).resolves.toMatchObject({ changed: false })
  fixture.request.mockImplementationOnce(async () => {
    fixture.state.companies[0].name = 'Edited on Android'
  })
  await restarted.nativeLocalRequest('create', { table: 'khata_companies', row: { id: company } })
  await expect(restarted.syncNativeCompany(actor, company, updated)).rejects.toThrow('KHATA_COMPANY_SYNC_CONFLICT')
  expect(fixture.state.companies[0].name).toBe('Edited on Android')
})

async function legacyCompanyFixture() {
  const runtime = await import('./runtime')
  const { mergeCompanyExport, parseCompanyExport } = await import('../sync/company-transfer')
  const { defaultSettings } = await import('../accounting/workspace-contract')
  const { emptyPartyDetails } = await import('../demo/master-model')
  const { encryptFinancialBackup, generateFinancialBackupKey } = await import('../sync/financial-backup')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const company = { id: 'arko', name: 'Arko' }
  const deepa = { id: 'deepa', name: 'Deepa' }
  const supplier = { ...emptyPartyDetails, id: 'supplier', company: company.id, name: 'Supplier', kind: 'supplier' as const, receivable: '0', payable: '0' }
  const customer = { ...supplier, id: 'customer', kind: 'customer' as const, name: 'Customer' }
  const purchase = { id: 'purchase', company: company.id, party_id: supplier.id, party_name: supplier.name, kind: 'purchase', effective_date: '2026-11-16', amount_minor: '100000', debit_account: 'purchases', credit_account: 'payable', reference: '1', note: '', reversed: false }
  const payment = { ...purchase, id: 'payment', kind: 'payment', amount_minor: '50000', debit_account: 'payable', credit_account: 'cash' }
  const sale = { ...purchase, id: 'sale', party_id: customer.id, party_name: customer.name, kind: 'sale', debit_account: 'receivable', credit_account: 'sales' }
  const receipt = { ...sale, id: 'receipt', kind: 'receipt', amount_minor: '60000', debit_account: 'cash', credit_account: 'receivable' }
  const settings = defaultSettings()
  const counter = 'arko:sale:2026'
  const first = {
    ...emptyDeviceLocalSnapshot(), actor, company, settings, unsupported: false, expenseProfiles: null, productionRoutes: {},
    parties: [supplier], items: [{ id: 'old-item', company: company.id, name: 'Old item', unit: 'pc', code: '', default_rate: '0' }],
    entries: [purchase, payment], fiscalCounters: { [counter]: '1' },
    balances: { purchases: '100000', payable: '-50000', cash: '-50000' },
  }
  const local = { ...emptyDeviceLocalSnapshot(), companies: [deepa] }
  const legacy = mergeCompanyExport(local, parseCompanyExport(first, company.id, actor))
  const key = generateFinancialBackupKey()
  await runtime.restoreNativeFinancialBackup(await encryptFinancialBackup(actor, legacy, key), actor, key)
  const web = {
    ...first, entries: [...first.entries, sale, receipt], parties: [supplier, customer],
    items: [...first.items, { id: 'item', company: company.id, name: 'Item', unit: 'pc', code: '', default_rate: '0' }],
    paymentLinks: { receipt: { bill: sale.id, account: 'cash' } },
    settings: { ...settings, next: { ...settings.next, sale: '2' } }, fiscalCounters: { [counter]: '2' },
    balances: { ...first.balances, sales: '-100000', receivable: '40000', cash: '10000' },
  }
  return { runtime, company, deepa, legacy, web }
}

it('syncs a pre-baseline Arko import after a Web sale, receipt and numbering advance', async () => {
  const { runtime, company, deepa, web } = await legacyCompanyFixture()
  await expect(runtime.syncNativeCompany(actor, company.id, web)).resolves.toMatchObject({ changed: true })
  expect(fixture.state.companies).toEqual([deepa, company])
  expect(fixture.state.parties).toHaveLength(2)
  expect(fixture.state.items).toHaveLength(2)
  expect(fixture.state.entries.map(row => row.id)).toEqual(['purchase', 'payment', 'sale', 'receipt'])
  expect(fixture.state.paymentLinks.receipt.bill).toBe('sale')
  const { checkImportedLedger } = await import('../demo/store')
  expect(() => checkImportedLedger(fixture.state, company.id, web.balances)).not.toThrow()
  await expect(runtime.syncNativeCompany(actor, company.id, web)).resolves.toMatchObject({ changed: false })
})

it('blocks queued local work but ignores acknowledgements and other companies outbox rows', async () => {
  const { runtime, company, deepa, legacy, web } = await legacyCompanyFixture()
  const key = actor + ':' + company.id
  fixture.outbox.set(actor + ':' + deepa.id, 'queued')
  fixture.outbox.set(key, 'queued')
  await expect(runtime.syncNativeCompany(actor, company.id, web)).rejects.toMatchObject({ reason: 'PENDING_LOCAL_OUTBOX' })
  expect(fixture.state).toEqual(legacy)
  expect(fixture.outbox.get(key)).toBe('queued')
  fixture.outbox.set(key, 'synced')
  await expect(runtime.syncNativeCompany(actor, company.id, web)).resolves.toMatchObject({ changed: true })
})

it('rejects existing Web record changes on a legacy import and accepts them after establishing a baseline', async () => {
  const { runtime, company, legacy, web } = await legacyCompanyFixture()
  const changed = { ...web, entries: web.entries.map(row => row.id === 'purchase' ? { ...row, note: 'Web correction' } : row) }
  await expect(runtime.syncNativeCompany(actor, company.id, changed)).rejects.toMatchObject({ reason: 'LEGACY_RECORD_MISMATCH' })
  expect(fixture.state).toEqual(legacy)
  await runtime.syncNativeCompany(actor, company.id, web)
  await expect(runtime.syncNativeCompany(actor, company.id, changed)).resolves.toMatchObject({ changed: true })
})

it('rejects foreign scope, bad balances and interrupted snapshot writes without changing durable books', async () => {
  const { runtime, company, legacy, web } = await legacyCompanyFixture()
  const disk = new Map(fixture.rows)
  await expect(runtime.syncNativeCompany('other-owner', company.id, web)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.syncNativeCompany(actor, 'deepa', web)).rejects.toThrow('EXPORT_INVALID')
  await expect(runtime.syncNativeCompany(actor, company.id, { ...web, balances: { ...web.balances, cash: '0' } })).rejects.toThrow('LEDGER_MISMATCH')
  fixture.failManifest.mockImplementationOnce(() => { throw new Error('test SQLite write failure') })
  await expect(runtime.syncNativeCompany(actor, company.id, web)).rejects.toThrow('test SQLite write failure')
  expect(fixture.state).toEqual(legacy)
  expect(fixture.rows).toEqual(disk)
  vi.resetModules()
  const restarted = await import('./runtime')
  await restarted.restoreNativeOfflineIdentity()
  expect(fixture.state).toEqual(legacy)
})

it('persists Lottery imports atomically and leaves the old snapshot intact if saving fails', async () => {
  const runtime = await import('./runtime')
  const { runLottery } = await import('../lottery/service')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const created = await runLottery({}, { method: 'createOrganization', payload: { name: 'Synthetic Lottery' }, operationId: crypto.randomUUID() }, actor)
  const payload = { actor, version: 1, state: created.state }
  const before = structuredClone(fixture.state)
  fixture.failManifest.mockImplementationOnce(() => { throw new Error('storage unavailable') })
  await expect(runtime.syncNativeLottery(actor, payload)).rejects.toThrow('storage unavailable')
  expect(fixture.state).toEqual(before)
  expect(await runtime.readNativeLotterySyncState(actor)).toEqual({ linked: false, organizations: [] })
  await expect(runtime.syncNativeLottery(actor, payload)).resolves.toEqual({ changed: true })
  await expect(runtime.syncNativeLottery(actor, payload)).resolves.toEqual({ changed: false })
  expect((await runtime.readNativeLotterySyncState(actor)).linked).toBe(true)
  await expect(runtime.syncNativeLottery('other', payload)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
})

it('persists customer statements in encrypted local storage before acknowledgement and isolates actors',async()=>{
 const runtime=await import('./runtime')
 await runtime.enrollVerifiedCentralIdentity(actor,displayId)
 expect(await runtime.readNativeStatementRelay(actor)).toBeNull()
 const value={version:1,links:{synthetic:{revision:1,dataset:{scope:{company:'Synthetic'},rows:[]}}}}
 await runtime.saveNativeStatementRelay(actor,value)
 expect(await runtime.readNativeStatementRelay(actor)).toEqual(value)
 await expect(runtime.readNativeStatementRelay('other')).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
 await expect(runtime.saveNativeStatementRelay('other',value)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
 vi.resetModules();fixture.state=emptyDeviceLocalSnapshot()
 const reopened=await import('./runtime');await reopened.restoreNativeOfflineIdentity()
 expect(await reopened.readNativeStatementRelay(actor)).toEqual(value)
 reopened.lockNativeOfflineIdentity()
 await expect(reopened.readNativeStatementRelay(actor)).rejects.toThrow('ANDROID_LOCAL_UNLOCK_REQUIRED')
})


it('does not export an active native snapshot for a different backup owner', async () => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const key = new Uint8Array(32).fill(7)
  await expect(runtime.exportNativeFinancialBackup(key, '22222222-2222-7222-8222-222222222222'))
    .rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.exportNativeFinancialBackup(key, actor)).resolves.toBeInstanceOf(Uint8Array)
})

it('requires the active native account for Daily Ledger export, verification and restore', async () => {
  const runtime = await import('./runtime')
  const { generateFinancialBackupKey } = await import('../sync/financial-backup')
  const key = generateFinancialBackupKey()
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const archive = await runtime.exportNativeDailyLedgerBackup(actor, key)
  await expect(runtime.verifyNativeDailyLedgerBackup(actor, archive, key)).resolves.toMatchObject({
    scope: { orbisIdentityId: actor, scopeId: actor, scopeKind: 'personal_ledger' },
  })
  await expect(runtime.restoreNativeDailyLedgerBackup(actor, archive, key)).resolves.toEqual({
    inserted: 0, alreadyPresent: 0,
  })
  const other = '11111111-1111-7111-8111-111111111111'
  await expect(runtime.exportNativeDailyLedgerBackup(other, key)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.verifyNativeDailyLedgerBackup(other, archive, key)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.restoreNativeDailyLedgerBackup(other, archive, key)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
})

it('gates Daily Ledger recovery on the secure device lock, credential and current enrollment generation', async () => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  fixture.deviceLockStatus.mockResolvedValueOnce({ secure: false })
  await expect(runtime.authorizeNativeDailyLedgerRecovery(actor, false)).rejects.toThrow('ANDROID_DEVICE_CREDENTIAL_REQUIRED')
  fixture.credential.mockResolvedValueOnce(false)
  await expect(runtime.authorizeNativeDailyLedgerRecovery(actor, true)).rejects.toThrow('ANDROID_DEVICE_CREDENTIAL_REQUIRED')
  const guard = await runtime.authorizeNativeDailyLedgerRecovery(actor, true)
  expect(guard).not.toThrow()
  runtime.lockNativeOfflineIdentity()
  expect(guard).toThrow('ANDROID_LOCAL_UNLOCK_REQUIRED')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  expect(guard).toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
})

it('keeps empty native books unchanged if their pending outbox would be hidden by a restore', async () => {
  const runtime = await import('./runtime')
  const { encryptFinancialBackup, generateFinancialBackupKey, inspectFinancialBackup } = await import('../sync/financial-backup')
  const key = generateFinancialBackupKey()
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const archived = { ...emptyDeviceLocalSnapshot(), companies: [demoCompany] }
  const archive = await encryptFinancialBackup(actor, archived, key)
  const before = new Map(fixture.rows)
  fixture.outbox.set(actor, 'pending')
  await expect(runtime.restoreNativeFinancialBackup(archive, actor, key)).rejects.toThrow('FINANCIAL_RESTORE_PENDING_CHANGES')
  expect(fixture.state).toEqual(emptyDeviceLocalSnapshot())
  expect(fixture.rows).toEqual(before)
  expect(fixture.outbox.get(actor)).toBe('pending')
  fixture.outbox.set(actor, 'synced')
  await runtime.restoreNativeFinancialBackup(archive, actor, key)
  await expect(inspectFinancialBackup(await runtime.exportNativeFinancialBackup(key, actor), actor, key)).resolves.toEqual(archived)
})

it('applies an authenticated selected posting once, atomically, without replacing unselected native books', async () => {
  const { runtime, legacy, web } = await legacyCompanyFixture()
  const { encryptFinancialBackup, generateFinancialBackupKey } = await import('../sync/financial-backup')
  const key = generateFinancialBackupKey()
  // A real previously known supplier and independent payment may be recovered.
  // Exclude the new customer and linked receipt from this explicit selection.
  const priorPayment = legacy.entries.find(row => row.id === 'payment')!
  const toRestore = { ...priorPayment, id: 'historical-payment', amount_minor: '10000', reference: 'HISTORICAL-PAYMENT' }
  const unselected = { ...priorPayment, id: 'unselected-payment', amount_minor: '15000', reference: 'UNSELECTED' }
  const archive = await encryptFinancialBackup(actor, { ...legacy, entries: [...legacy.entries, toRestore, unselected] }, key)
  const before = new Map(fixture.rows)
  await expect(runtime.restoreNativeBackupSelection(archive, 'other-owner', key, [toRestore.id])).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.restoreNativeBackupSelection(new Uint8Array(), actor, key, [])).resolves.toBeUndefined()
  expect(fixture.rows).toEqual(before)
  const preview = await runtime.openNativeFinancialBackupCopy(archive, actor, key)
  expect(preview.find(book => book.id === web.company.id)?.selectable).toEqual([toRestore.id, unselected.id])
  fixture.failManifest.mockImplementationOnce(() => { throw new Error('interrupted restore write') })
  await expect(runtime.restoreNativeBackupSelection(archive, actor, key, [toRestore.id])).rejects.toThrow('interrupted restore write')
  expect(fixture.rows).toEqual(before)
  expect(fixture.state).toEqual(legacy)
  await runtime.restoreNativeBackupSelection(archive, actor, key, [toRestore.id])
  expect(fixture.state.companies).toEqual(legacy.companies)
  expect(fixture.state.entries).toEqual([...legacy.entries, toRestore])
  await expect(runtime.restoreNativeBackupSelection(archive, actor, key, [toRestore.id])).rejects.toThrow('FINANCIAL_RESTORE_SELECTION_CONFLICT')
  expect(fixture.state.entries).toEqual([...legacy.entries, toRestore])
})

it('initializes a hardware-backed cipher once only on a genuinely new local database', async () => {
  const runtime = await import('./runtime')
  fixture.secretStored.mockResolvedValue({ result: false })
  fixture.keyStatus.mockResolvedValue({ nativePlatform: 'android', hardwareBacked: false, secretPresent: false })
  const generated = { passphrase: 'a'.repeat(64), hardwareBacked: true }
  fixture.createPassphrase.mockResolvedValue(generated)
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  expect(fixture.databaseExists).toHaveBeenCalledExactlyOnceWith('orbis-khata-local-primary')
  expect(fixture.createPassphrase).toHaveBeenCalledOnce()
  expect(fixture.setEncryptionSecret).toHaveBeenCalledExactlyOnceWith('a'.repeat(64))
  expect(generated.passphrase).toBe('')
  expect(runtime.nativeLocalActor()).toBe(actor)
  expect(fixture.journal).not.toHaveBeenCalled()
})

it.each([
  ['no encryption support', 'ANDROID_SQLCIPHER_NOT_CONFIGURED'],
  ['non-Android provider', 'ANDROID_PLATFORM_REQUIRED'],
  ['SQLite lost the key of an existing database', 'ANDROID_LOCAL_CIPHER_KEY_MISSING'],
  ['SQLite lost a secret still present in secure hardware', 'ANDROID_LOCAL_CIPHER_KEY_MISSING'],
  ['stored database secret lacks the hardware key', 'ANDROID_LOCAL_HARDWARE_KEY_MISSING'],
  ['returned new key lacks hardware protection', 'ANDROID_KEYSTORE_NOT_HARDWARE_BACKED'],
  ['returned new key has an invalid passphrase', 'ANDROID_KEYSTORE_NOT_HARDWARE_BACKED'],
] as const)('fails closed during cipher setup for %s', async (state, code) => {
  const runtime = await import('./runtime')
  if (state === 'no encryption support') fixture.encryptionConfigured.mockResolvedValue({ result: false })
  if (state === 'non-Android provider') fixture.keyStatus.mockResolvedValue({ nativePlatform: 'web', hardwareBacked: true, secretPresent: true })
  if (state === 'SQLite lost the key of an existing database') {
    fixture.secretStored.mockResolvedValue({ result: false })
    fixture.keyStatus.mockResolvedValue({ nativePlatform: 'android', hardwareBacked: false, secretPresent: false })
    fixture.databaseExists.mockResolvedValue({ result: true })
  }
  if (state === 'SQLite lost a secret still present in secure hardware') fixture.secretStored.mockResolvedValue({ result: false })
  if (state === 'stored database secret lacks the hardware key') fixture.keyStatus.mockResolvedValue({ nativePlatform: 'android', hardwareBacked: false, secretPresent: true })
  if (state === 'returned new key lacks hardware protection' || state === 'returned new key has an invalid passphrase') {
    fixture.secretStored.mockResolvedValue({ result: false })
    fixture.keyStatus.mockResolvedValue({ nativePlatform: 'android', hardwareBacked: false, secretPresent: false })
    fixture.createPassphrase.mockResolvedValue({ hardwareBacked: state === 'returned new key has an invalid passphrase', passphrase: 'bad' })
  }
  await expect(runtime.enrollVerifiedCentralIdentity(actor, displayId)).rejects.toThrow(code)
  expect(runtime.nativeLocalActor()).toBeNull()
  expect(localStorage.getItem(hint)).toBeNull()
  expect(fixture.rows.size).toBe(0)
  expect(fixture.setEncryptionSecret).not.toHaveBeenCalled()
})

it.each([
  ['invalid hint', 'ANDROID_LOCAL_IDENTITY_HINT_INVALID'],
  ['unknown enrolled account', 'ANDROID_LOCAL_IDENTITY_NOT_ENROLLED'],
  ['invalid device bridge status', 'ANDROID_DEVICE_LOCK_STATUS_INVALID'],
  ['declined device credential', 'ANDROID_DEVICE_CREDENTIAL_REQUIRED'],
] as const)('does not unlock offline books with %s', async (state, code) => {
  const runtime = await import('./runtime')
  localStorage.setItem(hint, state === 'invalid hint' ? 'bad-hint' : actor)
  if (state === 'invalid device bridge status') fixture.deviceLockStatus.mockResolvedValue({ secure: 'yes' })
  if (state === 'declined device credential') fixture.credential.mockResolvedValue(false)
  await expect(runtime.restoreNativeOfflineIdentity()).rejects.toThrow(code)
  expect(runtime.nativeLocalActor()).toBeNull()
  expect(fixture.rows.size).toBe(0)
  expect(fixture.journal).not.toHaveBeenCalled()
})

it.each([
  ['getWorkspace', null, 'ANDROID_LOCAL_OPERATION_INVALID'],
  ['lottery', null, 'LOTTERY_INPUT_INVALID'],
  ['masters', null, 'ANDROID_LOCAL_COMPANY_REQUIRED'],
  ['masters', { company: 'contains slash/' }, 'ANDROID_LOCAL_COMPANY_REQUIRED'],
  ['post', [], 'ANDROID_LOCAL_OPERATION_INPUT_INVALID'],
  ['post', null, 'ANDROID_LOCAL_OPERATION_INPUT_INVALID'],
  ['create', { table: 'khata_companies', row: [] }, 'ANDROID_LOCAL_OPERATION_COMPANY_INVALID'],
  ['create', { table: 'khata_parties', row: {} }, 'ANDROID_LOCAL_OPERATION_COMPANY_INVALID'],
  ['create', { table: 'khata_parties', row: { company_id: 'invalid/company' } }, 'ANDROID_LOCAL_OPERATION_COMPANY_INVALID'],
] as const)('keeps encrypted books unchanged after refusing malformed %s command %j', async (operation, input, code) => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const before = new Map(fixture.rows)
  await expect(runtime.nativeLocalRequest(operation, input)).rejects.toThrow(code)
  expect(fixture.rows).toEqual(before)
  expect(fixture.request).not.toHaveBeenCalled()
  expect(fixture.journal).not.toHaveBeenCalled()
})

it('uses non-writing reads even if journal persistence is unavailable', async () => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const before = new Map(fixture.rows)
  fixture.journal.mockRejectedValue(new Error('storage unavailable'))
  fixture.request.mockImplementation((operation, input) => ({ operation, input }))
  for (const [operation, input] of [['expense-profiles', { action: 'list' }], ['workspace', { action: 'number-preview' }]] as const) {
    await expect(runtime.nativeLocalRequest(operation, input)).resolves.toEqual({ operation, input })
  }
  expect(fixture.rows).toEqual(before)
  expect(fixture.journal).not.toHaveBeenCalled()
})

it('rejects malformed native master changes without touching durable accounting', async () => {
  const runtime = await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const before = new Map(fixture.rows)
  for (const [company,id] of [['bad/company','valid'],['valid','bad/item']] as const) {
    await expect(runtime.nativeLocalBooksServices.deleteParty(company,id)).rejects.toThrow('ANDROID_LOCAL_SCOPE_INVALID')
    await expect(runtime.nativeLocalBooksServices.deleteItem(company,id)).rejects.toThrow('ANDROID_LOCAL_SCOPE_INVALID')
  }
  await expect(runtime.nativeLocalBooksServices.previous('valid','party','2026-12-09','unknown')).rejects.toThrow('ANDROID_LOCAL_PREVIOUS_INVALID')
  await expect(runtime.nativeLocalBooksServices.previous('valid','bad/party','2026-12-09','sale')).rejects.toThrow('ANDROID_LOCAL_PREVIOUS_INVALID')
  await expect(runtime.nativeLocalBooksServices.previous('bad/shop','party','2026-12-09','sale')).rejects.toThrow('ANDROID_LOCAL_PREVIOUS_INVALID')
  expect(fixture.rows).toEqual(before)
  expect(fixture.journal).not.toHaveBeenCalled()
})

it('publishes the first accepted Android seller statement from local records without leaking link metadata', async () => {
  const runtime = await import('./runtime')
  const { runLottery } = await import('../lottery/service')
  const { exchange } = await import('../customer-view/relay/sync')
  const { relayCommand } = await import('../customer-view/relay/model')
  await runtime.enrollVerifiedCentralIdentity(actor, displayId)
  const organization = await runLottery({}, { method: 'createOrganization', operationId: crypto.randomUUID(), payload: { name: 'Local delivery books' } }, actor)
  const company = organization.result.id
  const seller = await runLottery(organization.state, { method: 'createParty', operationId: crypto.randomUUID(), payload: {
    organizationId: company, name: 'Local seller', partyType: 'SELLER', ticketRatePaise: '1000',
  } }, actor)
  const stockist = await runLottery(seller.state, { method: 'createParty', operationId: crypto.randomUUID(), payload: {
    organizationId: company, name: 'Local supplier', partyType: 'STOCKIST', ticketRatePaise: '900',
  } }, actor)
  const stock = await runLottery(stockist.state, { method: 'saveDailyStockistEntry', operationId: crypto.randomUUID(), payload: {
    organizationId: company, partyId: stockist.result.id, occurredAt: '2026-11-21', purchaseQuantity: '20',
    morningReturnQuantity: '0', dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0',
  } }, actor)
  const draft = await runLottery(stock.state, { method: 'createDailySellerDraft', operationId: crypto.randomUUID(), payload: {
    organizationId: company, partyId: seller.result.id, occurredAt: '2026-11-21', dispatchQuantity: '10',
    morningReturnQuantity: '0', dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0',
  } }, actor)
  const posted = await runLottery(draft.state, { method: 'postDailySellerDraft', operationId: crypto.randomUUID(), payload: {
    organizationId: company, saleId: draft.result.sale.id,
  } }, actor)
  await runtime.syncNativeLottery(actor, { actor, version: 1, state: posted.state })
  const scope = { module: 'lottery' as const, company, party: seller.result.id, companyName: 'Local delivery books', partyName: 'Local seller' }
  const link = { ...scope, id: '33333333-3333-4333-8333-333333333333', recipient: 'ORB-U-23456789',
    status: 'accepted', outgoing: true, revision: 0, acknowledged: 0, resync: true }
  const request = vi.fn(async (command: unknown) => {
    if (!relayCommand(command)) throw new Error('INVALID_RELAY_COMMAND')
    if (command.action === 'list') return [link]
    expect(command).toMatchObject({ action: 'publish', id: link.id, base: 0 })
    if (command.action !== 'publish') throw new Error('UNEXPECTED_RELAY_COMMAND')
    expect(command.patch.scope).toEqual(scope)
    expect(command.patch.upsert).toEqual([expect.objectContaining({ id: 'sale-' + draft.result.sale.id,
      date: '2026-11-21', kind: 'POSTED', amount: '10000', value: '10000' })])
    return { revision: 1 }
  })
  const read: RelayPorts['read'] = async () => await runtime.readNativeStatementRelay(actor) as Awaited<ReturnType<RelayPorts['read']>> ?? { version: 1, links: {} }
  const ports: RelayPorts = {
    read, save: cache => runtime.saveNativeStatementRelay(actor, cache),
    request: request as unknown as RelayPorts['request'],
    source: requested => runtime.readNativeStatementSource(actor, requested),
    active: () => true,
  }
  const snapshot = structuredClone(fixture.state.workspaceEvents['android-lottery:state'])
  await exchange(ports)
  expect(request.mock.calls.map(([command]) => (command as { action: string }).action)).toEqual(['list', 'publish'])
  expect((await read()).links[link.id].publishedRevision).toBe(1)
  expect(fixture.state.workspaceEvents['android-lottery:state']).toEqual(snapshot)
})

it('native OQE gate refuses ordinary builds, missing QA package, missing existing keys and cancellation',async()=>{
  const runtime=await import('./runtime')
  const signal=new AbortController()
  try {
    vi.stubEnv('VITE_KHATA_QA_CENTRE','false')
    expect(await runtime.runQualityNativeLedger(1,signal.signal)).toMatchObject({status:'BLOCKED',reason:'QA_BUILD_REQUIRED'})
    expect(fixture.qualityBuildInfo).not.toHaveBeenCalled()
    vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
    fixture.qualityBuildInfo.mockResolvedValue(null)
    expect(await runtime.runQualityNativeLedger(1,signal.signal)).toMatchObject({status:'BLOCKED',reason:'QA_PACKAGE_REQUIRED'})
    fixture.qualityBuildInfo.mockResolvedValue({packageId:'com.orbisaideveloper.khata.tablettest',apiLevel:35})
    fixture.hardwareStatus.mockResolvedValue({keyPresent:false,hardwareBacked:false})
    expect(await runtime.runQualityNativeLedger(1,signal.signal)).toMatchObject({status:'BLOCKED',reason:'EXISTING_HARDWARE_KEYS_REQUIRED'})
    expect(fixture.createPassphrase).not.toHaveBeenCalled()
    expect(fixture.setEncryptionSecret).not.toHaveBeenCalled()
    signal.abort()
    await expect(runtime.runQualityNativeLedger(1,signal.signal)).rejects.toThrow()
  } finally {vi.unstubAllEnvs()}
})

it('releases only its own primary handle on schema failure; next enrollment can reopen safely',async()=>{
  const runtime=await import('./runtime')
  fixture.ownsConnection.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false)
  fixture.ensureSchema.mockRejectedValueOnce(Error('test schema failure'))
  await expect(runtime.enrollVerifiedCentralIdentity(actor,displayId)).rejects.toThrow()
  expect(fixture.closeConnection).toHaveBeenCalledExactlyOnceWith('orbis-khata-local-primary')
  await expect(runtime.enrollVerifiedCentralIdentity(actor,displayId)).resolves.toBeUndefined()
  expect(fixture.ensureSchema).toHaveBeenCalledTimes(2)
})

it('retains encrypted seller receipt input after restart and automatically hides an acknowledged operation',async()=>{
 const organization='seller-org',partyId='seller-party',day='2026-12-24'
 const operationId='11e11111-1111-4111-8111-111111111111'
 const entry={partyId,operationId,draft:{amounts:{cashPaise:'12.34',bankPaise:'',pwtPaise:'',upiPaise:'',chequePaise:''},bankChannel:''}}
 const runtime=await import('./runtime')
 await runtime.enrollVerifiedCentralIdentity(actor,displayId)
 await runtime.writeNativeSellerReceiptWorking(actor,organization,day,entry)
 expect(await runtime.readNativeSellerReceiptWorking(actor,organization,day)).toEqual([entry])
 expect(await runtime.readNativeSellerReceiptWorking(actor,'other-org',day)).toEqual([])
 await expect(runtime.readNativeSellerReceiptWorking('other',organization,day)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
 expect(fixture.journal).not.toHaveBeenCalled()
 vi.resetModules();fixture.state=emptyDeviceLocalSnapshot()
 const restarted=await import('./runtime')
 await restarted.restoreNativeOfflineIdentity()
 expect(await restarted.readNativeSellerReceiptWorking(actor,organization,day)).toEqual([entry])
 // A matching authoritative operation receipt represents an already confirmed local ledger write.
 fixture.state.workspaceEvents['android-lottery:receipt:'+operationId]={payload:JSON.stringify({method:'recordPayment',payload:{organizationId:organization,partyId,occurredAt:day,totalAmountPaise:'1234',methodSplit:{cashPaise:'1234'}}}),result:{payment:{id:'confirmed-payment'}}}
 expect(await restarted.readNativeSellerReceiptWorking(actor,organization,day)).toEqual([])
 await expect(restarted.writeNativeSellerReceiptWorking(actor,organization,day,entry)).rejects.toThrow('SELLER_RECEIPT_ALREADY_SAVED_REVIEW')
 const next={...entry,operationId:'22e22222-2222-4222-8222-222222222222'}
 await expect(restarted.writeNativeSellerReceiptWorking(actor,organization,day,next,operationId)).rejects.toThrow('SELLER_RECEIPT_WORKING_CHANGED')
 await restarted.writeNativeSellerReceiptWorking(actor,organization,day,next)
 expect(await restarted.readNativeSellerReceiptWorking(actor,organization,day)).toEqual([next])
 expect(fixture.journal).not.toHaveBeenCalled()
})

it('retains the preceding receipt input if a changed working draft cannot be durably written',async()=>{
 const runtime=await import('./runtime')
 await runtime.enrollVerifiedCentralIdentity(actor,displayId)
 const org='test-org',day='2026-12-24'
 const entry={partyId:'seller',operationId:'11e11111-1111-4111-8111-111111111111',draft:{amounts:{cashPaise:'2',pwtPaise:'',bankPaise:'',upiPaise:'',chequePaise:''},bankChannel:''}}
 await runtime.writeNativeSellerReceiptWorking(actor,org,day,entry)
 const changed={...entry,operationId:'22e22222-2222-4222-8222-222222222222',draft:{...entry.draft,amounts:{...entry.draft.amounts,cashPaise:'5'}}}
 fixture.failManifest.mockImplementationOnce(()=>{throw Error('synthetic write failure')})
 await expect(runtime.writeNativeSellerReceiptWorking(actor,org,day,changed,entry.operationId)).rejects.toThrow('synthetic write failure')
 expect(await runtime.readNativeSellerReceiptWorking(actor,org,day)).toEqual([entry])
 await expect(runtime.writeNativeSellerReceiptWorking(actor,org,day,changed,'33e33333-3333-4333-8333-333333333333')).rejects.toThrow('SELLER_RECEIPT_WORKING_CHANGED')
 await runtime.writeNativeSellerReceiptWorking(actor,org,day,changed,entry.operationId)
 expect(await runtime.readNativeSellerReceiptWorking(actor,org,day)).toEqual([changed])
 expect(fixture.journal).not.toHaveBeenCalled()
})

it('preserves unchanged encrypted chunks while writing only changed tail and restarts on the existing manifest',async()=>{
  const runtime=await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor,displayId)
  fixture.request.mockImplementationOnce(async()=>{
    fixture.state.workspaceEvents['synthetic-history']={payload:'',result:{history:'x'.repeat(240_000)}}
    return {ok:true}
  })
  await runtime.nativeLocalRequest('create',{company:'demo-company'})
  const old=new Map(fixture.rows)
  fixture.chunkWrites.mockClear()
  fixture.request.mockImplementationOnce(async()=>{
    fixture.state.workspaceEvents['synthetic-history']={payload:'',result:{history:'x'.repeat(240_000)+'y'}}
    return {ok:true}
  })
  await runtime.nativeLocalRequest('create',{company:'demo-company'})
  expect(fixture.chunkWrites.mock.calls.length).toBeLessThan([...old.keys()].filter(k=>k.includes(':state-part-')).length)
  expect(fixture.rows.get(actor+':state-part-0')).toBe(old.get(actor+':state-part-0'))
  vi.resetModules()
  const restarted=await import('./runtime')
  await restarted.restoreNativeOfflineIdentity()
  expect(fixture.state.workspaceEvents['synthetic-history'].result).toEqual({history:'x'.repeat(240_000)+'y'})
})
it('rejects a missing previously committed chunk before acknowledging another save',async()=>{
  const runtime=await import('./runtime')
  await runtime.enrollVerifiedCentralIdentity(actor,displayId)
  fixture.rows.delete(actor+':state-part-0')
  fixture.request.mockImplementationOnce(async()=>{fixture.state.companies.push(demoCompany);return {ok:true}})
  await expect(runtime.nativeLocalRequest('create',{company:'demo-company'})).rejects.toThrow('ANDROID_LOCAL_SAVE_UNCERTAIN_REVIEW_LEDGER')
  expect(runtime.nativeLocalActor()).toBeNull()
})

it('QA baseline reads only the approved outgoing test scope and never writes primary chunks or outbox',async()=>{
 const runtime=await import('./runtime'),{runLottery}=await import('../lottery/service')
 const signal=new AbortController()
 try{
  vi.stubEnv('VITE_KHATA_QA_CENTRE','false')
  expect(await runtime.readNativeQaLotteryBaseline(actor,null,signal.signal)).toMatchObject({status:'BLOCKED',reason:'QA_BUILD_REQUIRED'})
  vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
  fixture.qualityBuildInfo.mockResolvedValue(null)
  expect(await runtime.readNativeQaLotteryBaseline(actor,null,signal.signal)).toMatchObject({status:'BLOCKED',reason:'QA_PACKAGE_REQUIRED'})
  fixture.qualityBuildInfo.mockResolvedValue({packageId:'com.orbisaideveloper.khata.tablettest',apiLevel:35})
  await runtime.enrollVerifiedCentralIdentity(actor,displayId)
  const org=await runLottery({}, {method:'createOrganization',operationId:crypto.randomUUID(),payload:{name:'Test Lottery Account'}},actor)
  const seller=await runLottery(org.state,{method:'createParty',operationId:crypto.randomUUID(),payload:{organizationId:org.result.id,name:'Test Seller',partyType:'SELLER',ticketRatePaise:'100'}},actor)
  await runtime.syncNativeLottery(actor,{actor,version:1,state:seller.state})
  const link={module:'lottery',company:org.result.id,party:seller.result.id,companyName:'Test Lottery Account',partyName:'Test Seller',id:'33333333-3333-4333-8333-333333333333',recipient:'ORB-U-23456789',status:'accepted',outgoing:true,revision:1,acknowledged:0,resync:false}
  const before=structuredClone([...fixture.rows]),outbox=structuredClone([...fixture.outbox]),journal=fixture.journal.mock.calls.length
  expect(await runtime.readNativeQaLotteryBaseline(actor,{...link,outgoing:false},signal.signal)).toMatchObject({status:'BLOCKED',reason:'APPROVED_BASELINE_SCOPE_REQUIRED'})
  await expect(runtime.readNativeQaLotteryBaseline('foreign',link,signal.signal)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  const outcome=await runtime.readNativeQaLotteryBaseline(actor,link,signal.signal)
  expect(outcome).toMatchObject({scope:'APPROVED_TEST_ACCOUNT_READ_ONLY',status:'FAIL'}) // deliberately different known amounts
  expect([...fixture.rows]).toEqual(before);expect([...fixture.outbox]).toEqual(outbox);expect(fixture.journal.mock.calls.length).toBe(journal)
 }finally{vi.unstubAllEnvs()}
})
