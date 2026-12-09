import { expect, it } from 'vitest'
import { checkImportedLedger, emptyDeviceLocalSnapshot, readDeviceLocalSnapshot } from '../demo/store'
import { defaultSettings } from '../accounting/workspace-contract'
import { emptyPartyDetails } from '../demo/master-model'
import { companyProjection, companyProjectionText, isUnchangedCompanySubset, mergeBackupCompanies, mergeCompanyExport, parseCompanyExport, withoutCompanyProjection } from './company-transfer'

const company = 'company'
const actor = 'actor'
const party = { ...emptyPartyDetails, id: 'party', company, name: 'Customer', kind: 'customer', receivable: '0', payable: '0' }
const sale = { id: 'sale', company, party_id: party.id, party_name: party.name, kind: 'sale', effective_date: '2026-11-16', amount_minor: '10000', debit_account: 'receivable', credit_account: 'sales', reference: 'S1', note: '', reversed: false } as const
const payment = { ...sale, id: 'receipt', kind: 'receipt', amount_minor: '3500', debit_account: 'cash', credit_account: 'receivable' } as const
const archive = {
  ...emptyDeviceLocalSnapshot(),
  actor, company: { id: company, name: 'Web company' }, settings: null, unsupported: false,
  expenseProfiles: null, productionRoutes: {},
  parties: [party], entries: [sale, payment],
  paymentLinks: { receipt: { bill: sale.id, account: 'cash' } },
  balances: { receivable: '6500', cash: '3500', sales: '-10000' },
}

it('imports a company beside existing data and verifies bill and receipt balances', () => {
  const original = { ...emptyDeviceLocalSnapshot(), companies: [{ id: 'phone', name: 'Phone company' }] }
  const before = readDeviceLocalSnapshot()
  const parsed = parseCompanyExport(archive, company, actor)
  const next = mergeCompanyExport(original, parsed)
  checkImportedLedger(next, company, parsed.balances)
  expect(readDeviceLocalSnapshot()).toEqual(before)
  expect(next.companies).toEqual([...original.companies, archive.company])
  expect(next.paymentLinks.receipt.bill).toBe(sale.id)
  expect(original.entries).toEqual([])
  expect(() => mergeCompanyExport(next, parsed)).toThrow('IMPORT_CONFLICT')
  expect(() => checkImportedLedger(next, company, { ...parsed.balances, cash: '0' })).toThrow('LEDGER_MISMATCH')
  expect(readDeviceLocalSnapshot()).toEqual(before)
})

it('rejects a different actor, a foreign record, unsupported payments, and missing linked bills', () => {
  expect(() => parseCompanyExport(archive, company, 'other')).toThrow('EXPORT_INVALID')
  expect(() => parseCompanyExport({ ...archive, parties: [{ ...party, company: 'other' }] }, company, actor)).toThrow('EXPORT_INVALID')
  expect(() => parseCompanyExport({ ...archive, unsupported: true }, company, actor)).toThrow('EXPORT_UNSUPPORTED')
  expect(() => parseCompanyExport({ ...archive, entries: [payment] }, company, actor)).toThrow('EXPORT_INVALID')
})

it('recognizes an unchanged legacy copy and isolates the synchronized company', () => {
  const original = { ...emptyDeviceLocalSnapshot(), companies: [{ id: 'phone', name: 'Phone company' }] }
  const first = mergeCompanyExport(original, parseCompanyExport({
    ...archive, entries: [sale], paymentLinks: {},
  }, company, actor))
  const next = mergeCompanyExport(withoutCompanyProjection(first, company), parseCompanyExport(archive, company, actor))
  expect(isUnchangedCompanySubset(companyProjection(first, company), companyProjection(next, company))).toBe(true)
  expect(next.companies).toEqual([...original.companies, archive.company])
  expect(next.entries.map(entry => entry.id)).toEqual(['sale', 'receipt'])
  first.entries[0] = { ...first.entries[0], note: 'Local edit' }
  expect(isUnchangedCompanySubset(companyProjection(first, company), companyProjection(next, company))).toBe(false)
  expect(companyProjectionText(companyProjection(next, company))).toEqual(
    companyProjectionText(companyProjection({ ...next, entries: [...next.entries].reverse() }, company)))
})

it('preserves the key order used by existing sync digests across locales', () => {
  const projection = { rows: { 'é': true, 'a': true, 'Z': true, '_': true } }
  expect(companyProjectionText(projection)).toBe('{"rows":{"Z":true,"_":true,"a":true,"é":true}}')
})

it('rejects legacy counter rollback and changes to financial settings', () => {
  const settings = defaultSettings()
  const key = company + ':sale:2026'
  const snapshot = mergeCompanyExport(emptyDeviceLocalSnapshot(), parseCompanyExport({
    ...archive, settings, fiscalCounters: { [key]: '2' },
  }, company, actor))
  const prior = companyProjection(snapshot, company)
  const rolledBack = companyProjection({ ...snapshot, fiscalCounters: { [key]: '1' } }, company)
  const differentSettings = companyProjection({ ...snapshot, workspaceSettings: {
    [company]: { ...settings, production: true },
  } }, company)
  const unsupportedNext = companyProjection({ ...snapshot, workspaceSettings: {
    [company]: { ...settings, next: { ...settings.next, sale: '9' } },
  } }, company)
  expect(isUnchangedCompanySubset(prior, rolledBack)).toBe(false)
  expect(isUnchangedCompanySubset(prior, differentSettings)).toBe(false)
  expect(isUnchangedCompanySubset(prior, unsupportedNext)).toBe(false)
})

