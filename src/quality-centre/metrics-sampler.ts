import { describeQualityMetrics,readQualityMetrics,type ProcessMetrics } from './build-info'

/** Only observed snapshots: no continuous peak, GPU-memory or leak-freedom verdict. */
export function summarizeSamples(samples:readonly ProcessMetrics[],before:ProcessMetrics|null,after:ProcessMetrics|null){
 const observed=[...(before?[before]:[]),...samples,...(after?[after]:[])]
 const peak=(key:'processPssKiB'|'javaHeapKiB'|'thermalStatus')=>{
  const values=observed.map(row=>row[key]).filter((n):n is number=>typeof n==='number')
  return values.length?Math.max(...values):null
 }
 return {...describeQualityMetrics(before,after),sampleCount:observed.length,sampling:'BOUNDED_PERIODIC_PROCESS_SNAPSHOTS',
  observedPeakPssKiB:peak('processPssKiB'),observedPeakJavaHeapKiB:peak('javaHeapKiB'),observedMaxThermal:peak('thermalStatus'),
  lowMemoryObserved:observed.some(s=>s.lowMemory===true),limitation:'Observed sampled process RAM only, not true hardware peak, leak freedom, GPU memory or sustained load.'}
}
export function startQualitySampling(read:()=>Promise<ProcessMetrics|null>=readQualityMetrics,interval=2000,maxSamples=12){
 const samples:ProcessMetrics[]=[]
 let active=true,timer:ReturnType<typeof setTimeout>|undefined,pending:Promise<unknown>|undefined,attempts=0
 const safeRead=async()=>{
  let timeout:ReturnType<typeof setTimeout>|undefined
  try{return await Promise.race([Promise.resolve().then(read).catch(()=>null),new Promise<null>(resolve=>{timeout=setTimeout(()=>resolve(null),3000)})])}
  finally{if(timeout)clearTimeout(timeout)}
 }
 const baseline=safeRead()
 const schedule=()=>{
  if(!active||attempts>=maxSamples)return
  timer=setTimeout(()=>{
   if(!active)return
   attempts++
   pending=safeRead().then(row=>{
    if(active&&row){samples.push(row)}
    schedule()
   })
  },interval)
 }
 void baseline.then(schedule)
 let final:Promise<ReturnType<typeof summarizeSamples>>|undefined
 const stop=()=>{active=false;if(timer)clearTimeout(timer)}
 return {stop,finish:()=>final??=(async()=>{stop();await pending;return summarizeSamples(samples,await baseline,await safeRead())})()}
}
