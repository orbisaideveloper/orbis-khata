import { accountingBusinessDate } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate.ts'
import type { wasVoided as WasVoided } from '../../vendor/foundation-lottery/runtime/accounting-transaction-voids.d.ts'
import { wasVoided as wasVoidedRuntime } from '../../vendor/foundation-lottery/runtime/accounting-transaction-voids.js'
import type { createLotteryAccountingService } from '../../vendor/foundation-lottery/runtime/lottery-accounting-service.js'
import type { createLotteryStore } from './domain-store.ts'

const wasVoided: typeof WasVoided = wasVoidedRuntime

type Client = ReturnType<typeof createLotteryStore>['client']
type Service = ReturnType<typeof createLotteryAccountingService>
type Actor = { owner: string; operationId: string }
type SellerTarget = { id: string; occurredAt: Date | string; status: string;
  periodId: string | null; syncVersion?: number; correctionOfSaleId?: string; updatedAt?: Date | string; createdAt?: Date | string }
function rejected(code: string): never { throw Object.assign(new Error(code), {code}) }

function latestSellerClearance(rows: {scope:string;occurredAt:Date|string;createdAt:Date|string}[],day:string) {
  let cutoff = -1
  for (const row of rows) {
    if ((row.scope === 'ALL' || row.scope === 'SELLER') && accountingBusinessDate(row.occurredAt) === day) {
      cutoff = Math.max(cutoff, new Date(row.createdAt).getTime())
    }
  }
  return cutoff
}

async function selectSellerTarget(client: Client, input: Record<string, unknown>) {
  const {organizationId, partyId, occurredAt, saleId, expectedStatus, expectedVersion} = input
  if (typeof organizationId !== 'string' || typeof partyId !== 'string' ||
      typeof occurredAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(occurredAt) ||
      typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion)) rejected('SELLER_FINAL_INVALID')
  if (typeof saleId !== 'string' && saleId !== undefined) rejected('SELLER_FINAL_INVALID')
  const [matches,clearances,corrections] = await Promise.all([
    client.foundationLotterySale.findMany({where:{organizationId,partyId}}) as Promise<SellerTarget[]>,
    client.foundationLotteryEntryClearance.findMany({where:{organizationId}}),
    client.foundationAccountingCorrection.findMany({where:{organizationId,entityType:'SELLER_SALE'}}),
  ])
  const cutoff = latestSellerClearance(clearances, occurredAt)
  const day = matches.filter(sale => accountingBusinessDate(sale.occurredAt) === occurredAt &&
    new Date(sale.updatedAt ?? sale.createdAt ?? 0).getTime() > cutoff && !wasVoided(corrections,'SELLER_SALE',sale.id))
  if (saleId === undefined) {
    if (expectedStatus !== 'NEW' || expectedVersion !== 0 ||
        day.some(sale => sale.status === 'DRAFT' || sale.status === 'POSTED')) rejected('SELLER_FINAL_CONFLICT')
    return undefined
  }
  const sale = day.find(row => row.id === saleId)
  if (!sale || (sale.status !== 'POSTED' && sale.status !== 'DRAFT') ||
      sale.status !== expectedStatus || Number(sale.syncVersion ?? 1) !== expectedVersion) rejected('SELLER_FINAL_CONFLICT')
  if (sale.status === 'DRAFT' && day.some(row=>row.status==='POSTED')) rejected('SELLER_FINAL_CONFLICT')
  if (sale.status === 'POSTED' && day.some(row=>row.status==='DRAFT' && row.correctionOfSaleId===sale.id)) rejected('SELLER_FINAL_CONFLICT')
  return sale
}

/** Only called inside runLottery's outer transaction. A failure rolls back every intermediate sale, stock and ledger change. */
export async function finalizeSellerEntry(client: Client, service: Service, input: Record<string, unknown>, actor: Actor) {
  const target = await selectSellerTarget(client, input)
  const context = {organizationId: input.organizationId}
  const payload = {...input, operationId: 'SELLER_FINAL_STAGE:'+actor.operationId}
  const draft = target?.status === 'POSTED'
    ? (await service.correctPostedSale({...context,saleId:target.id},actor.owner)).draft
    : target
  const staged = draft
    ? await service.updateDailySellerDraft({...payload,saleId:draft.id,periodId:draft.periodId,expectedVersion:Number(draft.syncVersion ?? 1)},actor.owner)
    : await service.createDailySellerDraft(payload,actor.owner)
  if (BigInt(staged.calculated.commissionPaise) > BigInt(staged.calculated.grossSalesPaise)) rejected('SELLER_FINAL_COMMISSION_INVALID')
  return service.postDailySellerDraft({...context,saleId:staged.sale.id},actor.owner)
}
