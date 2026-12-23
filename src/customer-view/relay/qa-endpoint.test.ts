import { expect, it, vi } from 'vitest'
import { createQaStatementEndpoint } from './qa-endpoint'

const id = '22222222-2222-4222-8222-222222222222'
function request(operation: string, input: unknown, validPath = true) {
  const path = validPath ? '/functions/v1/orbis-khata-test-relay/customer-relay' : '/functions/v1/orbis-khata-data/customer-relay'
  return new Request('https://unit.example' + path, {
    method: 'POST', headers: { authorization: 'Bearer fixture-test-token', origin: 'https://localhost' },
    body: JSON.stringify({ version: 'orbis.khata.data.v1', operation, input }),
  })
}

it('routes the validated QA action only, rejecting legacy and every other product path before execution', async () => {
  const principal = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-ABCDEFGH' }
  const verify = vi.fn().mockResolvedValue(principal)
  const perform = vi.fn().mockResolvedValue([{ id, module: 'lottery' }])
  const handle = createQaStatementEndpoint({ verify, perform })
  expect((await handle(request('customer-relay', { action: 'list-scoped', id }, false))).status).toBe(404)
  expect((await handle(request('companies', {}))).status).toBe(400)
  expect((await handle(request('customer-relay', { action: 'list' }))).status).toBe(400)
  expect((await handle(request('customer-relay', { action: 'list-scoped', id: 'wrong' }))).status).toBe(400)
  expect(verify).not.toHaveBeenCalled()
  expect(perform).not.toHaveBeenCalled()
  const response = await handle(request('customer-relay', { action: 'list-scoped', id }))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ data: [{ id, module: 'lottery', detailVersion: 2 }] })
  expect(perform).toHaveBeenCalledExactlyOnceWith(principal, { action: 'list-scoped', id })
})
