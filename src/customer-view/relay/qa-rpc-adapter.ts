import { QA_DISCOVERY_ID } from './qa-binding.ts'
import { GatewayRejection } from '../../accounting/gateway-admission.ts'

export type QaTransaction = (
  query: string, params?: readonly string[],
) => Promise<readonly Readonly<Record<string, unknown>>[]>

export async function performBoundQaStatement(
  query: QaTransaction, actor: string, input: Record<string, unknown>,
): Promise<unknown> {
  await query("set local statement_timeout = '6s'")
  const discover = input.action === 'list-scoped' && input.id === QA_DISCOVERY_ID
  const filter = discover ? '$1::uuid is not null' : 'd.link_id=$1::uuid'
  const matches = await query(`select p.ledger_owner_id as id,d.link_id as link
      from orbis_khata_qa.statement_delivery d
      join orbis_khata.principals p on p.orbis_identity_id in (d.sender_identity,d.recipient_identity)
      where d.singleton and d.enabled and ${filter} and p.orbis_identity_id=$2::uuid`,
      [String(input.id), actor])
  const participant = matches[0]?.id
  const link = matches[0]?.link
  if (matches.length !== 1 || typeof participant !== 'string' || typeof link !== 'string') {
    throw new GatewayRejection(403, 'SHARE_NOT_AVAILABLE')
  }
  await query(`select set_config('orbis.khata.qa_verified','single-link-v2',true),
      set_config('orbis.khata.qa_identity',$1,true), set_config('request.jwt.claims',$2,true),
      set_config('request.jwt.claim.sub',$3,true)`,
      [actor, JSON.stringify({ sub: participant, role: 'authenticated' }), participant])
  // postgres.js 3.4.7 infers JSONB (OID 3802) for $1::jsonb and
  // serializes an already-stringified payload again. Bind text exactly once
  // and let PostgreSQL parse it as JSONB; an object, never a JSON string.
  const rows = await query('select orbis_khata_qa.statement_relay_v2($1::text::jsonb) as data', [JSON.stringify({ ...input, id: link })])
  if (rows.length !== 1 || !Object.hasOwn(rows[0], 'data')) {
    throw new GatewayRejection(503, 'KHATA_DATA_UNAVAILABLE')
  }
  return rows[0].data
}
