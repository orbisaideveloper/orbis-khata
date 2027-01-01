type CaseStatus='PASS'|'FAIL'|'BLOCKED'|'NOT_RUN'|'INCOMPLETE'
type Case={id:string;verdict:string;expected?:unknown;actual?:unknown;checks?:readonly {field?:unknown;expected:unknown;actual:unknown}[]}
type Group={id:string;required:string[]}
const statuses:CaseStatus[]=['PASS','FAIL','BLOCKED','NOT_RUN','INCOMPLETE']
function evidenceStatus(value:unknown):CaseStatus{
 return typeof value==='string'&&statuses.includes(value as CaseStatus)?value as CaseStatus:'INCOMPLETE'
}
export function countCases(rows:readonly Case[]){
 const byStatus=Object.fromEntries(statuses.map(s=>[s,rows.filter(row=>evidenceStatus(row.verdict)===s).length])) as Record<CaseStatus,number>
 return {total:rows.length,executed:byStatus.PASS+byStatus.FAIL, ...byStatus}
}
export function reportGates(mappingGate:unknown,fixtures:readonly Case[],groups:readonly Group[],catalogue:readonly Case[],native:Record<string,unknown>,link:Record<string,unknown>){
 const lookup=new Map(catalogue.map(row=>[row.id,row]))
 const observed=[...fixtures,{id:String(native.id),verdict:evidenceStatus(native.status)},{id:String(link.id),verdict:evidenceStatus(link.status)}]
 const requiredOracle=catalogue.filter(row=>row.id.startsWith('KH-AND-OQE-ORACLE-')).map(row=>row.id)
 const executionProblems:string[]=[]
 if(new Set(observed.map(row=>row.id)).size!==observed.length)executionProblems.push('DUPLICATE_EXECUTED_CASE')
 if(new Set(catalogue.map(row=>row.id)).size!==catalogue.length)executionProblems.push('DUPLICATE_CATALOGUE_CASE')
 if(requiredOracle.some(id=>observed.filter(row=>row.id===id).length!==1))executionProblems.push('MISSING_ORACLE_EXECUTION_RECEIPT')
 if(fixtures.some(row=>requiredOracle.includes(row.id)&&row.verdict==='PASS'&&(!Array.isArray(row.checks)||!row.checks.length||
   row.checks.some(check=>typeof check.field!=='string'||!check.field||typeof check.expected!=='string'||typeof check.actual!=='string'||check.expected!==check.actual))))
   executionProblems.push('INVALID_ORACLE_PASS_EVIDENCE')
 if(requiredOracle.some(id=>{const actual=fixtures.find(x=>x.id===id),mapped=lookup.get(id);return actual!==undefined&&evidenceStatus(actual.verdict)!==evidenceStatus(mapped?.verdict)}))
   executionProblems.push('ORACLE_CATALOGUE_RECEIPT_MISMATCH')
 const coverage=groups.map(group=>({id:group.id,...countCases(group.required.map(id=>lookup.get(id)??{id,verdict:'NOT_RUN'}))}))
 const totals=countCases(observed)
 const catalogueTotals=countCases(catalogue)
 let executionGate:'FAIL'|'INCOMPLETE'|'PASS_SCOPED'='PASS_SCOPED'
 if(executionProblems.length||totals.FAIL)executionGate='FAIL'
 else if(totals.BLOCKED||totals.NOT_RUN||totals.INCOMPLETE)executionGate='INCOMPLETE'
 return {mappingGate:mappingGate==='PASS'&&!executionProblems.length?'PASS':'FAIL',
   executionGate,
   safetyGate:'INCOMPLETE_NOT_FULLY_CERTIFIED',releaseGate:'FAIL',onDevice:totals,featureCoverage:coverage,
   executionProblems, catalogue:{...catalogueTotals,remaining:catalogueTotals.total-catalogueTotals.executed,implementedInApp:catalogue.filter(row=>row.id.startsWith('KH-AND-OQE-ORACLE-')||['KH-AND-OQE-NATIVE-01','KH-AND-OQE-LINK-READ-01'].includes(row.id)).length},limitations:['Catalogue is not execution evidence','Post-sign upgrade, display/PDF, actual hosted delivery and full security remain separate where not tested.']}
}
let active=false
export function acquireQualityRun(){
 if(active)return null
 active=true
 let released=false
 return ()=>{if(!released){released=true;active=false}}
}

// A whole-run 120s deadline cancelled healthy accumulated history and native
// work on physical V15. Bound each check phase AND the complete run instead.
const phaseLimits={history:45000,fixtures:120000,advanced:120000,native:240000,controls:120000,links:90000,report:30000} as const
const overallLimitMs=600000
type QualityPhase=keyof typeof phaseLimits
type DeadlineReason='PHASE_LIMIT'|'OVERALL_LIMIT'
type PhaseReceipt={phase:QualityPhase;elapsedMs:number;limitMs:number}
export function createQualityRunBudget(onTimeout:(phase:QualityPhase,reason:DeadlineReason)=>void,now=()=>performance.now()){
 const started=now(),completed:PhaseReceipt[]=[]
 let current:{phase:QualityPhase;started:number;limitMs:number}|undefined
 let timer:ReturnType<typeof setTimeout>|undefined
 let timeout:{phase:QualityPhase;reason:DeadlineReason}|undefined
 let stopped=false
 const receipt=()=>current&&({phase:current.phase,elapsedMs:Math.max(0,Math.round(now()-current.started)),limitMs:current.limitMs})
 function finishPhase(){
  clearTimeout(timer);timer=undefined
  const item=receipt();if(item)completed.push(item)
  current=undefined
 }
 function enter(phase:QualityPhase){
  if(stopped||timeout)return
  finishPhase()
  const remaining=Math.max(0,overallLimitMs-(now()-started)),limitMs=phaseLimits[phase]
  current={phase,started:now(),limitMs}
  const reason=remaining<=limitMs?'OVERALL_LIMIT':'PHASE_LIMIT'
  timer=setTimeout(()=>{timeout={phase,reason};onTimeout(phase,reason)},Math.min(remaining,limitMs))
 }
 return {enter,stop(){stopped=true;finishPhase()},snapshot(){const active=receipt();return {overallLimitMs,elapsedMs:Math.max(0,Math.round(now()-started)),phases:active?[...completed,active]:[...completed],timeout:timeout??null}}}
}
