import { expect, it } from 'vitest'
import { buildLedgerBooks } from '../../vendor/foundation-lottery/src/admin/dashboard/sections/LotteryAccountingWorkspace'
import type { LotterySale, LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

const party = (id: string, partyType = 'SELLER') => ({ id, name: id.toUpperCase(), partyType })
const sale = (id: string, partyId: string, occurredAt: string, gross: bigint, commission: bigint, tds: bigint, netTickets: number) => ({
  id, partyId, occurredAt, grossSalesPaise: gross.toString(), commissionPaise: commission.toString(),
  tdsPaise: tds.toString(), netPayablePaise: (gross - commission - tds).toString(), netTickets,
  dispatchQuantity: netTickets + 3, returnQuantity: 3, morningReturnQuantity: 1, dayReturnQuantity: 1, eveningReturnQuantity: 1,
} satisfies Partial<LotterySale>)

it('retains seller book and record order, posted/draft identities, and exact values around IST boundaries', () => {
  const workspace = {
    parties: [party('z'), party('other', 'CUSTOMER'), party('empty'), party('a'), party('stock', 'STOCKIST')],
    stockistEntries: [
      { id:'recorded', partyId:'stock', occurredAt:'2026-11-01', purchaseQuantity:'12', totalReturnQuantity:'2', netPurchaseQuantity:'10', morningReturnQuantity:'1', dayReturnQuantity:'0', eveningReturnQuantity:'1', commissionPaise:'400', tdsPaise:'17', source:'DAILY' },
      { id:'legacy', partyId:'stock', occurredAt:'2026-11-01T18:29:59Z', purchaseQuantity:'5', totalReturnQuantity:'1', netPurchaseQuantity:'4', morningReturnQuantity:'0', dayReturnQuantity:'1', eveningReturnQuantity:'0', commissionPaise:'200', tdsPaise:'19' },
    ],
    sales: [
      sale('posted-a', 'a', '2026-11-01', 1001n, 100n, 1n, 4),
      sale('posted-z', 'z', '2026-11-01T18:29:59Z', 450n, 51n, 2n, 9),
      sale('previous-day', 'z', '2026-10-31T18:29:59Z', 9900n, 0n, 0n, 99),
      sale('next-day', 'a', '2026-11-01T18:30:00Z', 9900n, 0n, 0n, 99),
      sale('bad-date', 'a', '2026-11-00', 9900n, 0n, 0n, 99),
      sale('non-seller', 'other', '2026-11-01', 9900n, 0n, 0n, 99),
      sale('unknown', 'unknown', '2026-11-01', 9900n, 0n, 0n, 99),
    ],
    // A posted receipt is relevant to Seller Ledger, not this Sales-only report.
    payments: [{ id: 'receipt-z', partyId: 'z', occurredAt: '2026-11-01', direction: 'RECEIPT', totalAmountPaise: '100' }],
    draftSales: [
      sale('draft-z', 'z', '2026-10-31T18:30:00Z', 170n, 250n, 4n, 2),
      sale('draft-a', 'a', '2026-11-01', 1200n, 200n, 99n, 5),
    ],
  } as unknown as LotteryWorkspace
  const before = structuredClone(workspace)
  const result = buildLedgerBooks(workspace, 'sale', 'seller', '2026-11-01', '2026-11-01')
  expect(result).toEqual([
    {
      id: 'sale-z', accountId: 'z', name: 'Z', category: 'sale', subtype: 'seller', accountKind: 'party', typeLabel: 'Seller Sales',
      summary: [['Tickets', '11'], ['Gross', '₹6.20'], ['Net bills', '₹3.13']],
      transactions: [
        { id: 'posted-z', occurredAt: '2026-11-01T18:29:59Z', business: '₹4.50', money: '₹3.97', balance: '9 tickets', detail: 'Gross ₹4.50 · Commission ₹0.51 · TDS ₹0.02' },
        { id: 'draft-z', occurredAt: '2026-10-31T18:30:00Z', business: '₹1.70', money: '-₹0.84', balance: '2 tickets', detail: 'Gross ₹1.70 · Commission ₹2.50 · TDS ₹0.04' },
      ],
    },
    {
      id: 'sale-empty', accountId: 'empty', name: 'EMPTY', category: 'sale', subtype: 'seller', accountKind: 'party', typeLabel: 'Seller Sales',
      summary: [['Tickets', '0'], ['Gross', '₹0.00'], ['Net bills', '₹0.00']], transactions: [],
    },
    {
      id: 'sale-a', accountId: 'a', name: 'A', category: 'sale', subtype: 'seller', accountKind: 'party', typeLabel: 'Seller Sales',
      summary: [['Tickets', '9'], ['Gross', '₹22.01'], ['Net bills', '₹18.01']],
      transactions: [
        { id: 'posted-a', occurredAt: '2026-11-01', business: '₹10.01', money: '₹9.00', balance: '4 tickets', detail: 'Gross ₹10.01 · Commission ₹1.00 · TDS ₹0.01' },
        { id: 'draft-a', occurredAt: '2026-11-01', business: '₹12.00', money: '₹9.01', balance: '5 tickets', detail: 'Gross ₹12.00 · Commission ₹2.00 · TDS ₹0.99' },
      ],
    },
  ])
  const choose = (type: 'return' | 'commission' | 'tds', subtype: 'seller' | 'stockist') =>
    buildLedgerBooks(workspace, type, subtype, '2026-11-01', '2026-11-01')
  const sellerReturn = choose('return', 'seller')
  expect(sellerReturn.map(book => book.accountId)).toEqual(['z','empty','a'])
  expect(sellerReturn[0]).toMatchObject({
    summary: [['Issued','17'],['Return','6'],['Net','11']],
    transactions: [
      {id:'posted-z',business:'12 issued',money:'3 return',balance:'9 net',detail:'Morning 1 · Day 1 · Evening 1'},
      {id:'draft-z',business:'5 issued',money:'3 return',balance:'2 net',detail:'Morning 1 · Day 1 · Evening 1'},
    ],
  })
  const commission = choose('commission','seller')
  expect(commission[0]).toMatchObject({
    summary:[['Gross Commission','₹3.01'],['TDS','₹0.06'],['Net Commission','₹2.95']],
    transactions:[{id:'posted-z',business:'₹0.51',money:'₹0.02',balance:'₹0.49'}, {id:'draft-z',business:'₹2.50',money:'₹0.04',balance:'₹2.46'}],
  })
  const tds = choose('tds','seller')
  expect(tds[0]).toMatchObject({
    summary:[['TDS Generated','₹0.02'],['Deposited','Not recorded'],['Outstanding tax','Not reconciled']],
    transactions:[{id:'posted-z',business:'₹0.02',money:'—',balance:'₹0.02'}],
  })
  expect([sellerReturn,commission,tds].map(books => books[1].transactions)).toEqual([[],[],[]])
  expect(choose('return','stockist')[0]).toMatchObject({
    summary:[['Issued','17'],['Return','3'],['Net','14']],
    transactions:[{id:'recorded',balance:'10 net'},{id:'legacy',balance:'4 net'}],
  })
  expect(choose('tds','stockist')[0]).toMatchObject({
    summary:[['TDS Recorded Credit','₹0.17'],['Legacy TDS · review','₹0.19'],['Claimed','Not recorded'],['Outstanding tax','Not reconciled']],
    transactions:[
      {id:'recorded',detail:'Gross commission ₹4.00 · TDS ₹0.17 · Recorded credit'},
      {id:'legacy',detail:'Gross commission ₹2.00 · TDS ₹0.19 · Legacy tax direction requires review'},
    ],
  })
  expect(workspace).toEqual(before)
})
