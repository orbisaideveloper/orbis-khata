import { expect, it } from 'vitest'
import { nextFixtureSeed, reserveFixtureSeed, readFixtureHistory, resetFixtureHistory, saveFixtureRun } from './fixture-history'
import { runKhataFullSynthetic } from './khata-full-synthetic'

function port() {
  const rows = new Map<string, string>([['live-key', 'keep']])
  return { rows, getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => { rows.set(key, value) }, removeItem: (key: string) => { rows.delete(key) } }
}

it('retains the earlier test build and stored rows across runner restarts without changing unrelated storage', async () => {
  const p = port()
  const first = await runKhataFullSynthetic(undefined, undefined, 21)
  const booked = { build: 'build-1', seed: 21, expected: JSON.stringify(first.results), records: first.records }
  saveFixtureRun(p, [], booked)
  const old = readFixtureHistory(p)
  expect(old).toEqual([booked])
  expect(nextFixtureSeed(old)).toBe(22)
  saveFixtureRun(p, old, { ...booked, build: 'build-2', seed: 22 })
  expect(readFixtureHistory(p).map(row => row.build)).toEqual(['build-1', 'build-2'])
  expect(() => saveFixtureRun(p, old, { ...booked, seed: 22 })).toThrow()
  resetFixtureHistory(p)
  expect([...p.rows]).toEqual([['live-key', 'keep']])
})

it('preserves an unreadable archive until explicitly reset; never silently substitutes a blank book', async () => {
  const p = port()
  const run = await runKhataFullSynthetic()
  saveFixtureRun(p, [], { seed: 0, build: 'test', expected: JSON.stringify(run.results), records: run.records })
  const key = [...p.rows.keys()].find(key => key !== 'live-key')!
  p.rows.set(key, '{"schema":77,"runs":[]}')
  expect(() => readFixtureHistory(p)).toThrow()
  expect(p.rows.get(key)).toContain('77')
})


it('does not reuse values when a prior attempt was cancelled before saving records', () => {
  const p = port()
  const first = reserveFixtureSeed(p, [])
  const second = reserveFixtureSeed(p, [])
  expect(second).toBeGreaterThan(first)
  expect(readFixtureHistory(p)).toEqual([])
  resetFixtureHistory(p)
  expect([...p.rows]).toEqual([['live-key', 'keep']])
})

it('retains optional advanced evidence without requiring it on old fixture histories',()=>{
 const port=memoryStorageForAdvanced()
 const old={seed:1,build:'old',records:{book:{entries:[{},{}],parties:[],balances:{},ledger_balances:{},count:2,as_of:'2026-10-30'},daily:[{},{},{},{},{},{},{}]} as never,expected:'[]'}
 saveFixtureRun(port,[],old)
 const advanced={...old,seed:2,build:'new',advancedExpected:'[{"id":"oracle","verdict":"PASS"}]'}
 saveFixtureRun(port,[old],advanced)
 expect(readFixtureHistory(port)).toEqual([old,advanced])
})
function memoryStorageForAdvanced(){
 const map=new Map<string,string>()
 return {getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value)},removeItem:(key:string)=>{map.delete(key)}}
}

it('retains a v2 oracle receipt without changing a historical v1 receipt',()=>{
 const port=memoryStorageForAdvanced()
 const old={seed:1,build:'old',records:{book:{entries:[{},{}]},daily:[{},{},{},{},{},{},{}]} as never,expected:'[]',advancedExpected:'[]'}
 saveFixtureRun(port,[],old)
 saveFixtureRun(port,[old],{...old,seed:2,advancedVersion:2})
 expect(readFixtureHistory(port)).toEqual([old,{...old,seed:2,advancedVersion:2}])
})
