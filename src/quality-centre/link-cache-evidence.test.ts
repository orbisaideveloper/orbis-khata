import {expect,it,vi} from 'vitest'
import {inspectLinkCache} from './link-cache-evidence'
import type {Cache,Dataset,Link,Scope} from '../customer-view/relay/model'
const scope:Scope={module:'lottery',company:'11111111-1111-4111-8111-111111111111',party:'22222222-2222-4222-8222-222222222222',companyName:'private company',partyName:'private party'}
const link:Link={...scope,id:'33333333-3333-4333-8333-333333333333',status:'accepted',outgoing:true,recipient:'ORB-U-ABCDEFGH',revision:2,acknowledged:2,resync:false,detailVersion:2}
const data:Dataset={scope,rows:[{id:'private bill',date:'2026-12-19',reference:'secret reference',kind:'POSTED',account:'receivable',amount:'10000'}]}
const cache:Cache={version:1,links:{[link.id]:{link,revision:0,publishedRevision:2,published:data}}}
const signal=()=>new AbortController().signal
it('matches only a current source and acknowledged exact published revision; exposes no raw IDs or ledger values',async()=>{
 const read=vi.fn().mockResolvedValue(data)
 const result=await inspectLinkCache(link,cache,read,signal())
 expect(result).toMatchObject({status:'PASS',rows:1,reason:'OWNER_SOURCE_MATCHES_ACKNOWLEDGED_PUBLISHED_CACHE'})
 expect(read).toHaveBeenCalledExactlyOnceWith(scope,true)
 for(const privateValue of [link.id,scope.company,scope.party,scope.partyName,'secret reference','10000'])expect(JSON.stringify(result)).not.toContain(privateValue)
 expect((await inspectLinkCache(link,cache,async()=>({...data,rows:[{...data.rows[0],amount:'9999'}]}),signal())).status).toBe('BLOCKED')
})
it('never makes pending, zero, resync or stale receipt pass or read the source',async()=>{
 const read=vi.fn().mockResolvedValue(data)
 for(const server of [{...link,acknowledged:1},{...link,revision:0,acknowledged:0},{...link,resync:true}])expect((await inspectLinkCache(server,cache,read,signal())).status).toBe('BLOCKED')
 expect((await inspectLinkCache(link,{version:1,links:{}},read,signal())).status).toBe('BLOCKED')
 expect((await inspectLinkCache(link,{version:1,links:{[link.id]:{...cache.links[link.id],publishedRevision:1}}},read,signal())).status).toBe('BLOCKED')
 expect(read).not.toHaveBeenCalled()
})
it('rejects foreign cache entries and validates recipient-only receipts without inspecting owner source',async()=>{
 const read=vi.fn().mockResolvedValue(data)
 expect((await inspectLinkCache(link,{version:1,links:{...cache.links,foreign:cache.links[link.id]}},read,signal())).status).toBe('FAIL')
 const recipient={...link,outgoing:false}
 const local:Cache={version:1,links:{[link.id]:{link:recipient,revision:2,dataset:data}}}
 expect(await inspectLinkCache(recipient,local,read,signal())).toMatchObject({status:'PASS',reason:'RECIPIENT_DURABLE_CACHE_AT_ACKNOWLEDGED_REVISION'})
 expect((await inspectLinkCache(recipient,cache,read,signal())).status).toBe('FAIL')
 expect(read).not.toHaveBeenCalled()
})
it('does not report a late source after cancellation',async()=>{
 const controller=new AbortController()
 expect((await inspectLinkCache(link,cache,async()=>{controller.abort();return data},controller.signal)).status).toBe('INCOMPLETE')
})
