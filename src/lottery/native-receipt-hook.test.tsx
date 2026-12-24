import {act,renderHook,waitFor} from '@testing-library/react'
import {expect,it,vi} from 'vitest'
import {useNativeReceiptWorking,type ReceiptWorkingPort} from './use-native-receipt-working'
import {blankReceiptDraft} from './SellerReceipt'
import type {ReceiptWorkingEntry} from './receipt-working'
it('retains failed local input, blocks navigation, and retries identical draft storage before Save',async()=>{
 let rows:ReceiptWorkingEntry[]=[]
 const read=vi.fn(async()=>rows).mockRejectedValueOnce(new Error('read failed'))
 const write=vi.fn(async(_actor,_org,_day,entry:ReceiptWorkingEntry)=>{rows=[entry]}).mockRejectedValueOnce(new Error('storage failed'))
 const port:ReceiptWorkingPort={read,write}
 const {result}=renderHook(()=>useNativeReceiptWorking('owner','org','2026-12-24',true,['seller'],port))
 await waitFor(()=>expect(result.current.loadError).toBe(true))
 expect(result.current.ready).toBe(false)
 await expect(result.current.prepare('seller')).rejects.toThrow('SELLER_RECEIPT_WORKING_NOT_READY')
 act(()=>result.current.reload())
 await waitFor(()=>expect(result.current.ready).toBe(true))
 await expect(result.current.prepare('seller')).rejects.toThrow('SELLER_RECEIPT_WORKING_MISSING')
 const draft={...blankReceiptDraft,amounts:{...blankReceiptDraft.amounts,cashPaise:'5'}}
 act(()=>result.current.change('seller',draft))
 await waitFor(()=>expect(result.current.storageError).toBe(true))
 expect(result.current.get('seller')).toEqual(draft)
 expect(await result.current.flush()).toBe(false)
 let id:string|undefined
 await act(async()=>{id=await result.current.prepare('seller')})
 expect(id).toBe(rows[0].operationId)
 expect(write.mock.calls[0][3]).toEqual(write.mock.calls[1][3])
 expect(await result.current.flush()).toBe(true)
 rows=[]
 await expect(result.current.prepare('seller')).rejects.toThrow('SELLER_RECEIPT_ALREADY_SAVED_REVIEW')
 act(()=>result.current.clear('seller'))
 expect(result.current.get('seller')).toBeUndefined()
})
it('does not persist or dispatch native receipt operations on a disabled non-native path',async()=>{
 const {result}=renderHook(()=>useNativeReceiptWorking('owner','org','2026-12-24',false,[]))
 expect(result.current.enabled).toBe(false)
 expect(result.current.ready).toBe(true)
 act(()=>result.current.change('seller',blankReceiptDraft))
 expect(result.current.get('seller')).toBeUndefined()
 expect(await result.current.prepare('seller')).toBeUndefined()
 expect(await result.current.flush()).toBe(true)
})
