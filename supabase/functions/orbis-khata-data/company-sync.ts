import { GatewayRejection } from '../../../src/accounting/gateway-admission.ts'
import { createCompanyGroupReader } from '../../../src/sync-v2/trusted-company-group-gateway.ts'
import { createDeviceFeedReader, createDeviceVoucherWriter, proofDigest } from '../../../src/sync-v2/trusted-voucher-gateway.ts'
import type { KhataPrincipal } from '../../../src/accounting/server-gateway.ts'

type Begin = Parameters<typeof createCompanyGroupReader>[0]
const denied = new Set(['SYNC_TRUSTED_DEVICE_DENIED','SYNC_DEVICE_SCOPE_DENIED',
  'SYNC_ENTITLEMENT_DENIED','SYNC_MODULE_FEED_DENIED','SYNC_COMPANY_RECOVERY_DENIED','SYNC_COMPANY_SNAPSHOT_DENIED',
  'SYNC_ACTOR_MISMATCH','IDENTITY_BINDING_REQUIRED','COMPANY_DENIED','SCOPE_DENIED'])
const conflicts = new Set(['SYNC_FEED_CURSOR_EXPIRED','SYNC_FEED_SPLIT_CURSOR',
  'SYNC_FEED_CURSOR_AHEAD','SYNC_FEED_GROUP_TOO_LARGE','SYNC_FEED_PAGE_TOO_LARGE',
  'SYNC_FEED_EPOCH_UNAVAILABLE','SYNC_RECOVERY_GROUP_ABSENT','SYNC_RECOVERY_TRANSFER_BUDGET',
  'SYNC_COMPANY_SNAPSHOT_STALE','SYNC_COMPANY_SNAPSHOT_PAGE_TOO_LARGE','SYNC_OPERATION_DIGEST_MISMATCH'])

/** Central-authenticated company Sync. Voucher posting requires its own
 * opt-in so an existing read-only deployment cannot start accepting writes.
 */
export function createCompanySyncHandler(begin: Begin, voucherWritesEnabled = false) {
  const write = createDeviceVoucherWriter(begin)
  const feed = createDeviceFeedReader(begin)
  const recover = createCompanyGroupReader(begin)
  return async (principal: KhataPrincipal, input: Record<string, unknown>) => {
    const scope = {kind:'company' as const,id:String(input.company),epoch:String(input.epoch)}
    try {
      if (input.action==='post-voucher') {
        if (!voucherWritesEnabled) throw new GatewayRejection(404,'KHATA_OPERATION_UNAVAILABLE')
        return await write(principal.orbisIdentityId,String(input.credential),input.command)
      }
      if (input.action==='snapshot') {
        const digest = await proofDigest(String(input.credential))
        return await begin(async query => {
          const [row] = await query(
            'select sync_v2.read_trusted_company_snapshot($1::uuid,$2,$3,$4::uuid,$5,$6::bigint,$7,$8,$9::integer,262144) as page',
            [principal.orbisIdentityId,String(input.registration),digest,scope.id,scope.epoch,
              input.head===null?null:String(input.head),input.afterModel===null?null:String(input.afterModel),
              input.afterKey===null?null:String(input.afterKey),String(input.limit)],
          )
          if (!row || !row.page) throw new Error('SYNC_DATABASE_RESULT_INVALID')
          return row.page
        })
      }
      if (input.action==='recover-group') return await recover(principal.orbisIdentityId,
        String(input.credential),String(input.registration),scope,String(input.cursor),
        input.item === undefined ? null : Number(input.item),
        input.offset === undefined ? null : Number(input.offset))
      if (input.action==='feed') return await feed(principal.orbisIdentityId,
        String(input.credential),String(input.registration),scope,String(input.cursor),Number(input.limit))
      throw new GatewayRejection(400,'SYNC_COMMAND_INVALID')
    } catch (error) {
      const reason=error instanceof Error?error.message:''
      if (denied.has(reason)) throw new GatewayRejection(403,'SYNC_SCOPE_DENIED')
      if (conflicts.has(reason)) throw new GatewayRejection(409,reason)
      if (reason==='SYNC_RECOVERY_FRAGMENT_CURSOR' || reason==='SYNC_DEVICE_PROOF_INVALID' ||
          reason==='SYNC_COMPANY_SNAPSHOT_CURSOR_OR_LIMIT' || reason==='SYNC_COMMAND_INVALID' ||
          reason==='SYNC_SCOPE_UNSUPPORTED' || reason==='SYNC_VERSION_UNSUPPORTED' ||
          reason==='SYNC_WRITER_UNSUPPORTED' || reason==='SYNC_V2_NON_CANONICAL_VALUE')
        throw new GatewayRejection(400,'SYNC_COMMAND_INVALID')
      throw error
    }
  }
}
