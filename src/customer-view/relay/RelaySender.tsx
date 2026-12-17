import { useState } from 'react'
import { sourceChoices } from './source'
import { displayIdentity } from '../contract'
import type { Scope } from './model'
import { inLanguage } from '../../localize'
import { requestStatementRelay } from '../../accounting/api'
import type { RelayViewProps } from './view-contract'
import { relayStages, relayStageText, sentStatus } from './status'
const scopeKey=(scope: Scope)=>[scope.module,scope.company,scope.party].join(':')
export function RelaySender({cache,language,busy,actor,perform}: RelayViewProps) {
  const t=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en)
  const [choices,setChoices]=useState<Scope[]|null>(null),[selected,setSelected]=useState(''),[recipient,setRecipient]=useState('')
  const scope=choices?.find(choice=>scopeKey(choice)===selected)
  async function refreshChoices(){
    const next=await sourceChoices()
    setChoices(next)
    setSelected(previous=>next.some(choice=>scopeKey(choice)===previous)?previous:'')
  }
  return (    <details><summary>{t('নিজের হিসাব শেয়ার করুন','अपना खाता साझा करें','Share my account')}</summary>
      <button type="button" disabled={busy} onClick={()=>void perform(refreshChoices)}>{t('হিসাব বাছুন','खाता चुनें','Choose account')}</button>
      {choices && <form onSubmit={e=>{e.preventDefault();if(!busy&&scope&&displayIdentity.test(recipient))void perform(async()=>{await requestStatementRelay(actor,{action:'invite',id:crypto.randomUUID(),scope,recipient});setRecipient('')})}}>
        <label>{t('পার্টির হিসাব','पार्टी का खाता','Party account')}<select required value={scope ? selected : ''} onChange={e=>setSelected(e.target.value)}><option value="">—</option>{choices.map(scope=><option key={scopeKey(scope)} value={scopeKey(scope)}>{scope.module==='khata'?'Khata':'Lottery'} · {scope.companyName} · {scope.partyName}</option>)}</select></label>
        <label>ORBIS ID<input required value={recipient} pattern="ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}" maxLength={14} onChange={e=>setRecipient(e.target.value.toUpperCase().trim())}/></label>
        <button type="submit" disabled={busy||!scope||!displayIdentity.test(recipient)}>{t('অনুরোধ পাঠান','अनुरोध भेजें','Send invitation')}</button>
      </form>}
      {Object.values(cache.links).filter(item=>item.link.outgoing).map(item=>{
        const stage=relayStages(actor).get(item.link.id)
        return <article className="customer-link" key={item.link.id}>
          <strong>{item.link.companyName} · {item.link.partyName}</strong>
          <small>{item.link.recipient} · {item.link.status} · {sentStatus(item,t,Boolean(item.published))}</small>
          {stage && <small>{relayStageText(stage,t)}</small>}
          {item.link.status!=='revoked'&&<button type="button" disabled={busy} onClick={()=>{if(window.confirm(t('লিঙ্ক বন্ধ করবেন?','लिंक बंद करें?','Close this link?')))void perform(async()=>{await requestStatementRelay(actor,{action:'revoke',id:item.link.id})})}}>{t('লিঙ্ক বন্ধ করুন','लिंक बंद करें','Close link')}</button>}
        </article>
      })}
    </details>
  )
}
