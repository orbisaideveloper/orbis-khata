import { expect, it, vi } from 'vitest'
import { performBoundQaStatement, type QaTransaction } from './qa-rpc-adapter'

const actor = '11111111-1111-7111-8111-111111111111'
const input = { id: '22222222-2222-7222-8222-222222222222', action: 'list-scoped' }

it('does not set claims or invoke any RPC for unbound or ambiguous identities', async () => {
  for (const matches of [[], [{id:actor},{id:actor}]]) {
    const query = vi.fn<QaTransaction>().mockResolvedValueOnce([]).mockResolvedValueOnce(matches)
    await expect(performBoundQaStatement(query,actor,input)).rejects.toMatchObject({status:403})
    expect(query).toHaveBeenCalledTimes(2)
    expect(query.mock.calls[1]?.[0]).toMatch(/d.enabled/)
    expect(query.mock.calls[1]?.[1]).toEqual([input.id,actor])
  }
})

it('sets transaction-local claims and calls only the isolated v2 RPC with parameters', async () => {
  const query = vi.fn<QaTransaction>().mockResolvedValueOnce([]).mockResolvedValueOnce([{id:actor,link:input.id}])
    .mockResolvedValueOnce([]).mockResolvedValueOnce([{data:null}])
  await expect(performBoundQaStatement(query,actor,input)).resolves.toBeNull()
  expect(query.mock.calls[2]?.[0]).toContain("'single-link-v2',true")
  expect(query.mock.calls[3]?.[0]).toBe('select orbis_khata_qa.statement_relay_v2($1::text::jsonb) as data')
  expect(query.mock.calls[3]?.[1]).toEqual([JSON.stringify(input)])
})

it('looks up the single enabled link only for the discovery sentinel, then forwards its original id', async () => {
 const query = vi.fn<QaTransaction>().mockResolvedValueOnce([]).mockResolvedValueOnce([{id:actor,link:input.id}])
   .mockResolvedValueOnce([]).mockResolvedValueOnce([{data:[]}])
 await expect(performBoundQaStatement(query,actor,{...input,id:'00000000-0000-4000-8000-000000000001'})).resolves.toEqual([])
 expect(query.mock.calls[1]?.[0]).not.toContain('d.link_id=$1::uuid')
 expect(query.mock.calls[3]?.[1]).toEqual([JSON.stringify(input)])
})
