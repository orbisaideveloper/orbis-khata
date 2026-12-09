import { expect, it } from 'vitest'
import { emptyDeviceLocalSnapshot } from '../demo/store'
import { emptyPartyDetails } from '../demo/master-model'
import { restoreSelectedBackupPostings, selectableBackupPostings } from './selected-backup-restore'

const company = { id: 'company', name: 'Company' }
const party = { ...emptyPartyDetails, id: 'party', company: company.id, kind: 'customer' as const, name: 'Customer', receivable: '0', payable: '0' }
const item = { id: 'item', company: company.id, code: '', name: 'Item', unit: 'pc', default_rate: null }
const warehouse = { id: 'warehouse', company: company.id, code: '', name: 'Store' }
const sale = {
  id: 'sale', company: company.id, party_id: party.id, party_name: party.name, kind: 'sale' as const,
  debit_account: 'receivable' as const, credit_account: 'sales' as const, effective_date: '2026-10-25',
  amount_minor: '100', reference: 'SALE-1', note: '', reversed: false,
}
const bill = {
  id: sale.id, company: company.id, kind: 'sale' as const, party: party.id, date: sale.effective_date,
  code: '', name: '', unit: '', reference: sale.reference, note: '', total: '100', reversed: false, party_name: party.name,
  lines: [{ item: item.id, warehouse: warehouse.id, to: null, quantity: '1000000', rate: '100' }],
}

it('adds the selected old bill and stock document together and prevents duplicates', () => {
  const current = { ...emptyDeviceLocalSnapshot(), companies: [company], parties: [party], warehouses: [warehouse], items: [item] }
  const archive = { ...current, entries: [sale], documents: [bill] }
  const result = restoreSelectedBackupPostings(current, archive, [sale.id])
  expect(result.entries).toEqual([sale])
  expect(result.documents).toEqual([bill])
  expect(selectableBackupPostings(result, archive).size).toBe(0)
  expect(current.entries).toEqual([])
})

it('offers a standalone posting but rejects a reversed or linked posting and a deleted master', () => {
  const current = { ...emptyDeviceLocalSnapshot(), companies: [company], parties: [party] }
  const archived = { ...current, entries: [sale] }
  expect(selectableBackupPostings(current, archived).has(sale.id)).toBe(true)
  const reversed = { ...archived, entries: [sale, { ...sale, id: 'reversal', reverses_id: sale.id }] }
  const linked = { ...archived, paymentLinks: { [sale.id]: { bill: null, account: 'cash' } } }
  for (const copy of [reversed, linked]) {
    expect(() => restoreSelectedBackupPostings(current, copy, [sale.id])).toThrow('FINANCIAL_RESTORE_SELECTION_CONFLICT')
  }
  const deleted = { ...current, deletedMasters: [{ company: company.id, kind: 'party' as const, id: party.id }] }
  expect(selectableBackupPostings(deleted, archived).size).toBe(0)
})

const local = () => ({...emptyDeviceLocalSnapshot(),companies:[company],parties:[party],warehouses:[warehouse],items:[item]})

it.each([
  ['no stable ID',{id:''}], ['unknown company',{company:'unknown'}], ['unknown party',{party_id:'unknown'}],
  ['explicit reversal',{reversed:true}], ['reversal reference',{reverses_id:'older'}], ['bill-linked payment',{bill_id:'older'}],
  ['settled amount metadata',{settled_minor:'25'}], ['decimal minor amount',{amount_minor:'1.5'}],
  ['zero minor amount',{amount_minor:'0'}], ['wrong date format',{effective_date:'10/25/2026'}],
  ['non-string reference',{reference:null}], ['wrong debit account',{debit_account:'bank'}],
  ['wrong credit account',{credit_account:'payable'}],
])('does not restore a standalone posting with %s', (_label, patch) => {
  const current=local()
  const archive = {...current,entries:[{...sale,...patch}]} as typeof current
  expect(selectableBackupPostings(current,archive).size).toBe(0)
  expect(()=>restoreSelectedBackupPostings(current,archive,[sale.id])).toThrow('FINANCIAL_RESTORE_SELECTION_CONFLICT')
  expect(current.entries).toEqual([])
})

it.each([
  ['purchase','purchases','payable'], ['receipt','cash','receivable'], ['receipt','bank','receivable'],
  ['payment','payable','cash'], ['payment','payable','bank'],
] as const)('restores a standalone %s under its original %s/%s accounts and exact amount', (kind,debit_account,credit_account) => {
  const current=local()
  const entry={...sale,kind,debit_account,credit_account}
  const archive={...current,entries:[entry]}
  expect(restoreSelectedBackupPostings(current,archive,[entry.id,entry.id]).entries).toEqual([entry])
  expect(current.entries).toEqual([])
})

it('fails atomically on duplicate selected references even when both individual rows are offered', () => {
  const current=local()
  const archived={...current,entries:[sale,{...sale,id:'second',reference:' sale-1 '}]}
  expect([...selectableBackupPostings(current,archived).keys()]).toEqual(['sale','second'])
  expect(()=>restoreSelectedBackupPostings(current,archived,['sale','second'])).toThrow('FINANCIAL_RESTORE_SELECTION_CONFLICT')
  expect(current.entries).toEqual([])
  expect(current.documents).toEqual([])
})

it.each([
  ['unknown item',{item:'unknown'}], ['unknown warehouse',{warehouse:'unknown'}],
  ['different destination',{to:'elsewhere'}], ['invalid count',{quantity:'0'}],
  ['invalid minor rate',{rate:'-1'}], ['inconsistent derived total',{rate:'99'}],
])('does not offer a stock-dependent bill with %s', (_label, change) => {
  const current=local()
  const archive={...current, entries:[sale], documents:[{...bill,lines:[{...bill.lines[0],...change}]}]}
  expect(selectableBackupPostings(current,archive).size).toBe(0)
  expect(()=>restoreSelectedBackupPostings(current,archive,[sale.id])).toThrow('FINANCIAL_RESTORE_SELECTION_CONFLICT')
  expect(current.documents).toEqual([])
})

it('does not allow selective restore to roll back a company’s known number range', () => {
  const current=local()
  const key=company.id+':sale:2026'
  const archive={...current,entries:[sale],documents:[bill],fiscalCounters:{[key]:'5'}}
  expect(selectableBackupPostings(current,archive).size).toBe(0)
  expect(restoreSelectedBackupPostings({...current,fiscalCounters:{[key]:'6'}},archive,[sale.id]))
    .toMatchObject({fiscalCounters:{[key]:'6'},entries:[sale],documents:[bill]})
})
