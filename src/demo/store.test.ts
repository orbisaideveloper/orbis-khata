import { beforeEach, expect, it, vi } from 'vitest';
import { demoRequest, editDemoItem, resetDemo, saveDemoExpenseBill, saveDemoParty, demoPreviousBalance,
    emptyDeviceLocalSnapshot, readDeviceLocalSnapshot, restoreDeviceLocalSnapshot } from './store';
import { emptyPartyDetails, type DemoParty } from './master-model';
import { requestKhata } from '../accounting/api';
import type { Report } from '../accounting/model';
import type { InventoryCommand, InventoryReport } from '../inventory/model';
import type { ExpenseCommand, ExpenseReport } from '../accounting/expense-model';
const company = '11111111-1111-4111-8111-111111111111', warehouse = '22222222-2222-4222-8222-222222222222';
const item = '33333333-3333-4333-8333-333333333333', party = '44444444-4444-4444-8444-444444444444';
const range = { company, from: '2026-10-01', to: '2026-10-25', offset: 0 };
const master: InventoryCommand = { id: item, company, kind: 'item', date: '2026-10-25', code: 'M1', name: 'Milk', unit: 'litre', party: null, reference: '', note: '', lines: [] };
beforeEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); resetDemo(); });
it('routes every demo operation locally even if a live URL is configured; unknown operations fail closed', async () => {
    vi.stubEnv('VITE_KHATA_DEMO', 'true');
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_KHATA_DATA_URL', 'https://live.example.test');
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network allowed'));
    try {
        expect(await requestKhata('companies', {})).toEqual([{ id: company, name: 'ডেমো দোকান' }]);
        await expect(requestKhata('unknown', {})).rejects.toThrow('DEMO_OPERATION_UNSUPPORTED');
        expect(fetch).not.toHaveBeenCalled();
    }
    finally {
        vi.unstubAllEnvs();
    }
});
it('supports item creation, name/code edits, purchase/sale with changed rates, expense partial payment and reset', async () => {
    await demoRequest('create', { table: 'khata_parties', row: { id: party, company_id: company, name: 'Trader', kind: 'both' } });
    await demoRequest('inventory-post', master);
    editDemoItem(item, { name: 'দুধ', code: 'MILK', unit: 'litre' });
    const purchase = { ...master, id: crypto.randomUUID(), kind: 'purchase', code: '', name: '', unit: '', party, lines: [{ item, warehouse, to: null, quantity: '10000000', rate: '6000' }] };
    await demoRequest('inventory-post', purchase);
    await demoRequest('inventory-post', purchase);
    await demoRequest('inventory-post', { ...purchase, id: crypto.randomUUID(), kind: 'sale', lines: [{ item, warehouse, to: null, quantity: '2000000', rate: '8500' }] });
    const inventory = await demoRequest<InventoryReport>('inventory-report', range);
    expect(inventory.items[0]).toMatchObject({ name: 'দুধ', code: 'MILK' });
    expect(inventory.stocks[0].closing).toBe('8000000');
    expect(inventory.documents).toHaveLength(2);
    expect(inventory.documents[1].total).toBe('17000');
    expect(() => editDemoItem(item, { name: 'দুধ', code: 'MILK', unit: 'kg' })).toThrow('UNIT_ALREADY_USED');
    await expect(demoRequest('inventory-post', { ...purchase, id: crypto.randomUUID(), kind: 'sale', lines: [{ item, warehouse, to: null, quantity: '9000000', rate: '8000' }] })).resolves.toBeNull();
    const charge = { id: crypto.randomUUID(), company, date: '2026-10-25', kind: 'charge', amount: '10000', category: 'Electricity', payee: 'Power', method: null, parent: null, reference: '', note: '' };
    await demoRequest('expense-post', charge);
    await demoRequest('expense-post', { ...charge, id: crypto.randomUUID(), kind: 'payment', method: 'bank', amount: '4000', parent: charge.id });
    const expense = await demoRequest<ExpenseReport>('expense-report', range);
    expect(expense.bills[0].due).toBe('6000');
    expect(expense.categories[0].amount).toBe('10000');
    const report = await demoRequest<Report>('report', range);
    expect(report.parties).toHaveLength(1);
    expect(report.entries).toHaveLength(3);
    expect(report.balances.expenses?.closing).toBe('10000');
    expect(report.balances.bank?.closing).toBe('-4000');
    expect(report.balances.expense_payable?.closing).toBe('-6000');
    resetDemo();
    expect((await demoRequest<InventoryReport>('inventory-report', range)).items).toHaveLength(0);
    expect((await demoRequest<Report>('report', range)).parties).toHaveLength(0);
});

