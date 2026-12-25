import { sameScope, type Cache, type Dataset, type Envelope, type Link, type RelayCommand } from '../customer-view/relay/model'
import { exchange, type RelayPorts } from '../customer-view/relay/sync'

export type SyntheticCheck = { field: string; expected: string; actual: string }

// Keep the fixture port promise-based, including errors thrown by synchronous cloning.
function settleFixture<T>(action:()=>T):Promise<T> {
  try { return Promise.resolve(action()) }
  catch(error) { return Promise.reject(error) }
}

function archivePort() {
  let disk: Cache = { version: 1, links: {} }
  return {
    read: () => settleFixture(() => structuredClone(disk)),
    save: (next: Cache) => settleFixture(() => { disk = structuredClone(next) }),
    current: () => structuredClone(disk),
  }
}

async function rejectedAs(action: () => Promise<unknown>, code: string, signal?: AbortSignal) {
  try { await action(); return 'UNEXPECTED_SUCCESS' }
  catch (error) {
    signal?.throwIfAborted()
    return error instanceof Error && error.message === code ? code : 'UNEXPECTED_ERROR'
  }
}

/** Drives the real statement-exchange logic with two fresh memory caches and an
 * in-process mailbox. No fetch, credential, real device storage or tenant. */
export async function exerciseSyntheticReconnect(dataset: Dataset, signal?: AbortSignal, expectedBalance = '9800'): Promise<SyntheticCheck[]> {
  const id = '11111111-1111-4111-8111-111111111117'
  const link: Link = { ...dataset.scope, id, recipient: 'ORB-U-ABCDEFGH', status: 'accepted',
    outgoing: true, revision: 0, acknowledged: 0, resync: true, detailVersion: 2 }
  let enabled = false, mailbox: Envelope | null = null, publishes = 0, acknowledgements = 0
  let failReceiptStore = false, failAck = false
  const ownerDisk = archivePort(), recipientDisk = archivePort()
  function requestFor(outgoing: boolean): RelayPorts['request'] {
    return async <T,>(command: RelayCommand) => {
      signal?.throwIfAborted()
      if (!enabled) throw new Error('FIXTURE_OFFLINE')
      if (command.action === 'list') return [{ ...link, outgoing }] as T
      if (command.id !== id) throw new Error('FIXTURE_WRONG_LINK')
      if (outgoing && command.action === 'publish') {
        if (mailbox || command.base !== link.revision || !sameScope(command.patch.scope, link)) throw new Error('FIXTURE_BAD_PUBLISH')
        mailbox = { revision: ++link.revision, base: command.base, patch: structuredClone(command.patch) }
        link.resync = false
        publishes++
        return { revision: link.revision } as T
      }
      if (!outgoing && command.action === 'pull') return structuredClone(mailbox) as T
      if (!outgoing && command.action === 'ack' && command.revision === link.revision) {
        if (failAck) throw new Error('FIXTURE_ACK_OFFLINE')
        link.acknowledged = command.revision
        mailbox = null
        acknowledgements++
        return { saved: true } as T
      }
      throw new Error('FIXTURE_UNEXPECTED_ACTION')
    }
  }
  const sender: RelayPorts = {
    read: ownerDisk.read, save: ownerDisk.save, request: requestFor(true),
    source: async () => dataset, active: () => !signal?.aborted,
  }
  const receiver: RelayPorts = {
    read: recipientDisk.read, request: requestFor(false), source: async () => { throw new Error('FIXTURE_WRONG_SOURCE') },
    active: () => !signal?.aborted,
    save: async cache => {
      if (failReceiptStore && cache.links[id]?.dataset) throw new Error('FIXTURE_STORE_FAILED')
      await recipientDisk.save(cache)
    },
  }
  const offline = await rejectedAs(() => exchange(sender), 'FIXTURE_OFFLINE', signal)
  const countBeforeReconnect = publishes
  enabled = true
  await exchange(sender)
  failReceiptStore = true
  const saveFailed = await rejectedAs(() => exchange(receiver), 'FIXTURE_STORE_FAILED', signal)
  const ackBeforeDurable = acknowledgements
  failReceiptStore = false
  failAck = true
  const lostAck = await rejectedAs(() => exchange(receiver), 'FIXTURE_ACK_OFFLINE', signal)
  const retained = recipientDisk.current().links[id]?.dataset?.rows.length ?? 0
  failAck = false
  await exchange(receiver)
  await exchange(receiver)
  const rows = recipientDisk.current().links[id]?.dataset?.rows ?? []
  return [
    { field: 'disconnected delivery', expected: 'FIXTURE_OFFLINE', actual: offline },
    { field: 'publishes before reconnect', expected: '0', actual: String(countBeforeReconnect) },
    { field: 'recipient store failure', expected: 'FIXTURE_STORE_FAILED', actual: saveFailed },
    { field: 'ACK before durable save', expected: '0', actual: String(ackBeforeDurable) },
    { field: 'ACK loss', expected: 'FIXTURE_ACK_OFFLINE', actual: lostAck },
    { field: 'saved rows while ACK unavailable', expected: '2', actual: String(retained) },
    { field: 'publishes after retry', expected: '1', actual: String(publishes) },
    { field: 'acknowledgements after retry', expected: '1', actual: String(acknowledgements) },
    { field: 'final distinct rows', expected: '2', actual: String(new Set(rows.map(row => row.id)).size) },
    { field: 'recipient balance paise', expected: expectedBalance, actual: String(rows.reduce((total, row) => total + BigInt(row.amount), 0n)) },
  ]
}
