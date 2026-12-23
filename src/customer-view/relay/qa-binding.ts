import type { Link } from './model'
/** Protocol hint, not an account/link identifier. Only the private QA adapter interprets it. */
export const QA_DISCOVERY_ID = '00000000-0000-4000-8000-000000000001'
const uuid = (value: unknown) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)
export function isAcceptedQaLink(value: unknown): value is Link {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const link = value as Record<string, unknown>
  return uuid(link.id) && link.id !== QA_DISCOVERY_ID && uuid(link.company) && uuid(link.party) &&
    link.module === 'lottery' && link.status === 'accepted' && typeof link.outgoing === 'boolean' &&
    typeof link.recipient === 'string' && /^ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/u.test(link.recipient) &&
    [link.companyName,link.partyName].every(name => typeof name === 'string' && !!name.trim() && name.length <= 120) &&
    Number.isSafeInteger(link.revision) && Number.isSafeInteger(link.acknowledged) &&
    Number(link.acknowledged) >= 0 && Number(link.revision) >= Number(link.acknowledged) &&
    typeof link.resync === 'boolean'
}