const masterParty: DemoParty = {...emptyPartyDetails,id:party,company,name:'Synthetic party',kind:'both',receivable:'0',payable:'0'}
it.each([
  ['empty name',{name:' '},'PARTY_FIELDS_REQUIRED'],
  ['invalid phone',{phone:'12xyz'},'INVALID_PHONE'],
  ['missing email local part',{email:'@example.test'},'INVALID_EMAIL'],
  ['missing email domain',{email:'person@'},'INVALID_EMAIL'],
  ['email without a domain suffix',{email:'person@no-suffix'},'INVALID_EMAIL'],
  ['embedded whitespace in email',{email:'per son@example.test'},'INVALID_EMAIL'],
  ['overlong address',{address:'x'.repeat(401)},'PARTY_FIELDS_REQUIRED'],
  ['unsafe control in party name',{name:'Contact\u0000 name'},'PARTY_FIELDS_REQUIRED'],
  ['negative opening amount',{opening_amount:'-1'},'INVALID_OPENING'],
  ['opening amount without due or advance selection',{opening_amount:'500'},'INVALID_OPENING'],
  ['advance without date',{opening_amount:'500',opening_side:'advance'},'OPENING_DATE_REQUIRED'],
  ['invalid calendar date',{opening_amount:'500',opening_side:'due',opening_date:'2027-02-29'},'OPENING_DATE_REQUIRED'],
  ['decimal minor credit limit',{credit_limit:'0.5'},'INVALID_CREDIT'],
  ['credit term beyond allowed max',{credit_days:3651},'INVALID_CREDIT'],
  ['non-integral credit term',{credit_days:1.5},'INVALID_CREDIT'],
] as const)('does not alter historical local books on %s', (_label,change,code) => {
  saveDemoParty(masterParty)
  const previous=readDeviceLocalSnapshot()
  expect(()=>saveDemoParty({...masterParty,...change})).toThrow(code)
  expect(readDeviceLocalSnapshot()).toEqual(previous)
})

it('shows a prior expense advance only from its own date without borrowing another company’s balances', () => {
  saveDemoParty({...masterParty,kind:'expense',name:'Electricity',opening_amount:'250',
    opening_side:'advance',opening_date:'2028-02-29',email:'fixture@example.test',phone:'+91 2345678901'})
  expect(demoPreviousBalance(company,party,'2028-02-28','expense')).toBe('0')
  expect(demoPreviousBalance(company,party,'2028-02-29','expense')).toBe('-250')
  expect(demoPreviousBalance('unrelated',party,'2028-02-29','expense')).toBe('0')
  expect(readDeviceLocalSnapshot().entries).toEqual([])
})

