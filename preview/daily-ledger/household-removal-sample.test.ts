import {describe,expect,it} from 'vitest'
import {post,summarize,type Command} from '../../src/daily-ledger/journal'
import {householdView} from '../../src/daily-ledger/household'
import {budgets,householdBudgetNote} from '../../src/daily-ledger/budget'
import {createSampleHouseholdRemovalLedger,projectSampleHouseholdRemoval} from './household-removal-sample'
const day='2026-12-15'
const header=(n:number)=>({version:1 as const,id:'01234567-1234-4567-8910-'+String(n).padStart(12,'0'),date:day,note:''})
const opening=post({...header(1),kind:'opening',wallet:'cash',amountMinor:'100000'})
const extra=post({...header(2),kind:'expense',wallet:'cash',category:'food',amountMinor:'15000'})
const power=post({...header(3),kind:'bill',billType:'electricity',category:'monthlyBillBudget',dueDate:day,amountMinor:'80000'})
const paid=post({...header(4),kind:'billPay',obligationId:power.command.id,wallet:'cash',amountMinor:'30000'},power)
const emi=post({...header(5),kind:'bill',billType:'emi',category:'monthlyBillBudget',dueDate:day,amountMinor:'20000'})
const fee=post({...header(6),kind:'bill',billType:'school',category:'education',dueDate:day,amountMinor:'30000'})
const allocated=post({...header(7),kind:'budget',category:'monthlyBillBudget',amountMinor:'90000'})
const entries=[allocated,fee,emi,paid,power,extra,opening]
describe('isolated category removal',()=>{
  it('removes bill, actual payment, allocation and their effects, not EMI, school or Food',()=>{
    const sample=createSampleHouseholdRemovalLedger(entries)
    expect(summarize(sample.list(),day)).toMatchObject({balance:{cash:55000n},month:{expense:45000n}})
    const result=sample.apply({key:'monthlyBillBudget'})
    expect(result.removed.map(x=>x.command.id)).toEqual([allocated,paid,power].map(x=>x.command.id))
    expect(result.remaining).toEqual([fee,emi,extra,opening])
    expect(summarize(sample.list(),day)).toMatchObject({balance:{cash:85000n},month:{expense:15000n}})
    expect(householdView(sample.list(),day).billRows.map(x=>x.command.id)).toEqual([fee,emi].map(x=>x.command.id))
    expect(budgets(sample.list(),day,false,undefined,true).find(x=>x.key==='monthlyBillBudget')?.limit).toBeUndefined()
    expect(sample.apply({key:'monthlyBillBudget'}).removed).toHaveLength(0)
  })
  it('cleaves exact custom assignment, not an unnamed expense using the same legacy bucket',()=>{
    const id=header(20).id
    const tagged=post({...header(21),kind:'expense',category:'other',wallet:'cash',amountMinor:'1000'})
    const other=post({...header(22),kind:'expense',category:'other',wallet:'cash',amountMinor:'2000'})
    const rows=projectSampleHouseholdRemoval([tagged,other],{key:householdBudgetNote(id),householdId:id},[{operationId:tagged.command.id,categoryId:id}])
    expect(rows.remaining).toEqual([other])
    expect(rows.remainingAssignments).toEqual([])
  })
  it('makes no partial change when recomputation fails',()=>{
    const sample=createSampleHouseholdRemovalLedger(entries)
    expect(()=>sample.apply({key:'monthlyBillBudget'},()=>{throw Error('synthetic validation failure')})).toThrow('synthetic validation failure')
    expect(sample.list()).toEqual(entries)
  })
  it('rejects a linked correction that crosses the category boundary',()=>{
    const old={...header(31),kind:'expense',category:'food',wallet:'cash',amountMinor:'10000'} satisfies Command
    const corrected={...header(32),kind:'expense',category:'education',wallet:'cash',amountMinor:'10000',correctionOf:old.id} satisfies Command
    const rev=post({...header(33),kind:'reversal',originalId:old.id},post(old))
    expect(()=>projectSampleHouseholdRemoval([post(corrected),rev,post(old)],{key:'food'})).toThrow('DAILY_SAMPLE_CROSS_CATEGORY_CORRECTION')
  })
})
