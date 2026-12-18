import { applyEnvelope, difference, relayCommand, sameScope, type Cache, type Dataset, type Envelope, type Link, type LocalLink, type RelayCommand, type Scope } from './model'
import type { RelayStage } from './status'
type SetStage = (stage: RelayStage) => void
export type RelayPorts = { read(): Promise<Cache>; save(cache: Cache): Promise<void>; request<T>(command: RelayCommand): Promise<T>; source(scope: Scope, rich?: boolean): Promise<Dataset>; active(): boolean; issue?(id: string, stage: RelayStage): void }
/** One serial exchange: durable save precedes ACK; failures leave server delivery intact. */
export async function exchange(ports: RelayPorts): Promise<Cache> {
  const cache = await ports.read()
  const original=JSON.stringify(cache)
  const links = await ports.request<Link[]>({ action:'list' })
  if (!Array.isArray(links) || links.length>200) throw new Error('SHARE_LIST_INVALID')
  for (const link of links) {
    if (!ports.active()) throw new Error('SHARE_ACTOR_CHANGED')
    const prior = cache.links[link.id]
    if (prior && !sameScope(prior.link,link)) throw new Error('SHARE_SCOPE_CHANGED')
    cache.links[link.id] = { ...prior, link, revision: prior?.revision??0 }
  }
  // Links absent from an authoritative response are no longer accessible.
  const visible = new Set(links.map(link=>link.id))
  for (const id of Object.keys(cache.links)) if(!visible.has(id)) delete cache.links[id]
  if(JSON.stringify(cache)!==original) await ports.save(cache)
  // Deliberately serial: bounds server load and orders save/ack/publish per link.
  let failure: unknown
  await links.reduce(async (previous,link) => {
    await previous
    let stage: RelayStage = link.outgoing ? 'source' : 'pull'
    try { await exchangeLink(ports,cache,link,next => {stage = next}) }
    catch(error) {
      if (ports.active()) ports.issue?.(link.id,stage)
      failure ??= error
    }
  },Promise.resolve())
  if(failure) throw failure
  return cache
}
async function exchangeLink(ports: RelayPorts, cache: Cache, link: Link,stage: SetStage) {
  if (!ports.active()) throw new Error('SHARE_ACTOR_CHANGED')
  if (link.status!=='accepted') {
    if (link.status==='revoked') { delete cache.links[link.id].dataset; delete cache.links[link.id].published; stage('save'); await ports.save(cache) }
    return
  }
  if (link.outgoing) return publish(ports,cache,link,stage)
  return receive(ports,cache,link,stage)
}
function needsRichBaseline(link: Link, alreadyRequested: boolean | undefined, rows: Dataset['rows']) {
  return link.module === 'lottery' && link.detailVersion === 2 && !alreadyRequested &&
    rows.some(row => row.kind !== 'opening') && !rows.some(row => row.lotteryDetail)
}
async function saveRichReset(ports: RelayPorts, cache: Cache, id: string, local: LocalLink, stage: SetStage) {
  cache.links[id] = { ...local, requestedRichReset:true }
  stage('save')
  await ports.save(cache)
  if (!ports.active()) throw new Error('SHARE_ACTOR_CHANGED')
  await ports.request({action:'resync',id})
}
async function receive(ports: RelayPorts,cache: Cache,link: Link,stage: SetStage) {
  const local = cache.links[link.id]
  if (!local.dataset && link.acknowledged>0 && !link.resync) { await ports.request({action:'resync',id:link.id}); return }
  if(local.dataset && local.revision>=link.revision && link.acknowledged>=local.revision && !link.resync) {
    // An upgraded recipient with a v1 copy may have ACKed a stripped envelope.
    // Request at most one rich baseline per durable link; older senders may still provide only v1.
    if (needsRichBaseline(link, local.requestedRichReset, local.dataset.rows)) {
      await saveRichReset(ports,cache,link.id,local,stage)
    }
    return
  }
  const envelope = await ports.request<Envelope|null>({action:'pull',id:link.id,...(link.detailVersion===2 ? {detailVersion:2 as const} : {})})
  if (!envelope) return
  try { cache.links[link.id] = applyEnvelope(local,envelope) }
  catch(error) { if(error instanceof Error && error.message==='SHARE_RESYNC_REQUIRED') { await ports.request({action:'resync',id:link.id}); return } throw error }
  if(cache.links[link.id]!==local) { stage('save'); await ports.save(cache) }
  if (!ports.active()) throw new Error('SHARE_ACTOR_CHANGED')
  stage('ack')
  await ports.request({action:'ack',id:link.id,revision:envelope.revision})
}
async function publish(ports: RelayPorts,cache: Cache,link: Link,stage: SetStage) {
  if (link.revision!==link.acknowledged && !link.resync) return // Never overwrite an unreceived delta.
  const local = cache.links[link.id]
  // A Link also carries routing/status fields. The snapshot contract accepts only the ledger scope.
  const { module, company, party, companyName, partyName } = link
  const scope: Scope = { module, company, party, companyName, partyName }
  let next = await (link.detailVersion===2 ? ports.source(scope,true) : ports.source(scope)).catch((error: unknown) => {
    if (error instanceof Error && error.message === 'SHARE_LOCAL_LIMIT') stage('limit')
    throw error
  })
  if (!sameScope(next.scope,link)) throw new Error('SHARE_SCOPE_CHANGED')
  // An empty first Lottery snapshot would occupy the only unacknowledged slot.
  // Still deliver an empty reset for a previously published account (e.g. all rows corrected away).
  if (link.module === 'lottery' && link.revision === 0 && next.rows.length === 0) return
  const previous = !link.resync && local.publishedRevision===link.revision ? local.published : undefined
  let patch = difference(next,previous)
  if(!patch) return
  let command = {action:'publish',id:link.id,base:link.revision,patch} as const
  if (!relayCommand(command) && next.rows.some(row=>row.lotteryDetail)) {
    next = {scope:next.scope,rows:next.rows.map(({lotteryDetail,...row})=>row)}
    patch = difference(next,previous)
    if(!patch) return
    command = {action:'publish',id:link.id,base:link.revision,patch}
  }
  if (!relayCommand(command)) { stage('limit'); throw new Error('SHARE_PAYLOAD_LIMIT') }
  stage('publish')
  // Only a confirmed server revision is recorded as published.
  const result = await ports.request<{revision:number}>(command)
  if (!ports.active()) throw new Error('SHARE_ACTOR_CHANGED')
  cache.links[link.id]={...local,published:next,publishedRevision:result.revision}
  stage('save'); await ports.save(cache)
}
