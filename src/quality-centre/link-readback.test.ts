import {expect,it,vi} from 'vitest'
import {inspectApprovedLink} from './link-readback'
const binding={id:'12345678-1234-4234-8234-123456789abc',module:'lottery',company:'12345678-1234-4234-8234-123456789abd',party:'12345678-1234-4234-8234-123456789abe',companyName:'private fixture',partyName:'private fixture',recipient:'ORB-U-ABCDEFGH',status:'accepted',outgoing:true,revision:0,acknowledged:0,resync:true}
it('checks only the approved discovery and never treats an unobserved delivery as success',async()=>{
 const read=vi.fn().mockResolvedValue([binding])
 const result=await inspectApprovedLink('actor',read,new AbortController().signal)
 expect(result).toMatchObject({status:'PASS',matchedLinks:1,delivery:'NO_DELIVERY'})
 expect(read).toHaveBeenCalledOnce()
 expect(JSON.stringify(result)).not.toContain(binding.id)
 expect(JSON.stringify(result)).not.toContain('private fixture')
 expect((await inspectApprovedLink(null,read,new AbortController().signal)).status).toBe('BLOCKED')
 expect(read).toHaveBeenCalledOnce()
 read.mockResolvedValue([binding,binding])
 expect((await inspectApprovedLink('actor',read,new AbortController().signal)).status).toBe('FAIL')
})
it('cancels or bounds a stalled discovery without publishing or reporting success',async()=>{
 vi.useFakeTimers()
 try{
  const read=vi.fn(()=>new Promise(()=>{}))
  const timed=inspectApprovedLink('actor',read,new AbortController().signal)
  await vi.advanceTimersByTimeAsync(20001)
  expect(await timed).toMatchObject({status:'BLOCKED',reason:'READ_TIMEOUT'})
  const control=new AbortController()
  const stopped=inspectApprovedLink('actor',read,control.signal)
  control.abort()
  expect(await stopped).toMatchObject({status:'INCOMPLETE',reason:'CANCELLED'})
 }finally{vi.useRealTimers()}
})

it('records only bounded phase timing and aborts the owned read on timeout',async()=>{
 vi.useFakeTimers()
 try{
  let owned:AbortSignal|undefined
  const result=inspectApprovedLink('actor',(_actor,control)=>{owned=control.signal;control.phase('session');return new Promise(()=>{})},new AbortController().signal)
  await vi.advanceTimersByTimeAsync(20001)
  expect(owned?.aborted).toBe(true)
  expect(await result).toMatchObject({status:'BLOCKED',reason:'READ_TIMEOUT',stages:[{phase:'session',elapsedMs:0}]})
 }finally{vi.useRealTimers()}
})

it('does not certify a binding returned after the active native actor changes',async()=>{
 let actor:string|null='actor'
 const result=await inspectApprovedLink(actor,async()=>{actor=null;return [binding]},new AbortController().signal,()=>actor)
 expect(result).toMatchObject({status:'BLOCKED',reason:'ACTOR_CHANGED'})
})
