import {expect,it} from 'vitest'
import {nativeFailure,nativeTrace} from './native-diagnostics'
it('never includes unconstrained provider strings in evidence',()=>{
 const privateText='provider failure: private-token=abc'
 const result=nativeFailure(new Error(privateText),'source-open')
 expect(result.reason).toBe('NATIVE_PROVIDER_FAILURE')
 expect(JSON.stringify(result)).not.toContain(privateText)
 expect(nativeFailure(new Error('NATIVE_QA_CONNECTION_CONFLICT'),'source-open').reason).toBe('NATIVE_QA_CONNECTION_CONFLICT')
})
it('records ordered bounded phase timings',()=>{
 let now=0
 const trace=nativeTrace(()=>now)
 now=9;trace.step('hardware')
 now=12;trace.step('source-open')
 expect(trace.snapshot()).toEqual([{phase:'package',durationMs:9},{phase:'hardware',durationMs:3},{phase:'source-open',durationMs:0}])
})

it('classifies cancellation separately without exposing abort text',()=>{
 const error=new Error('private abort detail',{cause:'private cause'})
 error.name='AbortError'
 const result=nativeFailure(error,'source-open')
 expect(result.reason).toBe('QA_CANCELLED')
 expect(JSON.stringify(result)).not.toContain('private abort detail')
})
