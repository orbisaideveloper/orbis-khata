import {expect,it} from 'vitest'
import {post} from '../daily-ledger/journal'
import {fixturePrefix,classifyQuarantinedContent} from './native-history-forensics'
const seed=42
const header=()=>({version:1 as const,id:crypto.randomUUID(),date:'2026-10-30',note:'OQE synthetic only'})
const income=post({...header(),kind:'income',wallet:'cash',amountMinor:String(10000+3*seed)})
const expense=post({...header(),kind:'expense',wallet:'cash',amountMinor:String(2000+seed)})
const undo=post({...header(),kind:'reversal',originalId:expense.command.id},expense)
const edited=post({...header(),kind:'expense',wallet:'cash',amountMinor:String(1500+seed),correctionOf:expense.command.id})
const final=post({...header(),kind:'reversal',originalId:edited.command.id},edited)
const rows=[final,edited,undo,expense,income]
it('classifies empty, partial, source-only and matched restored content without a historical pass',()=>{
 expect(classifyQuarantinedContent(seed,[],[],'a','a')).toBe('EMPTY_RESERVATION')
 expect(classifyQuarantinedContent(seed,rows.slice(-2),[],'a','b')).toBe('VALID_PARTIAL_SOURCE')
 expect(classifyQuarantinedContent(seed,rows,[],'a','b')).toBe('SOURCE_COMPLETE_RESTORE_MISSING')
 expect(classifyQuarantinedContent(seed,rows,rows,'a','a')).toBe('COMPLETE_CONTENT_VERIFIED')
 expect(classifyQuarantinedContent(seed,rows,rows,'a','b')).toBe('DIVERGENT_OR_INVALID')
 expect(classifyQuarantinedContent(seed,rows.slice(-2),rows,'a','a')).toBe('DIVERGENT_OR_INVALID')
})
it('rejects wrong seed, altered postings, order, changed correction references and unknown commands',()=>{
 expect(fixturePrefix(seed,rows)).toBe(true)
 expect(fixturePrefix(seed+1,rows)).toBe(false)
 expect(fixturePrefix(seed,[...rows].reverse())).toBe(false)
 expect(fixturePrefix(seed,[{...final,postings:[{...final.postings[0],delta:'0'},final.postings[1]]},...rows.slice(1)])).toBe(false)
 expect(fixturePrefix(seed,[final,{...edited,command:{...edited.command,correctionOf:income.command.id} as typeof edited.command},...rows.slice(2)])).toBe(false)
})