it.each([
  ['unsupported archive version',{version:2}], ['missing company object',{company:null}],
  ['archive for another company',{company:{...archive.company,id:'other'}}],
  ['non-string company name',{company:{...archive.company,name:7}}],
  ['non-boolean compatibility flag',{unsupported:null}],
  ['non-array stock documents',{documents:{}}], ['row without identity',{items:[{company}]}],
  ['missing bill lines map',{expenseBillLines:null}], ['invalid settings',{settings:{version:2}}],
  ['invalid reversal pair',{reversals:[['one']]}], ['non-string reversal reference',{reversals:[['one',2]]}],
  ['orphan reversal',{reversals:[['outside','unrelated']]}],
  ['numeric balance',{balances:{cash:3500}}], ['decimal minor balance',{balances:{cash:'35.25'}}],
  ['entry party missing',{entries:[{...sale,party_id:'outside'}]}],
  ['negative entry amount',{entries:[{...sale,amount_minor:'-8'}]}],
  ['missing reversal target',{entries:[{...sale,reverses_id:'outside'}]}],
  ['orphan payment link',{paymentLinks:{outside:{bill:sale.id,account:'cash'}}}],
  ['malformed payment link',{paymentLinks:{receipt:null}}],
  ['non-string payment account',{paymentLinks:{receipt:{bill:sale.id,account:0}}}],
  ['orphan production route',{productionRoutes:{missing:{input:'outside'}}}],
  ['cross-company numbering key',{fiscalCounters:{'other:sale:2026':'2'}}],
  ['numeric numbering cursor',{fiscalCounters:{[company+':sale:2026']:2}}],
  ['rolled-back numbering cursor',{fiscalCounters:{[company+':sale:2026']:'0'}}],
] as const)('rejects %s without mutating the committed local snapshot', (_label, patch) => {
  const before=readDeviceLocalSnapshot()
  expect(()=>parseCompanyExport({...archive,...patch},company,actor)).toThrow('EXPORT_INVALID')
  expect(readDeviceLocalSnapshot()).toEqual(before)
})

it('reconciles an unchanged backup exactly once and rejects retired companies and divergent records', () => {
  const existing=mergeCompanyExport(emptyDeviceLocalSnapshot(),parseCompanyExport(archive,company,actor))
  const duplicate=mergeBackupCompanies(existing,structuredClone(existing),actor)
  expect(duplicate).toEqual(existing)
  expect(()=>mergeBackupCompanies(existing,{...existing, entries:[{...sale,note:'Altered'},payment]},actor))
    .toThrow('FINANCIAL_RESTORE_COMPANY_CONFLICT')
  expect(()=>mergeBackupCompanies(emptyDeviceLocalSnapshot(),{...existing,entries:[sale,sale,payment]},actor))
    .toThrow('FINANCIAL_RESTORE_COMPANY_CONFLICT')
  expect(()=>mergeBackupCompanies(emptyDeviceLocalSnapshot(),{...existing,entries:[...existing.entries,{...sale,id:'unknown',company:'other'}]},actor))
    .toThrow('FINANCIAL_RESTORE_COMPANY_CONFLICT')
  expect(()=>mergeBackupCompanies(emptyDeviceLocalSnapshot(),{...existing,paymentLinks:{...existing.paymentLinks,foreign:{bill:null,account:'bank'}}},actor))
    .toThrow('FINANCIAL_RESTORE_COMPANY_CONFLICT')
  expect(()=>mergeBackupCompanies(emptyDeviceLocalSnapshot(),{...existing,deletedMasters:[{company,id:party.id,kind:'party'}]},actor))
    .toThrow('FINANCIAL_RESTORE_COMPANY_CONFLICT')
  checkImportedLedger(existing,company,archive.balances)
})

it('accepts a legacy numbering advance only with matching current company, voucher type and fiscal counter', () => {
  const settings=defaultSettings()
  const original=companyProjection(mergeCompanyExport(emptyDeviceLocalSnapshot(),parseCompanyExport({...archive,settings},company,actor)),company)
  const newer={...settings,next:{...settings.next,sale:'5'}}
  const key=company+':sale:2026'
  const remote={...original,workspaceSettings:{[company]:newer},fiscalCounters:{[key]:'5'}}
  expect(isUnchangedCompanySubset(original,remote)).toBe(true)
  for (const fiscalCounters of [{[key]:'4'},{['other:sale:2026']:'5'},{[company+':purchase:2026']:'5'}])
    expect(isUnchangedCompanySubset(original,{...remote,fiscalCounters})).toBe(false)
})
