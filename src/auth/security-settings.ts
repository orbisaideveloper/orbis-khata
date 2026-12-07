import { authClient } from './client'

type Proof = { nonce:string; idToken:string }
export type SecurityStatus = { passwordSet:boolean; googleAccounts: {email:string|null}[] }
export type SecurityChallenge = { clientId:string; nonce:string; nonceDigest:string }
type Path = 'security'|'security/password/google-challenge'|'security/password/set'|'security/password/change'
const record=(value:unknown):Record<string,unknown>|undefined =>
  value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : undefined
async function securityRequest(userId: string,path:Path,signal:AbortSignal,body?:unknown) {
  if (!authClient) throw new Error('SECURITY_UNAVAILABLE')
  const current=await authClient.auth.getSession()
  if (signal.aborted || current.error || current.data.session?.user.id!==userId) throw new Error('SECURITY_SESSION_CHANGED')
  const base=import.meta.env.VITE_ORBIS_CUSTOMER_API_URL as string|undefined
  const endpoint=new URL(base??'')
  if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash) throw new Error('SECURITY_UNAVAILABLE')
  const response=await fetch(endpoint.origin+'/api/v1/customer/'+path,{method:body===undefined?'GET':'POST',
    headers:{authorization:'Bearer '+current.data.session.access_token,'content-type':'application/json'},
    credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(25_000)]),
    body:body===undefined?undefined:JSON.stringify(body)})
  if(!response.ok) throw new Error('SECURITY_UNAVAILABLE')
  const raw=await response.text()
  if(raw.length>65_536) throw new Error('SECURITY_UNAVAILABLE')
  return record(JSON.parse(raw))
}

function verifiedEmail(value: unknown): value is string {
 if(typeof value!=='string'||value.length>254||/\s/u.test(value))return false
 const separator=value.indexOf('@')
 if(separator<1||separator!==value.lastIndexOf('@'))return false
 const dot=value.indexOf('.',separator+2)
 return dot>=0&&dot<value.length-1
}

export async function readSecurityStatus(actor:string,signal:AbortSignal):Promise<SecurityStatus>{
 const v=await securityRequest(actor,'security',signal)
 if(v?.version!=='orbis.customer.security.v1'||typeof v.passwordSet!=='boolean'||!Array.isArray(v.googleAccounts)||v.googleAccounts.length>20)throw new Error('SECURITY_UNAVAILABLE')
 const googleAccounts=v.googleAccounts.map((item:unknown)=>{
  const email=record(item)?.email
  if(email!==null&&!verifiedEmail(email)) throw new Error('SECURITY_UNAVAILABLE')
  return {email}
 })
 return {passwordSet:v.passwordSet,googleAccounts}
}

export async function googlePasswordChallenge(actor:string,signal:AbortSignal):Promise<SecurityChallenge>{
 const v=await securityRequest(actor,'security/password/google-challenge',signal,{})
 if(typeof v?.clientId!=='string'||!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/u.test(v.clientId)||
    typeof v.nonce!=='string'||!/^[-_A-Za-z0-9]{43}$/u.test(v.nonce)||
    typeof v.nonceDigest!=='string'||!/^[a-f0-9]{64}$/u.test(v.nonceDigest))throw new Error('SECURITY_UNAVAILABLE')
 return {clientId:v.clientId,nonce:v.nonce,nonceDigest:v.nonceDigest}
}

export async function updateSecurityPassword(actor:string,password:string,proof:Proof|{currentPassword:string},signal:AbortSignal){
 const path='currentPassword' in proof?'security/password/change':'security/password/set'
 const v=await securityRequest(actor,path,signal,{password,...proof})
 if(v?.passwordUpdated!==true) throw new Error('SECURITY_UNAVAILABLE')
}
