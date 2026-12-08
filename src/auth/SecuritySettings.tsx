import { ChevronRight, KeyRound, LockKeyhole, UserRoundPlus } from 'lucide-react'
import { useSettingsChildBack } from '../settings-child-back'
import { AccountForm } from './AccountForm'
import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react'
import { accountCopy } from './copy'
import { GoogleAccountButton, GooglePasswordProof } from './GoogleAccountButton'
import { googlePasswordChallenge, readSecurityStatus, updateSecurityPassword, type SecurityStatus } from './security-settings'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'

type Proof={nonce:string;idToken:string}
export function SecuritySettings({actor,language,onOtherAccount}:Readonly<{actor:string;language:Language;onOtherAccount?:()=>void}>) {
 const t=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en)
 const [status,setStatus]=useState<SecurityStatus>()
 const [loading,setLoading]=useState(true)
 const [edit,setEdit]=useState(false)
 const [attempt,setAttempt]=useState(0)
 const [message,setMessage]=useState('')
 const reload=useCallback(()=>{setLoading(true);setStatus(undefined);setAttempt(n=>n+1)},[])
 useEffect(()=>{
  let active=true
  const controller=new AbortController()
  void readSecurityStatus(actor,controller.signal).then(value=>{if(active)setStatus(value)})
   .catch(()=>{if(active)setStatus(undefined)}).finally(()=>{if(active)setLoading(false)})
  return()=>{active=false;controller.abort()}
 },[actor,attempt])
 const mode=status?.passwordSet
 const canSet=Boolean(status?.googleAccounts.length)
 const passwordTitle=mode ? t('পাসওয়ার্ড বদলান','पासवर्ड बदलें','Change Password') : t('পাসওয়ার্ড সেট করুন','पासवर्ड सेट करें','Set Password')
 if(edit&&mode!==undefined)return <PasswordEditor actor={actor} language={language} existing={mode}
  title={passwordTitle} onBack={()=>setEdit(false)} onSaved={()=>{
   setMessage(t('পাসওয়ার্ড সেভ হয়েছে।','पासवर्ड सहेजा गया।','Password saved.'))
   setEdit(false);reload()
  }}/>
 let linkedAccounts
 if (loading) {
  linkedAccounts = <output>{t('যাচাই হচ্ছে…','जाँच हो रही है…','Checking…')}</output>
 } else if (!status) {
  linkedAccounts = <><p>{t('লিঙ্ক করা অ্যাকাউন্টের তালিকা এখন যাচাই করা যাচ্ছে না।','लिंक किए गए खातों की सूची अभी सत्यापित नहीं है।','The linked account list cannot be verified here yet.')}</p>
   <button type="button" onClick={reload}>{t('আবার চেষ্টা করুন','फिर से प्रयास करें','Try again')}</button></>
 } else if (status.googleAccounts.length > 0) {
  linkedAccounts = <ul className="security-provider-list">{status.googleAccounts.map(({email},i)=><li key={email??'linked-'+i}>
   <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#4285f4" d="M43.6 24.5c0-1.4-.1-2.7-.4-4H24v7.6h11a9.4 9.4 0 0 1-4.1 6.2v5h6.7a20 20 0 0 0 6-14.8z"/>
    <path fill="#34a853" d="M24 44c5.5 0 10.1-1.8 13.5-4.7l-6.7-5a12 12 0 0 1-18-6.3H6v5.2A20 20 0 0 0 24 44z"/>
    <path fill="#fbbc05" d="M12.8 28a12 12 0 0 1 0-8V14.8H6a20 20 0 0 0 0 18.4z"/>
    <path fill="#ea4335" d="M24 12a11 11 0 0 1 7.7 3l5.8-5.8A19.4 19.4 0 0 0 24 4 20 20 0 0 0 6 14.8l6.8 5.2A12 12 0 0 1 24 12z"/>
   </svg><span><span>{email??t('যাচাইকৃত ইমেইল নেই','सत्यापित ईमेल नहीं','Verified email unavailable')}</span>
    <small>{t('লিঙ্ক করা','लिंक किया गया','Linked')}</small></span>
  </li>)}</ul>
 } else {
  linkedAccounts = <p>{t('Google অ্যাকাউন্ট লিঙ্ক নেই।','कोई Google खाता लिंक नहीं है।','No Google account linked.')}</p>
 }
 return <div className="security-batch">
  <section><h2>{t('লিঙ্ক করা Google অ্যাকাউন্ট','लिंक किए गए Google खाते','Linked Google accounts')}</h2>
   {linkedAccounts}
   {!loading&&!canSet&&<GoogleAccountButton language={language} linking onLinked={reload}/>}
   {canSet&&<>
    <p className="security-policy-note">{t('একটি ORBIS ID-তে একটি Google অ্যাকাউন্ট। অন্য Google অ্যাকাউন্টে ঢুকলে তার আলাদা হিসাব খুলবে।','एक ORBIS ID में एक Google खाता। दूसरे Google खाते में उसका अलग हिसाब खुलेगा।','One Google account per ORBIS ID. Another Google account opens its own separate books.')}</p>
    {onOtherAccount&&<button className="settings-row" type="button" onClick={onOtherAccount}><UserRoundPlus size={18} aria-hidden="true"/>{t('অন্য Google অ্যাকাউন্টে ঢুকুন','दूसरे Google खाते में साइन इन करें','Sign in with another Google account')}<ChevronRight size={18} aria-hidden="true"/></button>}
   </>}
  </section>
  <section><h2>{t('পাসওয়ার্ড','पासवर्ड','Password')}</h2>
   {mode===undefined?<p>{t('পাসওয়ার্ডের অবস্থা যাচাই করা যায়নি।','पासवर्ड की स्थिति सत्यापित नहीं हुई।','Password status could not be verified.')}</p>:
    <button type="button" className="settings-row" disabled={!mode&&!canSet} onClick={()=>{setMessage('');setEdit(true)}}><KeyRound size={18} aria-hidden="true"/>{passwordTitle}<ChevronRight size={18} aria-hidden="true"/></button>}
   {mode===false&&!canSet&&<p>{t('প্রথমে তোমার Google অ্যাকাউন্ট লিঙ্ক করতে হবে।','पहले अपना Google खाता लिंक करें।','Link your Google account before setting a password.')}</p>}
  </section>
  <section><h2>{t('অ্যাপ সুরক্ষা','ऐप सुरक्षा','App protection')}</h2><div className="settings-switch-line">
   <span id="app-lock-label"><LockKeyhole size={16} aria-hidden="true"/> {t('অ্যাপ লক','ऐप लॉक','App Lock')}</span>
   <label className="orbis-guide-switch"><span aria-hidden="true">{t('বন্ধ','बंद','Off')}</span><input type="checkbox" role="switch" disabled aria-labelledby="app-lock-label" aria-describedby="app-lock-note"/></label>
  </div><p id="app-lock-note" className="security-policy-note">{accountCopy[language].lockInfo}</p></section>
  {message&&<output>{message}</output>}
 </div>
}

