import {expect,it} from 'vitest'
import {advancedOracleCatalogue,oracleSamples,runAdvancedOracle} from './advanced-oracle'
it('runs the complete explicitly registered product oracles with varied reproducible inputs',async()=>{
 expect(oracleSamples(17)).toEqual(oracleSamples(17))
 expect(oracleSamples(17)).not.toEqual(oracleSamples(18))
 for(const seed of [0,1,17,1669,9999]){
  const rows=await runAdvancedOracle(seed)
  expect(rows.map(row=>row.id)).toEqual(advancedOracleCatalogue.map(row=>row.id))
  expect(rows.filter(row=>row.verdict!=='PASS')).toEqual([])
  expect(rows.every(row=>row.checks.length>0)).toBe(true)
 }
})
it('does not fabricate execution when cancelled',async()=>{
 const controller=new AbortController();controller.abort()
 expect((await runAdvancedOracle(5,controller.signal)).every(row=>row.verdict==='NOT_RUN'&&row.checks.length===0)).toBe(true)
})
it('preserves the exact legacy CP23 eight-oracle replay independently of new controls',async()=>{
 const old=await runAdvancedOracle(1669,undefined,1),current=await runAdvancedOracle(1669)
 const stable=(rows:typeof old)=>rows.map(({id,verdict,checks})=>({id,verdict,checks}))
 expect(old).toHaveLength(8)
 expect(current).toHaveLength(13)
 expect(stable(current.slice(0,8))).toEqual(stable(old))
 expect(current.slice(8).every(row=>row.verdict==='PASS')).toBe(true)
})
