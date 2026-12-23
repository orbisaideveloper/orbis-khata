import { accountingBusinessDate } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate.ts'
import { decodeLottery, type LotteryState } from './domain-store.ts'
import { validateRecoverySnapshot, type RecoverySale, type SellerRecoveryRequest } from './seller-recovery-contract.ts'

/** Pure projection from the current actor's encrypted local book. No recurring actions or network fallback. */
export function projectPhoneSellerRecovery(encoded: unknown, request: SellerRecoveryRequest) {
  const state = decodeLottery(encoded) as LotteryState | undefined
  const org = state?.foundationAccountingOrganization?.find(row => row.id === request.organizationId)
  const party = state?.foundationAccountingParty?.find(row => row.id === request.partyId &&
    row.organizationId === request.organizationId && row.partyType === 'SELLER')
  if (!org || !party) throw new Error('RECOVERY_SCOPE_INVALID')
  const sales: RecoverySale[] = (state?.foundationLotterySale ?? [])
    .filter(row => row.organizationId === org.id && row.partyId === party.id &&
      (row.id === request.saleId || (['DRAFT','POSTED'].includes(row.status) &&
        accountingBusinessDate(row.occurredAt) === request.occurredAt)))
    .map(row => ({
      id:row.id, partyId:row.partyId, reference:row.reference, occurredAt:accountingBusinessDate(row.occurredAt),
      status:row.status, syncVersion:row.syncVersion ?? 1, dispatchQuantity:row.dispatchQuantity,
      morningReturnQuantity:row.morningReturnQuantity, dayReturnQuantity:row.dayReturnQuantity,
      eveningReturnQuantity:row.eveningReturnQuantity, commissionPaise:String(row.commissionPaise),
    }))
  const daily=sales.filter(sale => sale.occurredAt === request.occurredAt)
  const result={
    organization:{id:org.id,userLedgerStorage:org.userLedgerStorage},partyId:party.id,occurredAt:request.occurredAt,
    draftSales:daily.filter(sale=>sale.status === 'DRAFT'),sales:daily.filter(sale=>sale.status === 'POSTED'),
    referencedSale:request.saleId? sales.find(sale=>sale.id===request.saleId) : undefined,
  }
  validateRecoverySnapshot(result,request)
  return result
}
