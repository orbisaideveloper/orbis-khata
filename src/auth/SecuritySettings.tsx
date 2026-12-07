import { useCallback, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react'
import { accountCopy } from './copy'
import { GoogleAccountButton, GooglePasswordProof } from './GoogleAccountButton'
import { googlePasswordChallenge, readSecurityStatus, updateSecurityPassword, type SecurityStatus } from './security-settings'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'

type Proof={nonce:string;idToken:string}
export function SecuritySettings({actor,language}:Readonly<{actor:string;language:Language}>) {
 const t=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en)
 const [status,setStatus]=useState<SecurityStatus>()
 const [loading,setLoading]=useState(true)
 const [edit,setEdit]=useState(false)
 const [attempt,setAttempt]=useState(0)
 const [message,setMessage]=useState('')
 const reload=useCallback(()=>setAttempt(n=>n+1),[])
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
   setEdit(false);setStatus(undefined);setLoading(true);reload()
  }}/>
 let linkedAccounts
 if (loading) {
  linkedAccounts = <output>{t('যাচাই হচ্ছে…','जाँच हो रही है…','Checking…')}</output>
 } else if (!status) {
  linkedAccounts = <><p>{t('লিঙ্ক করা অ্যাকাউন্টের তালিকা এখন যাচাই করা যাচ্ছে না।','लिंक किए गए खातों की सूची अभी सत्यापित नहीं है।','The linked account list cannot be verified here yet.')}</p>
   <button type="button" onClick={reload}>{t('আবার চেষ্টা করুন','फिर से प्रयास करें','Try again')}</button></>
 } else if (status.googleAccounts.length > 0) {
  linkedAccounts = <ul className="security-provider-list">{status.googleAccounts.map(({email},i)=><li key={email??'linked-'+i}>
   <b aria-hidden="true">G</b><span><span>{email??t('যাচাইকৃত ইমেইল নেই','सत्यापित ईमेल नहीं','Verified email unavailable')}</span>
    <small>{t('লিঙ্ক করা','लिंक किया गया','Linked')}</small></span>
  </li>)}</ul>
 } else {
  linkedAccounts = <p>{t('Google অ্যাকাউন্ট লিঙ্ক নেই।','कोई Google खाता लिंक नहीं है।','No Google account linked.')}</p>
 }
 return <div className="security-batch">
  <section><h2>{t('লিঙ্ক করা Google অ্যাকাউন্ট','लिंक किए गए Google खाते','Linked Google accounts')}</h2>
   {linkedAccounts}
   {status?.googleAccounts.length ? <p className="security-policy-note">{t('এই সংস্করণে একটি Google অ্যাকাউন্ট লিঙ্ক করা যায়।','इस संस्करण में एक Google खाता लिंक किया जा सकता है।','This version supports one linked Google account.')}</p>:
    <GoogleAccountButton language={language} linking onLinked={reload}/>}
  </section>
  <section><h2>{t('পাসওয়ার্ড','पासवर्ड','Password')}</h2>
   {mode===undefined?<p>{t('পাসওয়ার্ডের অবস্থা যাচাই করা যায়নি।','पासवर्ड की स्थिति सत्यापित नहीं हुई।','Password status could not be verified.')}</p>:
    <button type="button" className="security-row" disabled={!mode&&!canSet} onClick={()=>{setMessage('');setEdit(true)}}>{passwordTitle}<span aria-hidden="true">›</span></button>}
   {mode===false&&!canSet&&<p>{t('প্রথমে তোমার Google অ্যাকাউন্ট লিঙ্ক করতে হবে।','पहले अपना Google खाता लिंक करें।','Link your Google account before setting a password.')}</p>}
  </section>
  <section><h2>{t('অ্যাপ সুরক্ষা','ऐप सुरक्षा','App protection')}</h2><p>{accountCopy[language].lockInfo}</p></section>
  {message&&<output>{message}</output>}
 </div>
}

function PasswordEditor({actor,language,title,existing,onBack,onSaved}:Readonly<{
 actor:string;language:Language;title:string;existing:boolean;onBack:()=>void;onSaved:()=>void
}>){
 const t=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en)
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
 return <section className="security-batch password-editor" aria-label={title}>
  <header className="backup-subpage"><button type="button" onClick={onBack} disabled={busy}
   aria-label={t('নিরাপত্তায় ফিরে যান','सुरक्षा पर लौटें','Back to Security & sign-in')}>←</button><h2>{title}</h2></header>
  <h3>{t('ORBIS লগইন পাসওয়ার্ড','ORBIS लॉगिन पासवर्ड','ORBIS Login Password')}</h3>
  {!existing&&!proof&&<GooglePasswordProof language={language} proof={verifier}/>}
  {proof&&!existing&&<output>{t('Google থেকে নিশ্চিতকরণ পাওয়া গেছে। সেভ করার সময় যাচাই হবে।','Google से पुष्टि मिली। सहेजने पर जाँच होगी।','Google confirmation received. It will be checked when you save.')}</output>}
  <form onSubmit={event=>{void submit(event)}}>
   <fieldset disabled={busy||(!existing&&!proof)}>
    {existing&&<label>{t('বর্তমান পাসওয়ার্ড','वर्तमान पासवर्ड','Current password')}<input name="currentPassword" required type={visible?'text':'password'} autoComplete="current-password" maxLength={128}/></label>}
    <label>{t('নতুন পাসওয়ার্ড','नया पासवर्ड','New password')}<input name="password" required type={visible?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128}/></label>
    <label>{t('নতুন পাসওয়ার্ড নিশ্চিত করুন','नया पासवर्ड दोबारा लिखें','Confirm new password')}<input name="confirmPassword" required type={visible?'text':'password'} autoComplete="new-password" minLength={8} maxLength={128}/></label>
    <button type="button" aria-pressed={visible} onClick={()=>setVisible(value=>!value)}>{t('পাসওয়ার্ড দেখান','पासवर्ड दिखाएँ','Show passwords')}</button>
    <button type="submit">{existing?t('পাসওয়ার্ড সেভ করুন','पासवर्ड सहेजें','Save Password'):title}</button>
   </fieldset>
  </form>
  <p>{t('এতে Google পাসওয়ার্ড বদলাবে না।','इससे Google पासवर्ड नहीं बदलेगा।','This does not change your Google password.')}</p>
  {message&&<output>{message}</output>}
 </section>
}
