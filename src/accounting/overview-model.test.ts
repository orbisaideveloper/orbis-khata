import { expect, it, vi } from 'vitest'
import { dueRows, moneyRows, overviewAmount } from './overview-model'
import type { Report } from './model'
import type { ExpenseReport } from './expense-model'
import { demoRequest, resetDemo } from '../demo/store'
const report: Report = { balances: { cash: { opening: '0', closing: '400', movement: '400' }, expenses: { opening: '0', movement: '250', closing: '250' } }, ledger_balances: {}, parties: [
  { id: 'a', name: 'Customer A', kind: 'customer', receivable: '1000', payable: '0' },
  { id: 'b', name: 'Customer B', kind: 'customer', receivable: '2000', payable: '0' },
  { id: 'advance', name: 'Advance', kind: 'customer', receivable: '-500', payable: '0' },
  { id: 's', name: 'Supplier', kind: 'supplier', receivable: '0', payable: '3000' },
  { id: 'e', name: 'Rent owner', kind: 'expense', receivable: '0', payable: '0' },
], entries: [], count: 0, as_of: '2026-10-26' }
const bill = { id: 'e1', effective_date: '2026-10-01', category: 'Rent', payee: 'Rent owner', amount: '2000', due: '1000' }
const expenses: ExpenseReport = { balances: {}, categories: [], entries: [], count: 0, bills: [bill, { ...bill, id: 'e2', due: '500' }, { ...bill, id: 'paid', due: '0' }] }
it('keeps every due party and reconciles gross card totals without offsetting another party’s advance', () => {
  expect(dueRows(report, expenses, 'receivable').map(r => r.id)).toEqual(['a', 'b'])
  expect(overviewAmount(report, expenses, 'receivable')).toBe(3000n)
  const payable = dueRows(report, expenses, 'payable')
  expect(payable).toHaveLength(2); expect(payable.find(r => r.name === 'Rent owner')).toMatchObject({ amount: '1500', partyId: 'e' })
  expect(overviewAmount(report, expenses, 'payable')).toBe(4500n)
  expect(overviewAmount(report, expenses, 'cash')).toBe(400n); expect(overviewAmount(report, expenses, 'expenses')).toBe(250n)
})
it('does not truncate a long party list or assign an ambiguous expense name to a party ID', () => {
  const many = { ...report, parties: Array.from({ length: 75 }, (_, n) => ({ ...report.parties[0], id: String(n) })) }
  expect(dueRows(many, expenses, 'receivable')).toHaveLength(75)
  const ambiguous = { ...report, parties: [...report.parties, { ...report.parties[4], id: 'other' }] }
  expect(dueRows(ambiguous, expenses, 'payable').find(r => r.name === 'Rent owner')?.partyId).toBeUndefined()
})
it('includes cash receipts, expense payments and their corrections exactly once', () => {
  const trade = { id: 'v', party_id: 'a', party_name: 'Customer A', kind: 'receipt' as const, effective_date: '2026-10-10', amount_minor: '1000', debit_account: 'cash' as const, credit_account: 'receivable' as const, reference: 'R1', note: '', reversed: false }
  const payment = { id: 'p', effective_date: '2026-10-11', kind: 'payment' as const, amount: '300', category: 'Rent', payee: 'Rent owner', method: 'cash' as const, parent_id: 'e1', reverses_id: null, reference: '', note: '', reversed: true }
  const rows = moneyRows({ ...report, entries: [trade] }, { ...expenses, entries: [payment, { ...payment, id: 'reverse', kind: 'reversal', reverses_id: 'p' }] }, 'cash')
  expect(rows).toHaveLength(1); expect(rows.reduce((n, r) => n + BigInt(r.amount), 0n)).toBe(1000n)
  expect(moneyRows({ ...report, entries: [trade] }, expenses, 'bank')).toHaveLength(0)
})
it('keeps the demo cash drill-down consistent with the journal after reversing an expense', async () => {
  resetDemo()
  const company = '11111111-1111-4111-8111-111111111111', original = crypto.randomUUID()
  const charge = { id: original, company, date: '2026-10-20', kind: 'charge', amount: '500', category: 'Rent', payee: 'Landlord', method: 'cash', parent: null, reference: '', note: '' }
  await demoRequest('expense-post', charge)
  await demoRequest('expense-post', { ...charge, id: crypto.randomUUID(), kind: 'reversal', method: null, parent: original, note: 'Correction' })
  const range = { company, from: '2026-10-01', to: '2026-10-26', offset: 0 }
  const e = await demoRequest<ExpenseReport>('expense-report', range)
  const r = await demoRequest<Report>('report', { ...range, party: null })
  expect(e.entries.find(row => row.kind === 'reversal')?.method).toBe('cash')
  expect(moneyRows(r, e, 'cash').reduce((sum, row) => sum + BigInt(row.amount), 0n)).toBe(BigInt(r.balances.cash?.movement ?? '0'))
  resetDemo()
})
it('previews only the latest three effective expense money-outs without mutating the source or showing cancelled/unpaid rows', async()=>{
 const {recentExpenses}=await import('./overview-model');
 const row={id:'a',kind:'charge' as const,effective_date:'2026-11-01',category:'Travel',payee:'Driver',amount:'100',method:'cash' as const,parent_id:null,reverses_id:null,reference:'E1',note:'',reversed:false};
 const entries=[{...row,id:'1',effective_date:'2026-10-28'},{...row,id:'2',effective_date:'2026-10-29'},{...row,id:'3',kind:'payment' as const,effective_date:'2026-10-30'},{...row,id:'4',effective_date:'2026-10-31'},row,{...row,id:'unpaid',method:null},{...row,id:'cancelled'},{...row,id:'undo',kind:'reversal' as const,reverses_id:'cancelled'}];
 const before=structuredClone(entries);expect(recentExpenses({...expenses,entries}).map(e=>e.id)).toEqual(['a','4','3']);expect(entries).toEqual(before);
});
it('reads extra expense pages only when needed for three recent payments, keeping the original report page intact',async()=>{
 const {recentExpenseEntries}=await import('./overview-model');
 const row={id:'cost',kind:'charge' as const,effective_date:'2026-11-01',category:'Travel',payee:'Driver',amount:'100',method:'cash' as const,parent_id:null,reverses_id:null,reference:'E1',note:'',reversed:false};
 const paid=[1,2,3].map(n=>({...row,id:String(n)}));const load=vi.fn(async()=>({...expenses,entries:paid,count:101}));const first={...expenses,entries:[{...row,method:null}],count:101};const before=structuredClone(first);
 expect((await recentExpenseEntries(first,load)).map(e=>e.id)).toEqual(['3','2','1']);expect(load).toHaveBeenCalledExactlyOnceWith(50);expect(first).toEqual(before);load.mockClear();await recentExpenseEntries({...first,entries:paid},load);expect(load).not.toHaveBeenCalled();
 const older=vi.fn(async(offset:number)=>({...expenses,entries:offset===50?[]:paid,count:151}));
 expect((await recentExpenseEntries({...first,count:151},older)).map(e=>e.id)).toEqual(['3','2','1']);expect(older.mock.calls.map(([offset])=>offset)).toEqual([50,100]);expect(first).toEqual(before);
 const empty=vi.fn(async()=>({...expenses,count:101}));expect(await recentExpenseEntries(first,empty)).toEqual([]);expect(empty).toHaveBeenCalledTimes(2);
 const offline=vi.fn(async()=>{throw Error('offline');});await expect(recentExpenseEntries(first,offline)).rejects.toThrow('offline');expect(offline).toHaveBeenCalledOnce();
});