it('checks the expense bill total before writing and reports the exact retained paid bill lines', async () => {
  const charge: ExpenseCommand = {id:crypto.randomUUID(),company,date:'2026-10-25',kind:'charge',
    amount:'210',category:'Supplies',payee:'Synthetic supplier',method:'cash',parent:null,reference:'T-1',note:''}
  const lines=[{description:'Synthetic monthly supplies',quantity:'3000000',unit:'piece',rate:'70'}]
  await expect(saveDemoExpenseBill({...charge,amount:'209'},lines)).rejects.toThrow('INVALID_EXPENSE_TOTAL')
  await expect(saveDemoExpenseBill(charge,[{...lines[0],description:' '}])).rejects.toThrow('INVALID_EXPENSE_BILL')
  expect(readDeviceLocalSnapshot().expenses).toEqual([])
  await saveDemoExpenseBill(charge,lines)
  const snapshot=readDeviceLocalSnapshot()
  expect(snapshot.expenseBillLines).toEqual({[charge.id]:lines})
  const report=await demoRequest<ExpenseReport>('expense-report',range)
  expect(report.bills).toEqual([])
  expect(report.categories).toEqual([{name:'Supplies',amount:'210'}])
  expect(report.balances.cash?.closing).toBe('-210')
})

it.each([
  ['null', null], ['array', []], ['unknown version',{version:2}], ['invalid settings map',{workspaceSettings:[]}],
  ['missing retired map',{retired:null}], ['non-array journal',{entries:{}}],
  ['invalid reversal pair',{reversals:[['one']]}], ['reversal with numeric day',{reversals:[['one',2]]}],
  ['malformed deleted master list',{deletedMasters:{}}], ['null deleted master',{deletedMasters:[null]}],
  ['unknown deleted master type',{deletedMasters:[{kind:'warehouse',company,id:party}]}],
  ['deleted master with no company',{deletedMasters:[{kind:'party',company:'',id:party}]}],
  ['deleted master without ID',{deletedMasters:[{kind:'item',company,id:''}]}],
] as const)('rejects malformed local snapshot %s before swapping the live ledger', (_label, patch) => {
  saveDemoParty(masterParty)
  const before=readDeviceLocalSnapshot()
  const candidate=patch && !Array.isArray(patch) ? {...emptyDeviceLocalSnapshot(),...patch} : patch
  expect(()=>restoreDeviceLocalSnapshot(candidate)).toThrow('ANDROID_LOCAL_SNAPSHOT_INVALID')
  expect(readDeviceLocalSnapshot()).toEqual(before)
})

