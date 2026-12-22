type CaseStatus='PASS'|'FAIL'|'BLOCKED'|'NOT_RUN'|'INCOMPLETE'
type Case={id:string;verdict:string;expected?:unknown;actual?:unknown}
type Group={id:string;required:string[]}
const statuses:CaseStatus[]=['PASS','FAIL','BLOCKED','NOT_RUN','INCOMPLETE']
export function evidenceStatus(value:unknown):CaseStatus{
 return typeof value==='string'&&statuses.includes(value as CaseStatus)?value as CaseStatus:'INCOMPLETE'
}
export function countCases(rows:readonly Case[]){
 const byStatus=Object.fromEntries(statuses.map(s=>[s,rows.filter(row=>evidenceStatus(row.verdict)===s).length])) as Record<CaseStatus,number>
 return {total:rows.length,executed:byStatus.PASS+byStatus.FAIL, ...byStatus}
}
export function reportGates(mappingGate:unknown,fixtures:readonly Case[],groups:readonly Group[],catalogue:readonly Case[],native:Record<string,unknown>,link:Record<string,unknown>){
 const lookup=new Map(catalogue.map(row=>[row.id,row]))
 const observed=[...fixtures,{id:String(native.id),verdict:evidenceStatus(native.status)},{id:String(link.id),verdict:evidenceStatus(link.status)}]
 const coverage=groups.map(group=>({id:group.id,...countCases(group.required.map(id=>lookup.get(id)??{id,verdict:'NOT_RUN'}))}))
 const totals=countCases(observed)
 return {mappingGate:mappingGate==='PASS'?'PASS':'FAIL',
   executionGate:totals.FAIL?'FAIL':totals.BLOCKED||totals.NOT_RUN||totals.INCOMPLETE?'INCOMPLETE':'PASS_SCOPED',
   safetyGate:'INCOMPLETE_NOT_FULLY_CERTIFIED',releaseGate:'FAIL',onDevice:totals,featureCoverage:coverage,
   catalogue:countCases(catalogue),limitations:['Catalogue is not execution evidence','Post-sign upgrade, display/PDF, actual hosted delivery and full security remain separate where not tested.']}
}
let active=false
export function acquireQualityRun(){
 if(active)return null
 active=true
 let released=false
 return ()=>{if(!released){released=true;active=false}}
}
