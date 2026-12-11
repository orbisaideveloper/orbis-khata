import { expect, it } from 'vitest';
import { ledgerRows } from './ledger-model';
import type { Report, Voucher } from './model';
const data: Report = { balances: {}, ledger_balances: { receivable: { opening: '100', closing: '800' } }, parties: [{ id: 'p', name: 'Party', kind: 'customer', receivable: '800', payable: '0' }], entries: [{ id: 'r', party_id: 'p', party_name: 'Party', kind: 'receipt', effective_date: '2026-10-21', amount_minor: '300', debit_account: 'cash', credit_account: 'receivable', reference: 'R1', note: 'Paid', reversed: false }, { id: 's', party_id: 'p', party_name: 'Party', kind: 'sale', effective_date: '2026-10-20', amount_minor: '1000', debit_account: 'receivable', credit_account: 'sales', reference: 'S1', note: 'Milk', reversed: false }], count: 2, as_of: '2026-10-28' };
it('orders transactions chronologically and reconciles opening, totals and running closing', () => { const result = ledgerRows(data, '2026-10-01'); expect(result.rows.map(r => r.id)).toEqual(['s', 'r']); expect(result.rows.map(r => r.balance)).toEqual([1100n, 800n]); expect(result.bills).toBe(1000n); expect(result.payments).toBe(300n); expect(result.closing).toBe(800n); });
it('keeps historical openings out of period and includes dated advances once', () => { const result = ledgerRows({ ...data, entries: [], opening_entries: [{ id: 'old', party_id: 'p', date: '2026-09-30', side: 'due', amount: '500' }, { id: 'new', party_id: 'p', date: '2026-10-01', side: 'advance', amount: '200' }] }, '2026-10-01'); expect(result.rows).toHaveLength(1); expect(result.closing).toBe(-100n); });
it('preserves supplier, reversal and negative balances exactly', () => { const row = { ...data.entries[0], id: 'x', kind: 'purchase' as const, debit_account: 'purchases' as const, credit_account: 'payable' as const, amount_minor: '1000' }; const result = ledgerRows({ ...data, ledger_balances: {}, entries: [row] }, '2026-10-01'); expect(result.closing).toBe(-1000n); expect(ledgerRows({ ...data, ledger_balances: {}, entries: [] }, '2026-10-01').closing).toBe(0n); });

function matchingEntry(id: string, day: string, amount: number, kind: Voucher['kind'], extra: Partial<Voucher> = {}): Voucher {
    const accounts = {
        sale: ['receivable','sales'], receipt: ['cash','receivable'], purchase: ['purchases','payable'],
        payment: ['payable','cash'], reversal: ['sales','receivable'],
    } as const;
    const [debit_account,credit_account] = accounts[kind];
    return {id,kind,debit_account,credit_account,amount_minor:String(amount),party_id:'p',party_name:'Party',
        effective_date:'2026-10-'+day,note:'Payment with bill',reference:'same',reversed:false,...extra};
}

it('keeps exact ledger identities and integer balances through linked, unmatched, ambiguous and reversed entries', () => {
    const entries = [
        matchingEntry('a','03',1000,'sale',{settled_minor:'50'}),
        matchingEntry('late','05',200,'receipt',{bill_id:'a',party_id:'different snapshot label',reference:'not same',note:'different'}),
        matchingEntry('missing','03',60,'receipt',{bill_id:'absent'}),
        matchingEntry('legacy','03',150,'receipt'),
        matchingEntry('b','04',700,'sale'), matchingEntry('c','04',500,'sale'),
        matchingEntry('r4','04',25,'receipt'),
        matchingEntry('d','06',800,'purchase'),
        matchingEntry('out','06',275,'payment'),
        matchingEntry('e','06',400,'sale',{party_id:'q'}),
        matchingEntry('in','06',100,'receipt',{party_id:'q'}),
        matchingEntry('other','06',25,'receipt',{party_id:'not-q'}),
        matchingEntry('rev-historical','03',100,'reversal',{reverses_id:'out-of-range'}),
        matchingEntry('reversed','03',100,'sale',{reversed:true}),
        matchingEntry('rev-pair','04',100,'reversal',{reverses_id:'reversed'}),
    ].reverse();
    const actual = ledgerRows({...data, entries,
        opening_entries:[{id:'old',party_id:'p',date:'2026-09-30',side:'due',amount:'1000'},
            {id:'advance',party_id:'p',date:'2026-10-02',side:'advance',amount:'150'}],
        ledger_balances:{receivable:{opening:'700',closing:'0'},payable:{opening:'-250',closing:'0'}}},'2026-10-01');
    // From independent voucher arithmetic: 700 - 250 - 100 = 350 at period start.
    // Each line fixes the immutable voucher ID, its billed/paid amounts, and running closing.
    expect(actual.opening).toBe(350n);
    expect(actual.rows.map(row=>[row.id,row.bill,row.paid,row.balance])).toEqual([
        ['advance',0n,0n,200n],['a',1000n,400n,850n],['missing',0n,60n,790n],
        ['b',700n,0n,1490n],['c',500n,0n,1990n],['r4',0n,25n,1965n],
        ['d',800n,275n,1440n],['e',400n,100n,1740n],['other',0n,25n,1715n],
    ]);
    expect(actual).toMatchObject({bills:3400n,payments:885n,closing:1715n});
});

it('keeps separate report instances and legacy matching buckets with literal identifiers', () => {
    const sale = matchingEntry('sale','07',700,'sale',{party_id:'a|b',reference:'c'});
    const unrelated = matchingEntry('unrelated','07',300,'sale',{party_id:'a',reference:'b|c'});
    const receipt = matchingEntry('receipt','07',200,'receipt',{party_id:'a|b',reference:'c'});
    const report = { ...data, ledger_balances:{}, entries:[receipt,sale,unrelated] };
    expect(ledgerRows(report,'2026-10-01').rows.map(row=>[row.id,row.paid,row.balance])).toEqual([
        ['sale',200n,500n],['unrelated',0n,800n],
    ]);
    expect(ledgerRows({...report,entries:[{...receipt,bill_id:'sale'},unrelated]},'2026-10-01').rows.map(row=>[row.id,row.paid,row.balance])).toEqual([
        ['receipt',200n,-200n],['unrelated',0n,100n],
    ]);
});
