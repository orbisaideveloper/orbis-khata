import {readDeviceLocalSnapshot} from '../demo/store'
import android from '../../tests/registry/android-acceptance.json'
import {afterEach,expect,it,vi} from 'vitest'
import {runControlJourneys} from './control-runner'
import {readQualityBuildInfo} from './build-info'
import registry from '../../tests/registry/native-ui-control-evidence.json'
vi.mock('./build-info',()=>({readQualityBuildInfo:vi.fn()}))
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks()})
it('rejects ordinary builds and missing native identity',async()=>{
  vi.stubEnv('VITE_KHATA_QA_CENTRE','false')
  const signal=new AbortController().signal
  expect((await runControlJourneys(signal,123)).status).toBe('NOT_RUN')
  expect(readQualityBuildInfo).not.toHaveBeenCalled()
  vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
  expect((await runControlJourneys(signal,123)).rows.every(row=>row.status==='NOT_RUN')).toBe(true)
})
it('drives all exact registered controls without real providers, storage, global refresh or physical credit',async()=>{
  vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
  vi.mocked(readQualityBuildInfo).mockResolvedValue({packageId:'com.orbisaideveloper.khata.tablettest',apiLevel:36,versionName:null,versionCode:null,manufacturer:null,model:null})
  const refresh=vi.fn()
  window.addEventListener('khata-refresh',refresh)
  const write=vi.spyOn(Storage.prototype,'setItem')
  const fetch=vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('FORBIDDEN'))
  const controller=new AbortController()
  try{
    const before=readDeviceLocalSnapshot()
    const result=await runControlJourneys(controller.signal,123)
    expect(readDeviceLocalSnapshot()).toEqual(before)
    expect(new Set(result.logical.map(r=>r.id)).size).toBe(13)
    expect(result.logical.every(r=>android.cases.some(c=>c.id===r.id)&&r.checks.length>0&&r.physical==='NOT_RUN')).toBe(true)
    expect(result.rows.map(r=>r.control)).toEqual(registry.rows.map(r=>r.control))
    expect(result.rows.filter(r=>r.status!=='PASS'||r.physical!=='NOT_RUN')).toEqual([])
    expect(result.logical.filter(r=>r.status!=='PASS')).toEqual([])
    expect(result.status).toBe('PASS')
    expect(write).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
    controller.abort()
    expect((await runControlJourneys(controller.signal,123)).status).toBe('INCOMPLETE')
  }finally{window.removeEventListener('khata-refresh',refresh)}
},12000)
