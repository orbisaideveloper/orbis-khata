import { relayCommand } from './model.ts'

/** Scoped QA commands deliberately fail on an older gateway; never fall back. */
export function isScopedRelayAction(action: unknown): action is 'list-scoped' | 'publish-scoped' | 'pull-scoped' | 'ack-scoped' | 'resync-scoped' {
  return action === 'list-scoped' || action === 'publish-scoped' || action === 'pull-scoped' ||
    action === 'ack-scoped' || action === 'resync-scoped'
}

export function relayEndpointCommand(input: unknown) {
  if (relayCommand(input)) return true
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const row = input as Record<string, unknown>
  if (row.action === 'list-scoped') {
    return Object.keys(row).length === 2 && Object.hasOwn(row, 'id') &&
      typeof row.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(row.id)
  }
  if (isScopedRelayAction(row.action)) return relayCommand({ ...row, action: row.action.slice(0, -7) })
  return false
}

/** Old recipients never receive fields their exact-key validator cannot read. */
export function relayDatabaseInput(input: Record<string, unknown>) {
  return input.action==='pull' ? {action:'pull', id:input.id} : input
}

export function relayGatewayOutput(input: Record<string, unknown>, result: unknown): unknown {
  if ((input.action==='list' || input.action==='list-scoped') && Array.isArray(result)) {
    return result.map(link=>link.module==='lottery' ? {...link,detailVersion:2} : link)
  }
  if ((input.action!=='pull' && input.action!=='pull-scoped') || input.detailVersion===2 || !result) return result
  const envelope=result as { patch:{upsert:Record<string,unknown>[]} }
  return {...envelope,patch:{...envelope.patch,upsert:envelope.patch.upsert.map(({lotteryDetail,...row})=>row)}}
}
