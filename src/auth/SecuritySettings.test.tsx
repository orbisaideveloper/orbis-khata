import {act,cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {SecuritySettings} from './SecuritySettings'
const api=vi.hoisted(()=>({status:vi.fn(),update:vi.fn(),challenge:vi.fn()}))
vi.mock('./security-settings',()=>({readSecurityStatus:api.status,updateSecurityPassword:api.update,googlePasswordChallenge:api.challenge}))
vi.mock('./GoogleAccountButton',()=>({
 GoogleAccountButton:()=> <button type="button">Link Google account</button>,
 GooglePasswordProof:({proof}:{proof:{challenge():Promise<unknown>;verify(args:{nonce:string;idToken:string}):Promise<void>}})=>
  <button type="button" onClick={()=>void proof.challenge().then(()=>proof.verify({nonce:'challenge-nonce',idToken:'synthetic-google-proof'}))}>Verify with Google</button>,
}))
const actor='fixture-actor'
beforeEach(()=>{
 vi.resetAllMocks()
 api.status.mockResolvedValue({passwordSet:true,googleAccounts:[{email:'verified@example.test'},{email:null}]})
 api.update.mockResolvedValue(undefined)
 api.challenge.mockResolvedValue({})
})
afterEach(cleanup)
function mount(){return render(<SecuritySettings actor={actor} language="en"/>)}
async function submitGooglePassword(){
 fireEvent.click(screen.getByRole('button',{name:'Verify with Google'}))
 await screen.findByText(/Google confirmation received/u)
 fireEvent.change(screen.getByLabelText('New password',{exact:true}),{target:{value:'newer-pass'}})
 fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'newer-pass'}})
 fireEvent.click(screen.getByRole('button',{name:'Set Password'}))
}
it('displays linked emails from Central, not inferred contact; changes only with current password and matching confirmation',async()=>{
 mount()
 await screen.findByText('verified@example.test')
 expect(screen.getByText('Verified email unavailable')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Change Password'}))
 fireEvent.change(screen.getByLabelText('Current password'),{target:{value:'older-pass'}})
 fireEvent.change(screen.getByLabelText('New password',{exact:true}),{target:{value:'newer-pass'}})
 fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'other-pass'}})
 fireEvent.click(screen.getByRole('button',{name:'Save Password'}))
 expect(await screen.findByText('The new passwords do not match.')).toBeVisible()
 expect(api.update).not.toHaveBeenCalled()
 fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'newer-pass'}})
 fireEvent.click(screen.getByRole('button',{name:'Save Password'}))
 expect(await screen.findByText('Password saved.')).toBeVisible()
 expect(api.update).toHaveBeenCalledExactlyOnceWith(actor,'newer-pass',{currentPassword:'older-pass'},expect.any(AbortSignal))
})
it('keeps setting the first password disabled until Google confirmation, and submits the new scope only',async()=>{
 api.status.mockResolvedValue({passwordSet:false,googleAccounts:[{email:'verified@example.test'}]})
 mount()
 fireEvent.click(await screen.findByRole('button',{name:'Set Password'}))
 expect(screen.getByLabelText('New password',{exact:true})).toBeDisabled()
 await submitGooglePassword()
 await screen.findByText('Password saved.')
 expect(api.challenge).toHaveBeenCalledWith(actor,expect.any(AbortSignal))
 expect(api.update).toHaveBeenCalledExactlyOnceWith(actor,'newer-pass',{nonce:'challenge-nonce',idToken:'synthetic-google-proof'},expect.any(AbortSignal))
})
it('does not guess account state, and aborts reads when leaving',async()=>{
 api.status.mockRejectedValueOnce(new Error('private'))
 const v=mount()
 await screen.findByText('Password status could not be verified.')
 expect(screen.queryByRole('button',{name:'Set Password'})).toBeNull()
 expect(screen.queryByRole('button',{name:'Change Password'})).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'Try again'}))
 await screen.findByRole('button',{name:'Change Password'})
 const last=api.status.mock.lastCall?.[1] as AbortSignal
 v.unmount()
 expect(last.aborted).toBe(true)
})

it('does not offer Google password setup before a Google identity has actually been linked',async()=>{
 api.status.mockResolvedValue({passwordSet:false,googleAccounts:[]})
 mount()
 expect(await screen.findByRole('button',{name:'Set Password'})).toBeDisabled()
 expect(screen.getByText('Link your Google account before setting a password.')).toBeVisible()
 expect(api.update).not.toHaveBeenCalled()
})