it('reconciles the local expense report in exact input order across dates, partial settlements, reversals and legacy references', async () => {
    const day = '2026-10-05', earlier = '2026-09-15', later = '2026-11-01';
    const row = (id: string, kind: ExpenseCommand['kind'], amount: string, patch: Partial<ExpenseCommand> = {}): ExpenseCommand => ({
        id, company, kind, amount, date: day, category: 'Utilities', payee: 'Supplier', method: null,
        parent: null, note: '', reference: id, ...patch,
    });
    const snapshot = emptyDeviceLocalSnapshot();
    snapshot.parties = [{ ...masterParty, kind: 'expense', name: 'Opening due', opening_amount: '900', opening_side: 'due', opening_date: earlier }];
    // Deliberately retain historical input order, including a backdated charge appended later.
    snapshot.expenses = [
        row('bill', 'charge', '800'), row('paid', 'charge', '120', { method: 'cash', category: 'Cash supplies' }),
        row('bank', 'payment', '250', { parent: 'prior', method: 'bank' }),
        row('pay', 'payment', '200', { parent: 'bill', method: 'cash' }),
        row('cancel-pay', 'reversal', '200', { parent: 'pay' }),
        row('void-bill', 'charge', '500', { category: 'Voided category' }),
        row('cancel-bill', 'reversal', '500', { parent: 'void-bill' }),
        row('opening-payment', 'payment', '300', { parent: party, method: 'cash' }),
        row('legacy-orphan', 'payment', '70', { parent: 'missing', method: 'cash' }),
        row('missing-reversal', 'reversal', '99', { parent: 'missing' }),
        row('prior', 'charge', '1000', { date: earlier }),
        row('other-cancel', 'reversal', '800', { parent: 'bill', company: 'other' }),
        row('future-cancel', 'reversal', '1000', { parent: 'prior', date: later }),
    ];
    const lines = [{ description: 'Original line', quantity: '1000000', unit: 'piece', rate: '800' }];
    snapshot.expenseBillLines.bill = lines;
    restoreDeviceLocalSnapshot(snapshot);
    const result = await demoRequest<ExpenseReport>('expense-report', range);
    // Independent double-entry arithmetic in minor units:
    // opening: Dr expense 1000; Cr payable 1000+900. In-period debit expense 800+120;
    // age an unrelated legacy cash settlement into payable without inventing a matching bill.
    expect(result.balances).toStrictEqual({
        expenses: { opening: '1000', movement: '920', closing: '1920' },
        cash: { opening: '0', movement: '-490', closing: '-490' },
        bank: { opening: '0', movement: '-250', closing: '-250' },
        expense_payable: { opening: '-1900', movement: '-180', closing: '-2080' },
    });
    expect(result.categories).toStrictEqual([{ name: 'Utilities', amount: '800' }, { name: 'Cash supplies', amount: '120' }, { name: 'Voided category', amount: '0' }]);
    expect(result.bills).toStrictEqual([
        { id: 'bill', effective_date: day, category: 'Utilities', payee: 'Supplier', amount: '800', due: '800' },
        { id: 'prior', effective_date: earlier, category: 'Utilities', payee: 'Supplier', amount: '1000', due: '750' },
        { id: party, effective_date: earlier, category: 'Opening due', payee: 'Opening due', amount: '900', due: '600' },
    ]);
    expect(result.entries.map(e => [e.id, e.parent_id, e.reverses_id, e.method, e.reversed])).toStrictEqual([
        ['bill', null, null, null, false], ['paid', null, null, 'cash', false],
        ['bank', 'prior', null, 'bank', false], ['pay', 'bill', null, 'cash', true],
        ['cancel-pay', 'pay', 'pay', 'cash', false], ['void-bill', null, null, null, true],
        ['cancel-bill', 'void-bill', 'void-bill', null, false], ['opening-payment', party, null, 'cash', false],
        ['legacy-orphan', 'missing', null, 'cash', false], ['missing-reversal', 'missing', 'missing', null, false],
    ]);
    expect(result.entries[0].bill_lines).toStrictEqual(lines);
    expect(result.count).toBe(10);
    const page = await demoRequest<ExpenseReport>('expense-report', { ...range, offset: 3 });
    expect(page).toStrictEqual({ ...result, entries: result.entries.slice(3) });
    const future = await demoRequest<ExpenseReport>('expense-report', { ...range, to: later });
    expect(future.bills.map(e => e.id)).toStrictEqual(['bill', party]);
    expect(readDeviceLocalSnapshot()).toStrictEqual(snapshot);
});

it('uses the first eligible legacy original for reversal method and category, even when IDs are ambiguous', async () => {
    const state = emptyDeviceLocalSnapshot();
    const base: ExpenseCommand = { id: 'legacy-id', company, date: '2026-10-01', kind: 'charge', amount: '200',
        category: 'First', payee: 'Supplier', method: 'bank', parent: null, reference: '', note: '' };
    state.expenses = [base, { ...base, category: 'Second', amount: '300', method: 'cash' },
        { ...base, id: 'legacy-reversal', kind: 'reversal', parent: base.id, method: null }];
    restoreDeviceLocalSnapshot(state);
    const result = await demoRequest<ExpenseReport>('expense-report', range);
    expect(result.categories).toStrictEqual([{ name: 'First', amount: '0' }, { name: 'Second', amount: '300' }]);
    expect(result.entries.map(e => [e.id, e.method, e.reversed])).toStrictEqual([
        ['legacy-id', 'bank', true], ['legacy-id', 'cash', true], ['legacy-reversal', 'bank', false],
    ]);
    expect(result.balances.bank.closing).toBe('0');
    expect(result.balances.cash.closing).toBe('-300');
    expect(result.bills).toStrictEqual([]);
});