function PasswordEditor({actor,language,title,existing,onBack,onSaved}:Readonly<{
 actor:string;language:Language;title:string;existing:boolean;onBack:()=>void;onSaved:()=>void
}>){
 const t=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en)
 const [recovering,setRecovering]=useState(false)
 const [proof,setProof]=useState<Proof>()
 const [busy,setBusy]=useState(false)
 const [visible,setVisible]=useState(false)
 const [message,setMessage]=useState('')
 const operation=useRef<AbortController>(new AbortController())
 useEffect(()=>{
  const controller=new AbortController()
  operation.current=controller
  return()=>controller.abort()
 },[])
 const verifier=useMemo(()=>({challenge:()=>googlePasswordChallenge(actor,operation.current.signal),
  verify:(value:Proof)=>{
   if(!operation.current.signal.aborted)setProof(value)
   return Promise.resolve()
  }}),[actor])
 async function submit(event:SubmitEvent<HTMLFormElement>){
  event.preventDefault()
  if(busy)return
  const form=event.currentTarget
  const values=new FormData(form)
  const password=values.get('password'), currentPassword=values.get('currentPassword')
  if(typeof password!=='string'||password!==values.get('confirmPassword')){
   setMessage(t('নতুন পাসওয়ার্ড দুটো মেলেনি।','नए पासवर्ड मेल नहीं खाते।','The new passwords do not match.'));return
  }
  let credentials: Proof | {currentPassword:string}
  if(existing){
   if(typeof currentPassword!=='string'||!currentPassword)return
   credentials={currentPassword}
  }else{
   if(!proof)return
   credentials=proof
  }
  const {signal}=operation.current
  setBusy(true);setMessage('')
  try{
   await updateSecurityPassword(actor,password,credentials,signal)
   if(!signal.aborted){form.reset();onSaved()}
  }catch{
   if(!signal.aborted){setProof(undefined);form.reset();setMessage(t('পাসওয়ার্ড বদলানো নিশ্চিত হয়নি। আবার পরিচয় যাচাই করুন।','पासवर्ड बदलाव की पुष्टि नहीं हुई। फिर पहचान सत्यापित करें।','Password change was not confirmed. Verify again.'))}
  }finally{if(!signal.aborted)setBusy(false)}
 }
 function back() {
  if(recovering) setRecovering(false)
  else onBack()
 }
 useSettingsChildBack(!recovering,busy,back)
 return <section className="security-batch password-editor" aria-label={title}>
  <header className="backup-subpage"><button className="back" type="button" onClick={back} disabled={busy||recovering}
   aria-label={t('নিরাপত্তায় ফিরে যান','सुरक्षा पर लौटें','Back to Security & sign-in')}>←</button><h2>{title}</h2></header>
  {recovering ? <AccountForm language={language} recoveryRequest onRecovered={()=>setRecovering(false)}/> : <>
  <h3>{t('ORBIS লগইন পাসওয়ার্ড','ORBIS लॉगिन पासवर्ड','ORBIS Login Password')}</h3>
  {!existing&&!proof&&<GooglePasswordProof language={language} proof={verifier}/>}
  {proof&&!existing&&<output>{t('Google থেকে নিশ্চিতকরণ পাওয়া গেছে। সেভ করার সময় যাচাই হবে।','Google से पुष्टि मिली। सहेजने पर जाँच होगी।','Google confirmation received. It will be checked when you save.')}</output>}
  <form onSubmit={event=>{void submit(event)}}>
   <fieldset disabled={busy||(!existing&&!proof)}>
    {existing&&<label>{t('বর্তমান পাসওয়ার্ড','वर्तमान पासवर्ड','Current password')}<input name="currentPassword" required type={visible?'text':'password'} autoComplete="current-password" maxLength={128}/></label>}
    <label>{t('নতুন পাসওয়ার্ড','नया पासवर्ड','New password')}<input name="password" required type={visible?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128}/></label>
    <label>{t('নতুন পাসওয়ার্ড নিশ্চিত করুন','नया पासवर्ड दोबारा लिखें','Confirm new password')}<input name="confirmPassword" required type={visible?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128}/></label>
    <button type="button" aria-pressed={visible} onClick={()=>setVisible(value=>!value)}>{t('পাসওয়ার্ড দেখান','पासवर्ड दिखाएँ','Show passwords')}</button>
    <button className="settings-primary" type="submit">{existing?t('পাসওয়ার্ড সেভ করুন','पासवर्ड सहेजें','Save Password'):title}</button>
   </fieldset>
  </form>
  {existing&&<button className="settings-row" type="button" disabled={busy} onClick={()=>setRecovering(true)}>{accountCopy[language].forgot}</button>}
  <p>{t('এতে Google পাসওয়ার্ড বদলাবে না।','इससे Google पासवर्ड नहीं बदलेगा।','This does not change your Google password.')}</p>
  {message&&<output>{message}</output>}
  </>}
 </section>
}
