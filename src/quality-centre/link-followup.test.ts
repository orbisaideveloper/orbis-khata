import {expect,it} from 'vitest'
import {runLinkFollowup} from './link-followup'

it.each([1,1676])('runs the five linked fixture paths with seed %i and no physical certification',async seed=>{
 const result=await runLinkFollowup(seed,new AbortController().signal)
 expect(result).toHaveLength(5)
 expect(new Set(result.map(r=>r.id)).size).toBe(5)
 expect(result.filter(r=>r.status!=='PASS')).toEqual([])
 expect(result.every(r=>r.physical==='NOT_RUN'&&r.checks.length>0)).toBe(true)
})
it('reports cancellation with no success',async()=>{
 const controller=new AbortController();controller.abort()
 const result=await runLinkFollowup(1,controller.signal)
 expect(result.every(r=>r.status==='INCOMPLETE')).toBe(true)
})
