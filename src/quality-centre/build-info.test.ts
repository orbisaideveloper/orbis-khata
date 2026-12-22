import {expect,it} from 'vitest'
import {describeQualityMetrics,parseQualityMetrics} from './build-info'
it('reports only known bounded metrics, keeps unsupported values null and preserves signed deltas',()=>{
 const a=parseQualityMetrics({elapsedMs:100,processCpuMs:20,processPssKiB:100,javaHeapKiB:80,thermalStatus:0,secret:'never'})
 const b=parseQualityMetrics({elapsedMs:200,processCpuMs:35,processPssKiB:90,javaHeapKiB:100,thermalStatus:99})
 expect(describeQualityMetrics(a,b)).toMatchObject({status:'OBSERVED',durationMs:100,processCpuDeltaMs:15,processPssDeltaKiB:-10,javaHeapDeltaKiB:20,after:{thermalStatus:null}})
 expect(JSON.stringify(a)).not.toContain('never')
 expect(describeQualityMetrics(null,b)).toMatchObject({status:'UNAVAILABLE',durationMs:null})
 expect(parseQualityMetrics({elapsedMs:-1,processPssKiB:'guest'})).toMatchObject({elapsedMs:null,processPssKiB:null})
})
