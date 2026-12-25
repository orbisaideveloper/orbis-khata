import {logicalJourneys} from './android-logical'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import Local from 'virtual:qa/daily-ledger/AndroidLedgerLocalBackup'
import Drive from 'virtual:qa/daily-ledger/AndroidLedgerDrive'
import {DriveBackupPanel} from 'virtual:qa/native-local/DriveBackupPanel'
import {CompanySyncPreview} from 'virtual:qa/native-local/CompanySyncPreview'
import registry from '../../tests/registry/native-ui-control-evidence.json'
import {actor,check,email,trace} from './control-provider'
import {readQualityBuildInfo} from './build-info'

type Verdict='PASS'|'FAIL'|'NOT_RUN'|'INCOMPLETE'
const key='a'.repeat(64)
const refresh=()=>trace.push('refresh')
const props={owner:actor,language:'en',onRestored:refresh} as const
const views={
  AndroidLedgerLocalBackup:<Local {...props}/>,
  AndroidLedgerDrive:<Drive {...props}/>,
  CompanySyncPreview:<CompanySyncPreview actor={actor} language="en"/>,
  DriveBackupPanel:<DriveBackupPanel actor={actor} language="en"/>,
}
function controls(host:HTMLElement,signal:AbortSignal){
  const has=(label:string)=>host.textContent?.includes(label)===true
  const find=(label:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.trim()===label)
  const input=(selector:string)=>host.querySelector<HTMLInputElement>(selector)!
  const click=(el:HTMLElement)=>{
    signal.throwIfAborted()
    check(!el.matches(':disabled'))
    flushSync(()=>el.click())
  }
  const press=(label:string)=>click(find(label)!)
  const type=(el:HTMLInputElement,value:string)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value)
    flushSync(()=>el.dispatchEvent(new Event('input',{bubbles:true})))
  }
  const until=async(label:string)=>{
    const start=performance.now()
    while(!has(label)||host.querySelector('fieldset:disabled')){
      signal.throwIfAborted()
      check(performance.now()-start<1800)
      await new Promise(resolve=>setTimeout(resolve,10))
    }
  }
  return {host,click,has,find,input,press,type,until}
}
type UI=ReturnType<typeof controls>
type Mark=(line:number,ok:boolean)=>void
async function local({host,click,has,find,input,press,type,until}:UI,mark:Mark){
  const summary=host.querySelector('summary')!
  click(summary)
  const opened=host.querySelector('details')!.open
  click(summary)
  mark(104,opened&&!host.querySelector('details')!.open&&!trace.length)
  click(summary)
  const generate='Generate secure code',save='Save encrypted backup file',confirm='Confirm restore'
  press(generate)
  const code=input('input[readonly]'),first=code.value
  mark(112,code.readOnly&&/^[0-9a-f]{64}$/u.test(first))
  const ack=input('input[type=checkbox]')
  check(find(save)?.disabled)
  click(ack)
  mark(118,ack.checked&&!find(save)?.disabled)
  press(generate)
  mark(110,first!==code.value&&!ack.checked&&!!find(save)?.disabled)
  click(ack)
  press(save)
  await until('Share was opened')
  mark(120,trace.join()==='export,verify,share')
  const restore=input('input[aria-label="Daily Ledger restore recovery code"]')
  const choose=(n:number)=>{
    const el=input('input[type=file]')
    const file=new File([new Uint8Array([17,n])],'fixture.orbisdaily')
    Object.defineProperty(el,'files',{configurable:true,value:[file]})
    flushSync(()=>el.dispatchEvent(new Event('change',{bubbles:true})))
  }
  const preview=async()=>{press('Preview restore');await until(confirm)}
  type(restore,key)
  choose(23)
  await preview()
  mark(135,has('To restore: 3')&&trace.at(-1)==='preview'&&!trace.includes('restore'))
  type(restore,'b'.repeat(64))
  mark(127,!find(confirm))
  type(restore,key)
  await preview()
  choose(24)
  mark(131,!find(confirm))
  choose(23)
  await preview()
  check(find(confirm)?.disabled)
  click(input('fieldset:nth-of-type(2) input[type=checkbox]'))
  mark(141,!find(confirm)?.disabled&&!trace.includes('restore'))
  press(confirm)
  await until('Encrypted phone backup')
  mark(144,trace.join()==='export,verify,share,preview,preview,preview,preview,restore,refresh')
}
async function drive({host,click,has,find,press,until}:UI,mark:Mark){
  click(host.querySelector('summary')!)
  press('Backup history')
  await until('Backup history')
  const select=async()=>{click(host.querySelector('li button')!);await until('Confirm restore')}
  mark(61,trace.join()==='cancel,history'&&!!host.querySelector('li button'))
  await select()
  mark(65,has(email)&&has('Records to restore · 3')&&trace.join()==='cancel,history,stage')
  check(has('Newer records on the device will be kept · 7'))
  press('Cancel')
  mark(79,!find('Confirm restore')&&trace.join()==='cancel,history,stage,cancel')
  await select()
  press('Confirm restore')
  await until('Backup history')
  mark(74,trace.join()==='cancel,history,stage,cancel,stage,confirm,refresh')
}
async function company({has,find,press,until}:UI,mark:Mark){
  const lottery='Sync Lottery from web',importLabel='Import to this phone'
  press(lottery)
  check(find(lottery)?.disabled)
  await until('Lottery sync stopped')
  press(lottery)
  await until('Lottery accounts match')
  mark(119,trace.join()==='lottery,lottery')
  press('View company lists')
  await until('Web companies (2)')
  mark(123,has('Companies on this phone (1)')&&has('Shared store')&&has('Web store')&&trace.slice(-2).join()==='web,phone')
  for(const message of ['No changes were saved','Check your connection','Last sync']){
    press('Sync now')
    await until(message)
  }
  mark(134,trace.slice(-3).join()==='sync,sync,sync')
  press('Preview import')
  await until(importLabel)
  mark(137,has('₹10.00')&&!trace.includes('import')&&trace.at(-1)==='read')
  press('Cancel')
  mark(153,!find(importLabel)&&has('Companies on this phone (1)')&&!trace.includes('import'))
  press('Preview import')
  await until(importLabel)
  press(importLabel)
  await until('Company imported')
  mark(150,has('Companies on this phone (2)')&&has('Shared store')&&trace.slice(-2).join()==='read,import')
}
async function panel({host,click,has,find,input,press,type,until}:UI,mark:Mark){
  const backup='Back up now',approve='Confirm and back up',copy='Open recovered copy'
  press(backup)
  await until(approve)
  check(!trace.length)
  press('Cancel')
  mark(311,!find(approve)&&!trace.length)
  press(backup)
  await until(approve)
  press(approve)
  await until('Backup saved')
  mark(310,trace.join()==='link,save,upload,verified'&&!/[a-f0-9]{64}/u.test(host.textContent??''))
  trace.length=0
  press('Restore backup')
  await until('Preview backup')
  type(input('input[type=password]'),key)
  press('Preview backup')
  await until(copy)
  mark(306,has(email)&&trace.join()==='inspect')
  press('Confirm backup recovery link')
  await until('Backup recovery linked')
  mark(362,trace.join()==='inspect,inspect,link,save')
  press(copy)
  await until('Close copy')
  mark(363,has('Books 0')&&trace.at(-1)==='copy'&&!trace.includes('full'))
  press('Close copy')
  mark(375,!has('Books 0')&&!trace.includes('full'))
  press(copy)
  await until('Close copy')
  const details=host.querySelectorAll<HTMLDetailsElement>('details:has(li)')
  const toggle=()=>click(details[0].querySelector('summary')!)
  toggle()
  check(details[0].open)
  const boxes=details[0].querySelectorAll<HTMLInputElement>('input')
  click(boxes[1])
  toggle()
  check(!details[0].open)
  toggle()
  mark(377,details[0].open&&boxes[1].checked)
  click(boxes[0])
  mark(380,boxes.length===2&&!details[1].querySelector('input')&&has('Restore selected records (2)'))
  press('Restore selected records (2)')
  await until('Selected records were restored')
  mark(386,trace.at(-1)==='selection'&&!trace.includes('full'))
  press('Restore data')
  await until('The same company differs')
  press('Restore data')
  await until('Accounts restored')
  mark(364,trace.slice(-5).join()==='link,full,link,full,save'&&!find('Restore data'))
}

