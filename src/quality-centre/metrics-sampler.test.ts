import {expect,it,vi} from 'vitest'
import {startQualitySampling,summarizeSamples} from './metrics-sampler'
const snap=(n:number)=>({elapsedMs:n,processCpuMs:n,processPssKiB:n,javaHeapKiB:n,thermalStatus:0,lowMemory:false,systemAvailableKiB:100})
it('separates observed peak from final snapshot and never invents unavailable metrics',()=>{
 expect(summarizeSamples([snap(15)],snap(10),snap(12))).toMatchObject({sampleCount:3,observedPeakPssKiB:15,after:{processPssKiB:12}})
 expect(summarizeSamples([],null,null)).toMatchObject({sampleCount:0,observedPeakPssKiB:null})
})
it('bounds sampling, clears pending timers, and returns one final receipt',async()=>{
 vi.useFakeTimers()
 try{
  let count=0
  const sampler=startQualitySampling(async()=>snap(++count),10,2)
  await vi.advanceTimersByTimeAsync(100)
  const a=await sampler.finish(),b=await sampler.finish()
  expect(a).toEqual(b);expect(count).toBe(4);expect(a.sampleCount).toBe(4)
  await vi.advanceTimersByTimeAsync(500);expect(count).toBe(4)
 }finally{vi.useRealTimers()}
})

it('bounded sampler finishes even when the reader never resolves',async()=>{
 vi.useFakeTimers()
 try{
  const sampler=startQualitySampling(()=>new Promise(()=>{}))
  const done=sampler.finish()
  await vi.advanceTimersByTimeAsync(6001)
  expect(await done).toMatchObject({sampleCount:0,status:'UNAVAILABLE'})
 }finally{vi.useRealTimers()}
})
