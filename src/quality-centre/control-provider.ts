// Synthetic ports only. Never import the real runtime, auth, storage or network clients.
export const actor='qa-control', email='fixture@example.invalid'
const archive=new Uint8Array([17,23])
const version={id:'v1',createdTime:'2026-01-01T12:00:00Z'}
const preview={toRestore:3,newerLocalRows:7}
export const trace:string[]=[]
export function check(condition:unknown){
  if(!condition)throw new Error('QA_CONTROL_ASSERTION')
}
function record(name:string,valid=true){
  if(!valid)trace.push('invalid')
  check(valid)
  trace.push(name)
}
export const nativeLocalActor=()=>actor
export function exportNativeDailyLedgerBackup(owner:string,key:Uint8Array){
  record('export',owner===actor&&key.length===32)
  return archive
}
export function verifyNativeDailyLedgerBackup(owner:string,data:Uint8Array,key:Uint8Array){
  record('verify',owner===actor&&data===archive&&key.length===32)
}
export function shareFile(file:File){record('share',file.size===2&&file.name.endsWith('.orbisdaily'))}
export const shareCancelled=()=>false
function matches(data:Uint8Array,owner:string,key:Uint8Array){
  return owner===actor&&data.join()==='17,23'&&key.length===32&&key.every(b=>b===170)
}
export function previewNativeDailyLedgerRestore(owner:string,data:Uint8Array,key:Uint8Array){
  record('preview',matches(data,owner,key))
  return preview
}
export function restoreNativeDailyLedgerBackup(owner:string,data:Uint8Array,key:Uint8Array,guard:()=>void){
  guard()
  record('restore',matches(data,owner,key))
}
export function nativeDailyDriveWorkflow(owner:string){
  check(owner===actor)
  return {
    history(){record('history');return {email,files:[version]}},
    preview(id:string,account:string){record('stage',id===version.id&&email===account);return {email,version,preview}},
    cancelRestore(){record('cancel')},
    confirmRestore(){record('confirm')},
  }
}
export const authClient={auth:{getSession:()=>({data:{session:{user:{id:actor}}}})}}
export const useSettingsChildBack=()=>undefined
export const useDriveAutoBackupSetting=()=>({authorizedEmail:email,on:false})
export const dailyLedgerEnabled=()=>false
export const connectBackupDrive=()=>({accountEmail:()=>email,hasBackup:()=>false,latest:()=>archive})
export const recordDriveBackupConsent=()=>record('consent')
export const recordVerifiedDriveBackup=()=>record('verified')
export const withDriveBackupUpload=(run:()=>Promise<void>)=>run()
export const backUpArchiveSet=()=>record('upload')
export function requestDriveRecovery(owner:string,value?:{email:string,key:string}){
  if(value)record('link',owner===actor&&value.email===email&&/^[a-f0-9]{64}$/u.test(value.key))
  return value??null
}
export const readNativeDriveRecoveryKey=()=>null
export const saveNativeDriveRecoveryKey=()=>record('save')
type Args=[Uint8Array,string,Uint8Array]
export function previewNativeFinancialBackup(...args:Args){
  record('inspect',matches(...args))
  return {companies:2,entries:3}
}
export function openNativeFinancialBackupCopy(...args:Args){
  record('copy',matches(...args))
  return [['one','two'],['locked']].map((ids,i)=>({id:String(i),name:'Books '+i,selectable:i?[]:ids,
    entries:ids.map(id=>({id,party_name:id,amount_minor:'123',effective_date:'2026-01-01'}))}))
}
export function restoreNativeBackupSelection(data:Uint8Array,owner:string,key:Uint8Array,ids:string[]){
  record('selection',matches(data,owner,key)&&ids.join()==='two,one')
}
export function restoreNativeFinancialBackup(...args:Args){
  record('full',matches(...args))
  if(trace.filter(x=>x==='full').length===1)throw new Error('FINANCIAL_RESTORE_COMPANY_CONFLICT')
}
const company={id:'web',name:'Web store'}
const shared={id:'shared',name:'Shared store'}
const payload={version:1,actor,company,unsupported:false,balances:{cash:'1000'},settings:null,expenseProfiles:null,
  parties:[],entries:[],expenses:[],items:[],warehouses:[],documents:[],reversals:[],paymentLinks:{},expenseBillLines:{},fiscalCounters:{},productionRoutes:{}}
export function readOnlineCompanies(owner:string){record('web',owner===actor);return [company,shared]}
export function readNativeCompaniesForComparison(owner:string){record('phone',owner===actor);return [shared]}
export function readOnlineCompanyExport(owner:string,id:string){record('read',owner===actor&&id==='web');return payload}
export function importNativeCompany(owner:string,id:string,value:unknown){record('import',owner===actor&&id==='web'&&value===payload)}
export function syncWebCompany(owner:string,id:string){
  record('sync',owner===actor&&id==='shared')
  const n=trace.filter(x=>x==='sync').length
  if(n===1)throw new Error('KHATA_COMPANY_SYNC_CONFLICT')
  if(n===2)throw new Error('OFFLINE')
  return {syncedAt:version.createdTime}
}
export async function syncWebLottery(owner:string){
  record('lottery',owner===actor)
  await new Promise(resolve=>setTimeout(resolve,40))
  if(trace.filter(x=>x==='lottery').length===1)throw new Error('OFFLINE')
  return {changed:false}
}
