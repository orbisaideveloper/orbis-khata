export const lotteryCommitted = 'khata-lottery-statement-committed'
const statementWrites = new Set([
  'correctPartyDay','recordSale','postDailySellerDraft','finalizeDailySellerEntry','saveDailySellerWithReceipt','correctPostedSale','correctAccountingTransaction','voidAccountingTransaction',
  'recordCustomerBill','recordPayment','recordSettlement','saveDailyStockistEntry','clearDailyEntries',
])
/** Runs after the authoritative successful write; merely saving a draft does not share it. */
export function notifyLotteryStatement(actor: string, method: string) {
  if (statementWrites.has(method)) window.dispatchEvent(new CustomEvent(lotteryCommitted,{detail:actor}))
}
