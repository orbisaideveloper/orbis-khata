import { createKhataGateway, type KhataPrincipal } from '../../accounting/server-gateway.ts'
import { GatewayRejection } from '../../accounting/gateway-admission.ts'
import { isScopedRelayAction, relayGatewayOutput } from './gateway-wire.ts'

type Options = {
  verify: (token: string) => Promise<KhataPrincipal | null>
  perform: (principal: KhataPrincipal, input: Record<string, unknown>) => Promise<unknown>
}

export function createQaStatementEndpoint({ verify, perform }: Options) {
  const handle = createKhataGateway({
    scope: 'qa-statement-only',
    origins: ['https://localhost', 'http://localhost'],
    maximumConcurrent: 4,
    verify: (token, operation) => operation === 'customer-relay' ? verify(token) : Promise.resolve(null),
    // No production rate-counter or accounting writer is invoked by this route.
    admit: async () => ({ allowed: true, retryAfter: 0 }),
    execute: async (principal, { operation, input }) => {
      if (operation !== 'customer-relay' || !isScopedRelayAction(input.action)) {
        throw new GatewayRejection(400, 'KHATA_INPUT_INVALID')
      }
      return relayGatewayOutput(input, await perform(principal, input))
    },
  })
  return (request: Request) => {
    if (!new URL(request.url).pathname.endsWith('/orbis-khata-test-relay/customer-relay')) {
      return Promise.resolve(new Response(null, { status: 404 }))
    }
    return handle(request)
  }
}
