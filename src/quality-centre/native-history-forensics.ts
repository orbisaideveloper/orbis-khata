import type { Entry } from '../daily-ledger/journal'

type Disposition = 'EMPTY_RESERVATION' | 'VALID_PARTIAL_SOURCE' | 'SOURCE_COMPLETE_RESTORE_MISSING' | 'COMPLETE_CONTENT_VERIFIED' | 'DIVERGENT_OR_INVALID'
const fixtureDay='2026-10-30'
const fixtureNote='OQE synthetic only'
function matchesCommand(command: Entry['command'], i: number, entries: readonly Entry[], amount: number) {
  if(i===2||i===4){
   if(command.kind!=='reversal'||command.originalId!==entries[i-1].command.id||Object.keys(command).length!==6)return false
  }else{
   if((command.kind!=='income'&&command.kind!=='expense')||command.wallet!=='cash'||command.amountMinor!==String(amount))return false
   if(i===3)return command.correctionOf===entries[1].command.id && Object.keys(command).length===8
   return command.correctionOf===undefined && Object.keys(command).length===7
  }
  return true
}

/** Independent CP22/23 history oracle: verify exact command sequence and double-entry
 * postings without calling the journal's posting/summarizing implementation.
 * A missing original execution receipt is never retroactively marked PASS.
 */
export function fixturePrefix(seed:number, newestFirst:readonly Entry[]):boolean {
 if(!Number.isInteger(seed)||seed<0||seed>10000||newestFirst.length>5)return false
 const entries=[...newestFirst].reverse()
 const ids=new Set(entries.map(row=>row.command.id))
 if(ids.size!==entries.length)return false
 const amounts=[10000+3*seed,2000+seed,2000+seed,1500+seed,1500+seed]
 const kinds=['income','expense','reversal','expense','reversal']
 return entries.every(({command,postings},i)=>{
  if(command.version!==1||command.date!==fixtureDay||command.note!==fixtureNote||command.kind!==kinds[i]||postings.length!==2)return false
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(command.id))return false
  if(!matchesCommand(command,i,entries,amounts[i]))return false
  const [debit,credit]=i===0?['cash','income']:['expense','cash']
  const sign=i===2||i===4?-1:1
  return postings[0].id===command.id+':0'&&postings[1].id===command.id+':1'&&postings[0].account===debit&&postings[1].account===credit&&
   postings[0].delta===String(sign*amounts[i])&&postings[1].delta===String(-sign*amounts[i])
 })
}
export function classifyQuarantinedContent(seed:number,source:readonly Entry[],restore:readonly Entry[],sourceDigest:string,restoreDigest:string):Disposition{
 if(!fixturePrefix(seed,source)||!fixturePrefix(seed,restore))return 'DIVERGENT_OR_INVALID'
 if(restore.length>0&&(source.length!==5||restore.length!==5||sourceDigest!==restoreDigest))return 'DIVERGENT_OR_INVALID'
 if(source.length===0)return 'EMPTY_RESERVATION'
 if(source.length<5)return 'VALID_PARTIAL_SOURCE'
 return restore.length===0?'SOURCE_COMPLETE_RESTORE_MISSING':'COMPLETE_CONTENT_VERIFIED'
}
