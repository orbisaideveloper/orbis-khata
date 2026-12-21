import postgres from 'npm:postgres@3.4.7'
import { createKhataSessionVerifier } from '../../../src/accounting/server-gateway.ts'
import { performBoundQaStatement } from '../../../src/customer-view/relay/qa-rpc-adapter.ts'
import { createQaStatementEndpoint } from '../../../src/customer-view/relay/qa-endpoint.ts'

const env = (key: string) => Deno.env.get(key) ?? ''
function configuredUrl(value: string, safeErrorCode: string): URL {
  try { return new URL(value) } catch { throw new Error(safeErrorCode) }
}
const target = configuredUrl(env('SUPABASE_DB_URL'), 'KHATA_QA_DB_URL_UNAVAILABLE')
// Use the same first-party identity issuer as the current Android signer lane.
// This is not a fallback to any shared accounting or customer-delivery API.
const identityEndpoint = configuredUrl(
  env('ORBIS_CUSTOMER_API_URL') || 'https://orbis-admin-staging.onrender.com',
  'KHATA_QA_IDENTITY_URL_UNAVAILABLE',
)
const ref = 'gqyaxsczlmvppxuoqbox'
if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
    !(target.hostname === `db.${ref}.supabase.co` ||
      target.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(target.username) === `postgres.${ref}`) ||
    identityEndpoint.protocol !== 'https:' || identityEndpoint.username || identityEndpoint.password ||
    identityEndpoint.search || identityEndpoint.hash) throw new Error('KHATA_QA_ENDPOINT_NOT_CONFIGURED')
const sql = postgres(target.href, {
  max: 2, prepare: false, ssl: { rejectUnauthorized: true }, connect_timeout: 8, idle_timeout: 10,
})
const verify = createKhataSessionVerifier({ baseUrl: identityEndpoint.href })
Deno.serve(createQaStatementEndpoint({
  verify: token => verify(token, 'customer-relay'),
  perform: (principal, input) => sql.begin(tx => performBoundQaStatement(
    (query, params) => tx.unsafe(query, params ? [...params] : []),
    principal.orbisIdentityId, input,
  )),
}))