it('keeps unnamed expense liabilities separated by category, without assigning them to an anonymous party', () => {
  const unsettled = { ...expenses, bills: [
    { ...bill, id: 'travel', payee: '', category: 'Travel', due: '1200' },
    { ...bill, id: 'rent', payee: '', category: 'Rent', due: '420' },
    { ...bill, id: 'unrelated-credit', payee: '', category: 'Travel', due: '-800' },
  ] };
  const payable = dueRows(report, unsettled, 'payable');
  const fromExpenses = payable.filter(row => row.type === 'expense');
  expect(fromExpenses).toEqual([
    { id: 'expense-payee:["","Rent"]', name: 'Rent', type: 'expense', amount: '420', category: 'Rent' },
    { id: 'expense-payee:["","Travel"]', name: 'Travel', type: 'expense', amount: '1200', category: 'Travel' },
  ]);
  expect(overviewAmount(report, unsettled, 'payable')).toBe(4620n);
});

it('uses the category ledger for unnamed paid expenses while keeping cash and bank movements separate', () => {
  const payment = { id: 'p', effective_date: '2026-10-11', kind: 'payment' as const, amount: '300', category: 'Rent', payee: '', method: 'bank' as const, parent_id: 'e1', reverses_id: null, reference: 'PAY', note: '', reversed: false };
  const input = { ...expenses, entries: [payment, { ...payment, id: 'cash', method: 'cash' as const, amount: '100' }] };
  expect(moneyRows(report, input, 'bank')).toEqual([
    { id: 'expense:p', date: '2026-10-11', name: 'Rent', amount: '-300', reference: 'PAY', kind: 'payment',
      account: 'bank', ledger: { id: 'expense-payee::Rent', name: 'Rent', type: 'expense', category: 'Rent' } },
  ]);
  expect(moneyRows(report, input, 'cash').map(row => [row.id, row.amount])).toEqual([['expense:cash','-100']]);
});
