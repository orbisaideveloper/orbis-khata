import { useSettingsChildBack } from '../settings-child-back'
import { Copy, Mail, Pencil, Phone, UserRound } from 'lucide-react'
import { useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { inLanguage } from '../localize'
import { authClient } from '../auth/client'
import { requestAccountProfile, type AccountProfile, type ProfileResult } from './common-profile'
const translations={
 bn:{title:'সাধারণ অ্যাকাউন্ট প্রোফাইল',name:'নাম',address:'ঠিকানা',phone:'বিকল্প ফোন',birth:'জন্মতারিখ',gender:'লিঙ্গ',unset:'উল্লেখ করা হয়নি',male:'পুরুষ',female:'মহিলা',other:'অন্যান্য',private:'বলতে চাই না',save:'প্রোফাইল সংরক্ষণ করুন',reload:'আবার পড়ুন',loading:'প্রোফাইল যাচাই হচ্ছে…',saved:'কেন্দ্রীয় অ্যাকাউন্টে প্রোফাইল সংরক্ষিত হয়েছে।',failed:'প্রোফাইল পাওয়া বা সংরক্ষণ নিশ্চিত হয়নি। আবার চেষ্টা করুন।'},
 en:{title:'Common account profile',name:'Name',address:'Address',phone:'Alternate phone',birth:'Date of birth',gender:'Gender',unset:'Not specified',male:'Male',female:'Female',other:'Other',private:'Prefer not to say',save:'Save profile',reload:'Reload',loading:'Checking profile…',saved:'Profile saved to your central account.',failed:'Profile could not be loaded or saved. Please retry.'},
 hi:{title:'साझा अकाउंट प्रोफ़ाइल',name:'नाम',address:'पता',phone:'वैकल्पिक फ़ोन',birth:'जन्मतिथि',gender:'लिंग',unset:'नहीं बताया',male:'पुरुष',female:'महिला',other:'अन्य',private:'नहीं बताना चाहते',save:'प्रोफ़ाइल सहेजें',reload:'फिर पढ़ें',loading:'प्रोफ़ाइल की जाँच हो रही है…',saved:'प्रोफ़ाइल केंद्रीय अकाउंट में सहेजी गई।',failed:'प्रोफ़ाइल पढ़ना या सहेजना सुनिश्चित नहीं हुआ। फिर प्रयास करें।'},
}
export function CommonAccountProfile({userId,language,displayId}:Readonly<{displayId?:string;userId:string;language:'bn'|'en'|'hi'}>){
 const [attempt,setAttempt]=useState(0)
 return <ProfileEditor key={`${userId}:${language}:${attempt}`} userId={userId} language={language} displayId={displayId} onReload={()=>setAttempt(n=>n+1)}/>
}
function ProfileEditor({userId,language,displayId,onReload}:Readonly<{displayId?:string;userId:string;language:'bn'|'en'|'hi';onReload:()=>void}>){
 const t=translations[language]
 const editLabel={bn:'প্রোফাইল সম্পাদনা করুন',en:'Edit profile',hi:'प्रोफ़ाइल संपादित करें'}[language]
 const [editing,setEditing]=useState(false)
 const [copyStatus,setCopyStatus]=useState('')
 const [dirty,setDirty]=useState(false)
 const [discard,setDiscard]=useState(false)
 const [maxBirthDate]=useState(()=>new Date().toISOString().slice(0,10))
 const [result,setResult]=useState<ProfileResult|null>(null),[busy,setBusy]=useState(true),[message,setMessage]=useState('')
 const operation=useRef<AbortController|null>(null)
 useEffect(()=>{
  let active=true
  const controller=new AbortController();operation.current=controller
  const read=()=>authClient!.auth.getSession()
  void requestAccountProfile(read,userId,AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])).then(value=>{
   if(active)setResult(value)
  }).catch(()=>{if(active)setMessage(t.failed)}).finally(()=>{if(active)setBusy(false)})
  return()=>{active=false;operation.current?.abort()}
 },[userId,t.failed])
 async function save(event:SyntheticEvent<HTMLFormElement>,current:ProfileResult){
  event.preventDefault();if(busy)return
  const data=new FormData(event.currentTarget),read=(key:string)=>{const value=data.get(key);return typeof value==='string'?value.trim():''}
  const patch:AccountProfile={name:read('name'),address:read('address')||null,alternatePhone:read('alternatePhone')||null,dateOfBirth:read('dateOfBirth')||null,gender:(read('gender')||null) as AccountProfile['gender']}
  const controller=new AbortController();operation.current=controller
  setBusy(true);setMessage('')
  try{
   const saved=await requestAccountProfile(()=>authClient!.auth.getSession(),userId,AbortSignal.any([controller.signal,AbortSignal.timeout(25000)]),patch)
   if(saved.customer.orbisIdentityId!==current.customer.orbisIdentityId)throw new Error('PROFILE_IDENTITY_CHANGED')
   if(!controller.signal.aborted){setResult(saved);setEditing(false);setDirty(false);setDiscard(false);setMessage(t.saved)}
  }catch{if(!controller.signal.aborted)setMessage(t.failed)}
  finally{if(!controller.signal.aborted)setBusy(false)}
 }
 const labels={
  personal:inLanguage(language,'ব্যক্তিগত তথ্য','व्यक्तिगत जानकारी','Personal information'),
  email:inLanguage(language,'ইমেইল ঠিকানা','ईमेल पता','Email address'),
  mobile:inLanguage(language,'নিবন্ধিত মোবাইল','पंजीकृत मोबाइल','Registered mobile'),
  copy:inLanguage(language,'ORBIS ID কপি করুন','ORBIS ID कॉपी करें','Copy ORBIS ID'),
  cancel:inLanguage(language,'বাতিল','रद्द करें','Cancel'),
 }
 function exitEditor(){
  if(dirty){setDiscard(true);return}
  setMessage('');setEditing(false)
 }
 useSettingsChildBack(editing,busy,exitEditor)
 function discardEdits(){setDirty(false);setDiscard(false);setMessage('');setEditing(false)}
 const id=result?.customer.displayId??displayId
 const initials=result?.profile.name.trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]?.toLocaleUpperCase(language)).join('')
 const mobile=result?.contact.phone
 const masked=mobile && mobile.length>3 ? '••• '+mobile.slice(-3) : t.unset
 async function copyId(value:string){
  try{await navigator.clipboard.writeText(value);setCopyStatus(inLanguage(language,'কপি হয়েছে','कॉपी हुआ','Copied'))}
  catch{setCopyStatus(inLanguage(language,'কপি করা যায়নি','कॉपी नहीं हुआ','Copy unavailable'))}
 }
 return <section className="account-profile profile-batch" aria-label={editing?editLabel:t.title}>
  {busy&&<output>{t.loading}</output>}
  {!editing&&(result||id)&&<div className="account-profile-summary">
    <span className="account-profile-avatar" aria-hidden="true">{initials||<UserRound size={24}/>}</span>
    <div className="profile-summary-identity">
      {result&&<><strong>{result.profile.name}</strong><span>{result.contact.email??t.unset}</span></>}
      {id&&<div className="profile-orbis-id"><span>ORBIS ID: <b>{id}</b></span>
        <button className="settings-icon-action" type="button" aria-label={labels.copy} onClick={()=>{void copyId(id)}}><Copy size={17} aria-hidden="true"/></button>
      </div>}
    </div>
    {result&&<button className="settings-icon-action" type="button" aria-label={editLabel} onClick={()=>{setMessage('');setEditing(true)}}><Pencil size={19} aria-hidden="true"/></button>}
  </div>}
  {copyStatus&&!editing&&<output>{copyStatus}</output>}
  {result&&!editing&&<>
   <h2>{labels.personal}</h2>
   <dl className="profile-rows">
    <div><dt><UserRound aria-hidden="true"/>{t.name}</dt><dd>{result.profile.name}</dd></div>
    <div><dt><Mail aria-hidden="true"/>{labels.email}</dt><dd>{result.contact.email??t.unset}</dd></div>
    <div><dt><Phone aria-hidden="true"/>{labels.mobile}</dt><dd>{masked}</dd></div>
   </dl>
  </>}
  {result&&editing&&<>
   <header className="backup-subpage profile-nested-header"><button className="back" type="button" disabled={busy} onClick={exitEditor}
    aria-label={inLanguage(language,'প্রোফাইলে ফিরে যান','प्रोफ़ाइल पर लौटें','Back to Profile')}>←</button><h2>{editLabel}</h2></header>
   <div className="profile-edit-identity"><span className="account-profile-avatar" aria-hidden="true">{initials}</span>
    <strong>{result.profile.name}</strong><span>ORBIS ID: {id}</span>
   </div>
   <form onChange={()=>setDirty(true)} onSubmit={event=>{void save(event,result)}}><fieldset disabled={busy}><legend>{labels.personal}</legend>
    <label>{t.name}<input name="name" autoComplete="name" required maxLength={120} defaultValue={result.profile.name}/></label>
    <label>{t.phone}<input name="alternatePhone" type="tel" maxLength={40} defaultValue={result.profile.alternatePhone??''}/></label>
    <label>{t.birth}<input name="dateOfBirth" type="date" min="1900-01-01" max={maxBirthDate} defaultValue={result.profile.dateOfBirth??''}/></label>
    <label>{t.gender}<select name="gender" defaultValue={result.profile.gender??''}><option value="">{t.unset}</option><option value="male">{t.male}</option><option value="female">{t.female}</option><option value="other">{t.other}</option><option value="prefer-not-to-say">{t.private}</option></select></label>
    <label>{t.address}<input name="address" autoComplete="street-address" maxLength={1000} defaultValue={result.profile.address??''}/></label>
    <h2>{inLanguage(language,'অ্যাকাউন্টের তথ্য','अकाउंट की जानकारी','Account information')}</h2>
    <dl className="profile-rows">
     <div><dt>{labels.email}</dt><dd>{result.contact.email??t.unset}</dd></div>
     <div><dt>{labels.mobile}</dt><dd>{masked}</dd></div>
    </dl>
    <button className="settings-primary" type="submit">{t.save}</button>
    <button type="button" onClick={exitEditor}>{labels.cancel}</button>
   </fieldset></form>
   {discard&&<section aria-label={inLanguage(language,'বদল বাদ দেবেন?','बदलाव छोड़ें?','Discard edits?')}>
    <p>{inLanguage(language,'সেভ না করা বদল বাদ যাবে।','न सहेजे बदलाव छोड़ दिए जाएँगे।','Unsaved changes will be discarded.')}</p>
    <button type="button" onClick={discardEdits}>{inLanguage(language,'বদল বাদ দিন','बदलाव छोड़ें','Discard changes')}</button>
    <button type="button" onClick={()=>setDiscard(false)}>{inLanguage(language,'সম্পাদনা চালিয়ে যান','संपादन जारी रखें','Keep editing')}</button>
   </section>}</>}
  {message&&<output>{message}</output>}
  {!result&&!busy&&<button type="button" onClick={onReload}>{t.reload}</button>}
 </section>
}
