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
  expect(owned?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(25000)
  expect(owned?.aborted).toBe(true)
  expect(await result).toMatchObject({status:'BLOCKED',reason:'READ_TIMEOUT',stages:[{phase:'session',elapsedMs:0}]})
 }finally{vi.useRealTimers()}
})

it('does not certify a binding returned after the active native actor changes',async()=>{
 let actor:string|null='actor'
 const result=await inspectApprovedLink(actor,async()=>{actor=null;return [binding]},new AbortController().signal,()=>actor)
 expect(result).toMatchObject({status:'BLOCKED',reason:'ACTOR_CHANGED'})
})

it('allows a cold identity service to become ready after 20s, then verifies the same single read',async()=>{
 vi.useFakeTimers()
 try {
  const read=vi.fn(async(_actor,control)=>{
    control.phase('session')
    await new Promise(resolve=>setTimeout(resolve,24000))
    control.signal.throwIfAborted()
    control.phase('session-ready')
    control.phase('request')
    await new Promise(resolve=>setTimeout(resolve,2000))
    control.signal.throwIfAborted()
    control.phase('validated')
    return [binding]
  })
  const result=inspectApprovedLink('actor',read,new AbortController().signal)
  await vi.advanceTimersByTimeAsync(26001)
  expect(await result).toMatchObject({status:'PASS',matchedLinks:1,delivery:'NO_DELIVERY'})
  expect(read).toHaveBeenCalledOnce()
 }finally{vi.useRealTimers()}
})

it('never extends the 20s relay deadline on repeated phases',async()=>{
 vi.useFakeTimers()
 try {
  let owned:AbortSignal|undefined
  const read=vi.fn(async(_actor,control)=>{
    owned=control.signal
    control.phase('session')
    await new Promise(resolve=>setTimeout(resolve,44000))
    control.phase('session-ready')
    await new Promise(resolve=>setTimeout(resolve,19000))
    control.phase('session-ready')
    return new Promise(()=>{})
  })
  const result=inspectApprovedLink('actor',read,new AbortController().signal)
  await vi.advanceTimersByTimeAsync(63001)
  expect(owned?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1000)
  expect(owned?.aborted).toBe(true)
  expect(await result).toMatchObject({status:'BLOCKED',reason:'READ_TIMEOUT'})
  expect(read).toHaveBeenCalledOnce()
 }finally{vi.useRealTimers()}
})

it('reports the cache separately, bounds its delay and refuses to certify a changed actor',async()=>{
 vi.useFakeTimers()
 try{
  const controller=new AbortController()
  const readLocal=vi.fn((_link,_owned:AbortSignal)=>new Promise<never>(()=>{}))
  const result=inspectApprovedLink('actor',async()=>[binding],controller.signal,()=> 'actor',readLocal)
  await vi.advanceTimersByTimeAsync(8001)
  expect(await result).toMatchObject({status:'PASS',delivery:'NO_DELIVERY',localEvidence:{status:'BLOCKED',reason:'LOCAL_READBACK_UNAVAILABLE'}})
  expect(readLocal).toHaveBeenCalledOnce()
  expect(readLocal.mock.calls[0][1].aborted).toBe(true)
  let actor:string|null='actor'
  const crossed=await inspectApprovedLink(actor,async()=>[binding],controller.signal,()=>actor,async()=>{
   actor=null
   return {scope:'READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION',status:'PASS',reason:'example'}
  })
  expect(crossed).toMatchObject({status:'BLOCKED',reason:'ACTOR_CHANGED'})
 }finally{vi.useRealTimers()}
})

it('reads the independent baseline only after one accepted link and never confuses discovery with baseline or delivery',async()=>{
 const baseline=vi.fn().mockResolvedValue({status:'FAIL',reason:'MISMATCH'})
 const cache=vi.fn().mockResolvedValue({scope:'READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION',status:'BLOCKED',reason:'SERVER_DELIVERY_UNCONFIRMED'})
 const result=await inspectApprovedLink('actor',async()=>[{...binding,revision:1,acknowledged:0,resync:false}],new AbortController().signal,()=> 'actor',cache,baseline)
 expect(result).toMatchObject({status:'PASS',delivery:'PENDING_NOT_VERIFIED',accountBaseline:{status:'FAIL'}})
 expect(baseline).toHaveBeenCalledOnce();expect(cache).toHaveBeenCalledOnce()
 const denied=await inspectApprovedLink('actor',async()=>[binding,binding],new AbortController().signal,()=> 'actor',cache,baseline)
 expect(denied.status).toBe('FAIL');expect(baseline).toHaveBeenCalledOnce()
})
