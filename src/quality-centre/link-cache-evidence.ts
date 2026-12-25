import { isAcceptedQaLink } from '../customer-view/relay/qa-binding'
import { difference, sameScope, validPatch, type Cache, type Dataset, type Link, type Scope } from '../customer-view/relay/model'

const result=(status:'PASS'|'FAIL'|'BLOCKED'|'INCOMPLETE',reason:string,rows?:number)=>({scope:'READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION' as const,status,reason,...(rows===undefined?{}:{rows})})
const validDataset=(data:Dataset|undefined,link:Link):data is Dataset=>!!data&&sameScope(data.scope,link)&&validPatch({reset:true,scope:data.scope,upsert:data.rows,remove:[]})

/** Compare only already-durable data. No publication, ACK, relink, or record
 * mutation happens here. Owner and recipient receipts are independent. */
export async function inspectLinkCache(link:Link,cache:Cache,source:((scope:Scope,rich:boolean)=>Promise<Dataset>)|undefined,signal:AbortSignal){
 if(signal.aborted)return result('INCOMPLETE','CANCELLED')
 if(!isAcceptedQaLink(link)||cache?.version!==1||!cache.links||typeof cache.links!=='object'||Array.isArray(cache.links))return result('FAIL','CACHE_INVALID')
 const keys=Object.keys(cache.links)
 if(keys.length===0)return result('BLOCKED','NO_LOCAL_LINK_CACHE')
 if(keys.length!==1||keys[0]!==link.id)return result('FAIL','CACHE_SCOPE_MISMATCH')
 const local=cache.links[link.id]
 if(!isAcceptedQaLink(local?.link)||local.link.id!==link.id||!sameScope(local.link,link)||local.link.outgoing!==link.outgoing||local.link.recipient!==link.recipient)return result('FAIL','CACHE_SCOPE_MISMATCH')
 if(link.revision===0||link.resync||link.revision!==link.acknowledged)return result('BLOCKED','SERVER_DELIVERY_UNCONFIRMED')
 if(link.outgoing){
  if(local.publishedRevision!==link.revision||!local.published)return result('BLOCKED','CURRENT_PUBLISHED_CACHE_UNAVAILABLE')
  if(!validDataset(local.published,link))return result('FAIL','PUBLISHED_CACHE_INVALID')
  if(!source)return result('BLOCKED','READ_ONLY_SOURCE_UNAVAILABLE')
  const {module,company,party,companyName,partyName}=link
  const current=await source({module,company,party,companyName,partyName},link.detailVersion===2)
  if(signal.aborted)return result('INCOMPLETE','CANCELLED')
  if(!validDataset(current,link))return result('FAIL','SOURCE_SCOPE_INVALID')
  if(difference(current,local.published)!==null)return result('BLOCKED','CURRENT_SOURCE_CHANGED_OR_RICH_BASELINE_DIFFERS')
  return result('PASS','OWNER_SOURCE_MATCHES_ACKNOWLEDGED_PUBLISHED_CACHE',current.rows.length)
 }
 if(local.revision!==link.revision||!local.dataset)return result('BLOCKED','CURRENT_RECEIVED_CACHE_UNAVAILABLE')
 if(!validDataset(local.dataset,link))return result('FAIL','RECEIVED_CACHE_INVALID')
 return result('PASS','RECIPIENT_DURABLE_CACHE_AT_ACKNOWLEDGED_REVISION',local.dataset.rows.length)
}
