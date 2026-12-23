import { Capacitor, registerPlugin } from '@capacitor/core'

const qaPackageId = 'com.orbisaideveloper.khata.tablettest'
const bridge = registerPlugin<{ qualityCentreBuildInfo(): Promise<unknown>;qualityCentreMetrics():Promise<unknown> }>('OrbisKhataOfflineBridge')
const safeText=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=80&&!/[\u0000-\u001f\u007f]/u.test(v)?v:null
const int=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null

export async function readQualityBuildInfo() {
  if (Capacitor.getPlatform() !== 'android') return null
  let timer:ReturnType<typeof setTimeout>|undefined
  try {
    const info = await Promise.race([bridge.qualityCentreBuildInfo(),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),3000)})])
    if (!info || typeof info !== 'object' || !('packageId' in info) || info.packageId !== qaPackageId ||
        !('apiLevel' in info) || typeof info.apiLevel !== 'number' || !Number.isSafeInteger(info.apiLevel) || info.apiLevel < 1) return null
    const fields=info as Record<string,unknown>
    return { packageId: qaPackageId, apiLevel: info.apiLevel,versionName:safeText(fields.versionName),versionCode:int(fields.versionCode),
      manufacturer:safeText(fields.manufacturer),model:safeText(fields.model) }
  } catch {
    return null
  } finally { if(timer)clearTimeout(timer) }
}

export type ProcessMetrics = {elapsedMs:number|null;processCpuMs:number|null;processPssKiB:number|null;javaHeapKiB:number|null;systemAvailableKiB:number|null;thermalStatus:number|null;lowMemory:boolean|null}
export function parseQualityMetrics(value:unknown):ProcessMetrics|null {
  if(!value||typeof value!=='object')return null
  const fields=value as Record<string,unknown>
  const thermal=int(fields.thermalStatus)
  return {elapsedMs:int(fields.elapsedMs),processCpuMs:int(fields.processCpuMs),processPssKiB:int(fields.processPssKiB),
    javaHeapKiB:int(fields.javaHeapKiB),systemAvailableKiB:int(fields.systemAvailableKiB),
    thermalStatus:thermal!==null&&thermal<=6?thermal:null,lowMemory:typeof fields.lowMemory==='boolean'?fields.lowMemory:null}
}
export async function readQualityMetrics():Promise<ProcessMetrics|null>{
  if(Capacitor.getPlatform()!=='android')return null
  let timer:ReturnType<typeof setTimeout>|undefined
  try{return parseQualityMetrics(await Promise.race([bridge.qualityCentreMetrics(),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),3000)})]))}catch{return null}finally{if(timer)clearTimeout(timer)}
}
export function describeQualityMetrics(before:ProcessMetrics|null,after:ProcessMetrics|null){
  const delta=(a:number|null|undefined,b:number|null|undefined)=>typeof a==='number'&&typeof b==='number'?b-a:null
  const elapsed=delta(before?.elapsedMs,after?.elapsedMs),cpu=delta(before?.processCpuMs,after?.processCpuMs)
  return {status:before&&after?'OBSERVED':'UNAVAILABLE',before,after,
    processCpuDeltaMs:cpu!==null&&cpu>=0?cpu:null,durationMs:elapsed!==null&&elapsed>=0?elapsed:null,
    processPssDeltaKiB:delta(before?.processPssKiB,after?.processPssKiB),javaHeapDeltaKiB:delta(before?.javaHeapKiB,after?.javaHeapKiB),
    limitation:'Process-wide snapshots only; not peak RAM, GPU use, leak freedom, sustained load or display timing.'}
}
