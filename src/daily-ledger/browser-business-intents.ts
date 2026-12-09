import { validId } from './journal'
import { validateBusinessIntent, type BusinessIntent, type BusinessIntents } from './business-intent'

const storage = 'business-intent'
type Sealed = { id: string; key: CryptoKey; iv: ArrayBuffer; data: ArrayBuffer }

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      const error = request.error
      reject(error instanceof Error ? error : new Error('DAILY_BUSINESS_INTENT_STORAGE', { cause: error }))
    }
  })
}

export function browserBusinessIntents(owner: string): BusinessIntents {
  const aad = new TextEncoder().encode('orbis:daily-ledger:business-intent:v1:' + owner)
  async function withDatabase<T>(work: (db: IDBDatabase) => Promise<T>) {
    if (!validId(owner)) throw new Error('DAILY_SCOPE_INVALID')
    const open = indexedDB.open('orbis-daily-ledger-recovery-v1', 1)
    open.onupgradeneeded = () => open.result.createObjectStore(storage)
    const db = await result(open)
    try { return await work(db) } finally { db.close() }
  }
  function update(db: IDBDatabase, change: (store: IDBObjectStore, row?: Sealed) => boolean) {
    const tx = db.transaction(storage, 'readwrite', { durability: 'strict' })
    const store = tx.objectStore(storage)
    return new Promise<boolean>((resolve, reject) => {
      let changed = false
      tx.oncomplete = () => resolve(changed)
      tx.onabort = () => reject(tx.error ?? new Error('DAILY_BUSINESS_INTENT_STORAGE'))
      const read = store.get(owner)
      read.onsuccess = () => { changed = change(store, read.result as Sealed | undefined) }
    })
  }
  return {
    read: () => withDatabase(async db => {
      const row = await result(db.transaction(storage).objectStore(storage).get(owner)) as Sealed | undefined
      if (!row) return undefined
      const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: aad }, row.key, row.data)
      const intent = validateBusinessIntent(JSON.parse(new TextDecoder().decode(bytes)) as BusinessIntent)
      if (intent.command.id !== row.id) throw new Error('DAILY_BUSINESS_INTENT_INVALID')
      return intent
    }),
    async stage(intent) {
      const canonical = validateBusinessIntent(intent)
      const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256}, false, ['encrypt', 'decrypt'])
      const iv = crypto.getRandomValues(new Uint8Array(12)).buffer
      const data = await crypto.subtle.encrypt({ name:'AES-GCM', iv, additionalData: aad }, key,
        new TextEncoder().encode(JSON.stringify(canonical)))
      return withDatabase(db => update(db, (store, existing) => {
        if (existing) return false
        store.add({ id: canonical.command.id, key, iv, data } satisfies Sealed, owner)
        return true
      }))
    },
    async clear(id) {
      await withDatabase(db => update(db, (store, existing) => {
        if (existing?.id !== id) return false
        store.delete(owner)
        return true
      }))
    },
  }
}
