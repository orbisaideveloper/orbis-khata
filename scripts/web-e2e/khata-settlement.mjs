import assert from 'node:assert/strict'

export async function reconcileKhataSettlement(db, { company, party, item, warehouse, rpc }) {
  const saleId = crypto.randomUUID()
  const receiptId = crypto.randomUUID()
  const reversalId = crypto.randomUUID()
  const saleDate = '2025-12-31'
  const receiptDate = '2026-01-02'
  const total = 3n * 12345n
  const received = 13700n
  const summary = async date => {
    const { rows } = await db.query(
      "select account, sum(signed_minor)::text as balance from public.khata_journal where company_id=$1 and effective_date<=$2 and account in ('cash','receivable') group by account",
      [company, date])
    return new Map(rows.map(row => [row.account, BigInt(row.balance)]))
  }
  const delta = (before, after) => Object.fromEntries(['cash', 'receivable'].map(account =>
    [account, String((after.get(account) ?? 0n) - (before.get(account) ?? 0n))]))
  const beforeSale = await summary(saleDate)
  const beforeReceipt = await summary(receiptDate)
  const sale = { company, action: 'invoice-save', command: {
    company, action: 'bill', paid: '0', account: 'cash', roundoff: '0',
    bill: { id: saleId, company, kind: 'sale', date: saleDate, code: '', name: '', unit: '', party,
      reference: '', note: 'Synthetic year-end credit sale',
      lines: [{ item, warehouse, to: null, quantity: '3000000', rate: '12345' }] },
  } }
  const saved = await rpc(sale)
  assert.equal(saved.id, saleId)
  assert.equal(saved.total, String(total))
  assert.deepEqual(await rpc(sale), saved)
  const yearEnd = delta(beforeSale, await summary(saleDate))
  assert.deepEqual(yearEnd, { cash: '0', receivable: String(total) })

  const post = async (id, kind, amount, reverses = null) => {
    const { rows } = await db.query(
      "select public.khata_post_v1($1::uuid,$2::uuid,$3::uuid,$4,$5::date,$6,'cash','','Synthetic settlement',$7::uuid) as id",
      [id, company, party, kind, receiptDate, String(amount), reverses])
    return rows[0].id
  }
  assert.equal(await post(receiptId, 'receipt', received), receiptId)
  assert.equal(await post(receiptId, 'receipt', received), receiptId)
  await assert.rejects(post(receiptId, 'receipt', received + 1n), /IDEMPOTENCY_CONFLICT/)
  const partial = delta(beforeReceipt, await summary(receiptDate))
  assert.deepEqual(partial, { cash: String(received), receivable: String(total - received) })
  assert.deepEqual(delta(beforeSale, await summary(saleDate)), yearEnd)
  assert.equal(await post(reversalId, 'reversal', received, receiptId), reversalId)
  assert.equal(await post(reversalId, 'reversal', received, receiptId), reversalId)
  const reversed = delta(beforeReceipt, await summary(receiptDate))
  assert.deepEqual(reversed, yearEnd)

  const { rows } = await db.query(
    'select id, reverses_id from public.khata_vouchers where company_id=$1 and id in ($2,$3,$4)',
    [company, saleId, receiptId, reversalId])
  assert.equal(rows.length, 3)
  assert.equal(rows.find(row => row.id === reversalId)?.reverses_id, receiptId)
  return { id: 'DB-KHATA-02', saleDate, receiptDate, yearEnd, partial, reversed, persistedVouchers: rows.length }
}
