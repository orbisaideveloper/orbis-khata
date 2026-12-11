import assert from 'node:assert/strict'

export async function reconcileKhataCreditPurchase(db, { company, party, item, warehouse, rpc }) {
  const [purchaseId, paymentId, reversalId] = Array.from({ length: 3 }, () => crypto.randomUUID())
  const purchaseDate = '2026-09-30', paymentDate = '2026-10-02'
  const price = 6543n, units = 2n, paid = 2507n
  const read = async date => {
    const { rows } = await db.query(
      "select account,sum(signed_minor)::text as total from public.khata_journal where company_id=$1 and effective_date<=$2 and account in ('cash','payable','purchases') group by account",
      [company, date])
    return Object.fromEntries(rows.map(row => [row.account, BigInt(row.total)]))
  }
  const stock = async () => BigInt((await db.query(
    'select coalesce(sum(quantity),0)::text as quantity from public.khata_stock_journal where company_id=$1 and item_id=$2 and warehouse_id=$3 and effective_date<=$4',
    [company, item, warehouse, purchaseDate])).rows[0].quantity)
  const baselineStock = await stock()
  const atPurchase = await read(purchaseDate), atPayment = await read(paymentDate)
  const report = async (date, before) => {
    const now = await read(date)
    return Object.fromEntries(['cash', 'payable', 'purchases'].map(key =>
      [key, String((now[key] ?? 0n) - (before[key] ?? 0n))]))
  }
  const payload = { company, action: 'invoice-save', command: { company, action: 'bill', paid: '0', account: 'cash', roundoff: '0',
    bill: { id: purchaseId, company, kind: 'purchase', date: purchaseDate, code: '', name: '', unit: '', party,
      reference: '', note: 'Synthetic credit purchase', lines: [{ item, warehouse, to: null, quantity: String(units * 1000000n), rate: String(price) }] } } }
  const saved = await rpc(payload)
  assert.equal(saved.id, purchaseId)
  assert.equal(saved.total, String(units * price))
  assert.deepEqual(await rpc(payload), saved)
  const unpaid = await report(purchaseDate, atPurchase)
  assert.deepEqual(unpaid, { cash: '0', payable: String(-units * price), purchases: String(units * price) })
  assert.equal(await stock() - baselineStock, units * 1000000n)
  const post = async (id, kind, reverses = null) => (await db.query(
    "select public.khata_post_v1($1::uuid,$2::uuid,$3::uuid,$4,$5::date,$6,'cash','','Synthetic supplier settlement',$7::uuid) as id",
    [id, company, party, kind, paymentDate, String(paid), reverses])).rows[0].id
  assert.equal(await post(paymentId, 'payment'), paymentId)
  assert.equal(await post(paymentId, 'payment'), paymentId)
  const partial = await report(paymentDate, atPayment)
  assert.deepEqual(partial, { cash: String(-paid), payable: String(paid - units * price), purchases: String(units * price) })
  assert.deepEqual(await report(purchaseDate, atPurchase), unpaid)
  assert.equal(await post(reversalId, 'reversal', paymentId), reversalId)
  const reversed = await report(paymentDate, atPayment)
  assert.deepEqual(reversed, unpaid)
  const { rows } = await db.query(
    'select id,party_id,reverses_id from public.khata_vouchers where company_id=$1 and id in ($2,$3,$4)',
    [company, purchaseId, paymentId, reversalId])
  assert.equal(rows.length, 3)
  assert.ok(rows.every(row => row.party_id === party))
  assert.equal(rows.find(row => row.id === reversalId)?.reverses_id, paymentId)
  const stockMinor = String(await stock() - baselineStock)
  assert.equal(stockMinor, '2000000')
  return { id: 'DB-KHATA-03', purchaseDate, paymentDate, unpaid, partial, reversed, stockMinor, persistedVouchers: rows.length }
}