const journeys={AndroidLedgerLocalBackup:local,AndroidLedgerDrive:drive,CompanySyncPreview:company,DriveBackupPanel:panel}
export async function runControlJourneys(signal:AbortSignal,seed:number){
  const rows=registry.rows.map(({control,sourceLine,androidAcceptance,assertion})=>({
    control,sourceLine,androidAcceptance,assertion,status:'NOT_RUN' as Verdict,physical:'NOT_RUN' as const,
  }))
  const failedGroups:string[]=[]
  const allowed=import.meta.env.VITE_KHATA_QA_CENTRE==='true'&&await readQualityBuildInfo()
  if(allowed)for(const name of Object.keys(views) as (keyof typeof views)[]){
    if(signal.aborted)break
    const group=rows.filter(r=>r.control.includes('/'+name+'.tsx#'))
    const host=document.createElement('div')
    const root=createRoot(host)
    trace.length=0
    try{
      flushSync(()=>root.render(views[name]))
      await journeys[name](controls(host,signal),(line,ok)=>{
        const row=group.find(r=>r.sourceLine===line)!
        if(!ok||trace.includes('invalid'))row.status='FAIL'
        check(row.status==='NOT_RUN')
        row.status='PASS'
      })
    }catch{
      if(!signal.aborted)failedGroups.push(name)
      // Unreached controls retain NOT_RUN. Never infer a failed click from a failed setup.
    }finally{root.unmount();trace.length=0}
  }
  const logical=allowed?await logicalJourneys(seed,signal):[]
  const status:Verdict=!allowed?'NOT_RUN':signal.aborted?'INCOMPLETE':
    !failedGroups.length&&logical.length===13&&logical.every(r=>r.status==='PASS')&&rows.length===30&&new Set(rows.map(r=>r.control)).size===30&&rows.every(r=>r.status==='PASS')?'PASS':'FAIL'
  return {scope:'DETACHED_REACT_SYNTHETIC_PORTS',status,rows,logical,failedGroups,external:'NOT_RUN'}
}
