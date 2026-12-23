import { afterEach,expect,it,vi } from 'vitest'
import { readRelayCache,saveRelayCache } from './storage'
import { readNativeStatementRelay,saveNativeStatementRelay } from '../../native-local/runtime'
vi.mock('../../native-local/route',()=>({androidLocalFirst:()=>true}))
vi.mock('../../native-local/runtime',()=>({readNativeStatementRelay:vi.fn(),saveNativeStatementRelay:vi.fn()}))
afterEach(()=>{vi.resetAllMocks();vi.unstubAllEnvs()})
it('uses encrypted native persistence and propagates durable save failures',async()=>{
 vi.mocked(readNativeStatementRelay).mockResolvedValue(null)
 expect(await readRelayCache('actor')).toEqual({version:1,links:{}})
 const cache={version:1 as const,links:{}}
 vi.mocked(readNativeStatementRelay).mockResolvedValue(cache)
 expect(await readRelayCache('actor')).toEqual(cache)
 await saveRelayCache('actor',cache)
 expect(saveNativeStatementRelay).toHaveBeenCalledWith('actor',cache)
 vi.mocked(saveNativeStatementRelay).mockRejectedValue(new Error('disk full'))
 await expect(saveRelayCache('actor',cache)).rejects.toThrow('disk full')
})
it('never converts a corrupt cache into a successful empty receipt',async()=>{
 vi.mocked(readNativeStatementRelay).mockResolvedValue({version:2,links:{}})
 await expect(readRelayCache('actor')).rejects.toThrow('SHARE_LOCAL_CORRUPTED')
})

it('keeps the single-link test cache separate and rejects unrelated stored or incoming rows', async () => {
 const link='00000000-0000-4000-8000-000000000001'
 vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
 vi.mocked(readNativeStatementRelay).mockResolvedValue({version:1,links:{}})
 await readRelayCache('sender')
 expect(readNativeStatementRelay).toHaveBeenCalledWith('sender',link)
 await saveRelayCache('viewer',{version:1,links:{}})
 expect(saveNativeStatementRelay).toHaveBeenCalledWith('viewer',{version:1,links:{}},link)
 vi.mocked(readNativeStatementRelay).mockResolvedValue({version:1,links:{unrelated:{}}})
 await expect(readRelayCache('sender')).rejects.toThrow('SHARE_QA_CACHE_SCOPE')
})
