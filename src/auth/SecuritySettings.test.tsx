import {cleanup,fireEvent,render,screen} from '@testing-library/react'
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
 fireEvent.click(screen.getByRole('button',{name:'Verify with Google'}))
 await screen.findByText(/Google confirmation received/u)
 fireEvent.change(screen.getByLabelText('New password',{exact:true}),{target:{value:'newer-pass'}})
 fireEvent.change(screen.getByLabelText('Confirm new password'),{target:{value:'newer-pass'}})
 fireEvent.click(screen.getByRole('button',{name:'Set Password'}))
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