it('routes account switching through its own action without submitting or linking again',async()=>{
 const alternate=vi.fn()
 render(<SecuritySettings actor={actor} language="en" onOtherAccount={alternate}/>)
 fireEvent.click(await screen.findByRole('button',{name:'Sign in with another Google account'}))
 expect(alternate).toHaveBeenCalledTimes(1)
 expect(screen.queryByRole('button',{name:'Link Google account'})).toBeNull()
 expect(api.update).not.toHaveBeenCalled()
})

it('clears a failed first-password draft and requires a new Google proof before retry',async()=>{
 api.status.mockResolvedValue({passwordSet:false,googleAccounts:[{email:'verified@example.test'}]})
 api.update.mockRejectedValueOnce(new Error('private provider message'))
 mount()
 fireEvent.click(await screen.findByRole('button',{name:'Set Password'}))
 await submitGooglePassword()
 expect(await screen.findByText('Password change was not confirmed. Verify again.')).toBeVisible()
 expect(screen.getByLabelText('New password',{exact:true})).toBeDisabled()
 expect(screen.getByLabelText('New password',{exact:true})).toHaveValue('')
 expect(screen.queryByText('private provider message')).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'Verify with Google'}))
 await screen.findByText(/Google confirmation received/u)
 expect(api.challenge).toHaveBeenCalledTimes(2)
 expect(api.update).toHaveBeenCalledTimes(1)
})

it('disables leaving during submission and aborts pending saves when the settings unmount',async()=>{
 let complete!: ()=>void
 api.update.mockImplementationOnce(()=>new Promise<void>(resolve=>{complete=resolve}))
 const layout=mount()
 fireEvent.click(await screen.findByRole('button',{name:'Change Password'}))
 const current=screen.getByLabelText('Current password')
 fireEvent.click(screen.getByRole('button',{name:'Show passwords'}))
 expect(current).toHaveAttribute('type','text')
 fireEvent.click(screen.getByRole('button',{name:'Show passwords'}))
 expect(current).toHaveAttribute('type','password')
 fireEvent.change(current,{target:{value:'current-fixture'}})
 fireEvent.change(screen.getByLabelText('New password',{exact:true}),{target:{value:'newer-pass'}})
 fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'newer-pass'}})
 fireEvent.click(screen.getByRole('button',{name:'Save Password'}))
 expect(screen.getByRole('button',{name:'Back to Security & sign-in'})).toBeDisabled()
 const operation=api.update.mock.lastCall?.[3] as AbortSignal
 expect(operation.aborted).toBe(false)
 layout.unmount()
 expect(operation.aborted).toBe(true)
 await act(async()=>{complete()})
 expect(api.status).toHaveBeenCalledTimes(1)
})

it.each(['success','failure'] as const)('ignores a superseded account status %s after switching actor',async(outcome)=>{
 type Status = {passwordSet:boolean;googleAccounts:{email:string}[]}
 let resolveOld!: (status:Status)=>void
 let rejectOld!: (error:Error)=>void
 const old=new Promise<Status>((resolve,reject)=>{resolveOld=resolve;rejectOld=reject})
 api.status.mockReturnValueOnce(old).mockResolvedValueOnce({
  passwordSet:true,googleAccounts:[{email:'new-actor@example.test'}],
 })
 const view=mount()
 const oldSignal=api.status.mock.calls[0][1] as AbortSignal
 view.rerender(<SecuritySettings actor="next-fixture-actor" language="en"/>)
 expect(oldSignal.aborted).toBe(true)
 expect(api.status).toHaveBeenNthCalledWith(2,'next-fixture-actor',expect.any(AbortSignal))
 expect(await screen.findByText('new-actor@example.test')).toBeVisible()
 await act(async()=>{
  if(outcome==='success')resolveOld({passwordSet:false,googleAccounts:[{email:'old-actor@example.test'}]})
  else rejectOld(new Error('superseded synthetic status read'))
 })
 expect(screen.getByText('new-actor@example.test')).toBeVisible()
 expect(screen.queryByText('old-actor@example.test')).not.toBeInTheDocument()
 expect(screen.getByRole('button',{name:'Change Password'})).toBeEnabled()
 expect(api.update).not.toHaveBeenCalled()
})
