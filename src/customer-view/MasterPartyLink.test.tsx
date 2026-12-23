import {Capacitor} from '@capacitor/core';
import {StrictMode,useEffect} from 'react';
import {act,cleanup,fireEvent,render,renderHook,screen,waitFor,within} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {MasterPartyLink} from './MasterPartyLink';
import {useMasterPartyLink,classifyQaLookupFailure,qaLookupHttpEvidence,type MasterLink} from './useMasterPartyLink';
import {requestKhata,requestStatementRelay} from '../accounting/api';
vi.mock('../accounting/api',()=>({requestKhata:vi.fn(),requestStatementRelay:vi.fn()}));
const request=vi.mocked(requestKhata);let hook:MasterLink;
const shared={id:'link',organizationId:'org',partyId:'party',organization:'Source',party:'Same name',partyType:'SELLER',recipient:'ORB-U-23456789',status:'pending',outgoing:true};
afterEach(cleanup);
beforeEach(()=>{request.mockReset().mockResolvedValue([]);});
function Harness(){const current=useMasterPartyLink('org');useEffect(()=>{hook=current;},[current]);return <><button onClick={()=>void current.select('party')}>Select party</button><button onClick={()=>void current.select('other')}>Other party</button><MasterPartyLink language="en" link={current}/><button onClick={()=>void current.save('party')}>Save profile</button></>;}
async function open(){render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Select party'}));await waitFor(()=>expect(screen.getByLabelText('Customer Orbis ID')).toBeEnabled());}
it('allows ordinary profile saves without an ID and validates optional IDs before invite',async()=>{await open();await act(async()=>{expect(await hook.save('party')).toBe(true);});expect(request).toHaveBeenCalledTimes(1);fireEvent.change(screen.getByLabelText('Customer Orbis ID'),{target:{value:'bad'}});expect(hook.valid).toBe(false);await act(async()=>{expect(await hook.save('party')).toBe(false);});expect(request).toHaveBeenCalledTimes(1);});
it('sends only the exact saved party and retains an idempotent invitation when sending fails',async()=>{await open();fireEvent.change(screen.getByLabelText('Customer Orbis ID'),{target:{value:'orb-u-23456789'}});request.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:'Save profile'}));await screen.findByRole('alert');const first=request.mock.calls.find(([,input])=>(input as {action:string}).action==='invite')![1];expect(first).toMatchObject({action:'invite',organization:'org',party:'party',recipient:'ORB-U-23456789'});expect(screen.getByLabelText('Customer Orbis ID')).toHaveValue('ORB-U-23456789');request.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce([shared]);await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save profile'}));});await screen.findByText('Pending acceptance');const invites=request.mock.calls.filter(([,input])=>(input as {action:string}).action==='invite');expect(invites[1][1]).toEqual(first);expect(screen.queryByLabelText('Customer Orbis ID')).not.toBeInTheDocument();await act(async()=>{expect(await hook.save('party')).toBe(true);});expect(request.mock.calls.filter(([,input])=>(input as {action:string}).action==='invite')).toHaveLength(2);});
it('matches IDs rather than duplicate party names and confirms revocation without deleting records',async()=>{request.mockResolvedValue([shared,{...shared,id:'foreign',partyId:'other',recipient:'ORB-U-ABCDEFGH'}]);render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Select party'}));await screen.findByText('ORB-U-23456789');expect(screen.queryByText('ORB-U-ABCDEFGH')).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Remove link'}));fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Cancel'}));expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Remove link'}));request.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce([]);fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Remove link'}));await screen.findByLabelText('Customer Orbis ID');expect(request).toHaveBeenCalledWith('party-sharing',{action:'revoke',id:'link'});});
it('fails closed for old metadata or unavailable status without disabling ordinary bookkeeping',async()=>{request.mockResolvedValue([{...shared,partyId:undefined}]);render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Select party'}));await screen.findByRole('alert');expect(screen.getByLabelText('Customer Orbis ID')).toBeDisabled();await act(async()=>{expect(await hook.save('party')).toBe(true);});});
it('ignores a slower previous selection and preserves the selected party scope',async()=>{let resolve!:(rows:unknown)=>void;request.mockReturnValueOnce(new Promise(done=>{resolve=done;})).mockResolvedValueOnce([{...shared,partyId:'other',recipient:'ORB-U-ABCDEFGH'}]);render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Select party'}));fireEvent.click(screen.getByRole('button',{name:'Other party'}));await screen.findByText('ORB-U-ABCDEFGH');await act(async()=>resolve([shared]));expect(screen.queryByText('ORB-U-23456789')).not.toBeInTheDocument();});
it('retains a link after failed revocation and supports an explicit retry',async()=>{request.mockResolvedValue([{...shared,status:'accepted'}]);render(<Harness/>);fireEvent.click(screen.getByRole('button',{name:'Select party'}));await screen.findByText('Active');fireEvent.click(screen.getByRole('button',{name:'Remove link'}));request.mockRejectedValueOnce(new Error('offline'));fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Remove link'}));await screen.findByRole('alert');expect(screen.getByText('ORB-U-23456789')).toBeVisible();});
it('does not send a request without an organization or a selected revocation',async()=>{const {result}=renderHook(()=>useMasterPartyLink(''));await act(async()=>{await result.current.select('party');await result.current.revoke();});expect(request).not.toHaveBeenCalled();});
it('serializes pending invitation and revocation requests instead of duplicating them',async()=>{const {result}=renderHook(()=>useMasterPartyLink('org'));await act(async()=>{await result.current.select('party');});act(()=>result.current.setDraft('ORB-U-23456789'));let done!:(v:unknown)=>void;request.mockReturnValueOnce(new Promise(resolve=>{done=resolve;})).mockResolvedValueOnce([]);let first!:Promise<boolean>;act(()=>{first=result.current.save('party');});await act(async()=>{expect(await result.current.save('party')).toBe(false);});act(()=>result.current.setConfirm(shared as never));await act(async()=>{await result.current.revoke();});expect(request.mock.calls.filter(([,input])=>(input as {action:string}).action==='invite')).toHaveLength(1);expect(request.mock.calls.filter(([,input])=>(input as {action:string}).action==='revoke')).toHaveLength(0);await act(async()=>{done({saved:true});expect(await first).toBe(true);});expect(result.current.busy).toBe(false);});
it('ignores errors from a previously selected party',async()=>{const {result}=renderHook(()=>useMasterPartyLink('org'));let reject!:(e:Error)=>void;request.mockReturnValueOnce(new Promise((_resolve,no)=>{reject=no;})).mockResolvedValueOnce([]);let first!:Promise<void>;act(()=>{first=result.current.select('party');});await act(async()=>{await result.current.select('other');});await act(async()=>{reject(new Error('old'));await first;});expect(result.current.error).toBe(false);});
it.each(['success','failure'])('does not apply a stale invitation %s to another selected party',async outcome=>{const {result}=renderHook(()=>useMasterPartyLink('org'));await act(async()=>{await result.current.select('party');});act(()=>result.current.setDraft('ORB-U-23456789'));let done!:(v:unknown)=>void,reject!:(e:Error)=>void;request.mockReturnValueOnce(new Promise((yes,no)=>{done=yes;reject=no;})).mockResolvedValue([]);let first!:Promise<boolean>;act(()=>{first=result.current.save('party');});await act(async()=>{await result.current.select('other');});act(()=>result.current.setDraft('ORB-U-ABCDEFGH'));await act(async()=>{if(outcome==='success')done({saved:true});else reject(new Error('old'));await first;});expect(result.current.draft).toBe('ORB-U-ABCDEFGH');expect(result.current.error).toBe(false);expect(result.current.busy).toBe(false);});
it.each(['success','failure'])('does not apply a stale revocation %s to another selected party',async outcome=>{const {result}=renderHook(()=>useMasterPartyLink('org'));request.mockResolvedValueOnce([shared]);await act(async()=>{await result.current.select('party');});act(()=>result.current.setConfirm(shared as never));let done!:(v:unknown)=>void,reject!:(e:Error)=>void;request.mockReturnValueOnce(new Promise((yes,no)=>{done=yes;reject=no;})).mockResolvedValue([]);let first!:Promise<void>;act(()=>{first=result.current.revoke();});await act(async()=>{await result.current.select('other');});await act(async()=>{if(outcome==='success')done({saved:true});else reject(new Error('old'));await first;});expect(result.current.error).toBe(false);expect(result.current.busy).toBe(false);});

type Invitation = {action:'invite';id:string;organization:string;party:string;recipient:string};
const invitations = () => request.mock.calls.map(([,input])=>input as Invitation).filter(input=>input.action==='invite');
function deferred<T>() {
    let resolve!:(value:T)=>void;
    const promise=new Promise<T>(done=>{resolve=done;});
    return {promise,resolve};
}

it('does not resend an acknowledged invitation from a retained profile save callback',async()=>{
    const {result}=renderHook(()=>useMasterPartyLink('org'));
    await act(async()=>{await result.current.select('party');});
    act(()=>result.current.setDraft('ORB-U-23456789'));
    const staleSave=result.current.save;
    request.mockRejectedValueOnce(new Error('offline'));
    await act(async()=>{expect(await staleSave('party')).toBe(false);});
    const first=invitations()[0];
    const acknowledgement=deferred<{saved:boolean}>(), refresh=deferred<typeof shared[]>();
    const refreshStarted=deferred<void>();
    request.mockReturnValueOnce(acknowledgement.promise).mockImplementationOnce(()=>{
        refreshStarted.resolve();
        return refresh.promise;
    });
    let retry!:Promise<boolean>;
    act(()=>{retry=result.current.save('party');});
    expect(invitations()).toEqual([first,first]);
    expect(await staleSave('party')).toBe(false);
    await act(async()=>{acknowledgement.resolve({saved:true});await refreshStarted.promise;});
    expect(await staleSave('party')).toBe(false);
    await act(async()=>{refresh.resolve([shared]);expect(await retry).toBe(true);});
    expect(result.current.active).toEqual([shared]);
    expect(result.current.draft).toBe('');
    expect(result.current.busy).toBe(false);
    await act(async()=>{
        expect(await staleSave('party')).toBe(true);
        expect(await result.current.save('party')).toBe(true);
    });
    expect(invitations().map(input=>input.id)).toEqual([first.id,first.id]);
});

it('retries with the same invitation after a successful write but a failed list refresh',async()=>{
    const {result}=renderHook(()=>useMasterPartyLink('org'));
    await act(async()=>{await result.current.select('party');});
    act(()=>result.current.setDraft('ORB-U-23456789'));
    request.mockResolvedValueOnce({saved:true}).mockRejectedValueOnce(new Error('refresh offline'));
    await act(async()=>{expect(await result.current.save('party')).toBe(false);});
    const first=invitations()[0];
    expect(result.current.draft).toBe(first.recipient);
    request.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce([shared]);
    await act(async()=>{expect(await result.current.save('party')).toBe(true);});
    expect(invitations()).toEqual([first,first]);
    expect(result.current.draft).toBe('');
});

it('does not submit a retained draft after a different party, organization or unmount',async()=>{
    const {result,rerender,unmount}=renderHook(({org})=>useMasterPartyLink(org),{initialProps:{org:'org'}});
    await act(async()=>{await result.current.select('party');});
    act(()=>result.current.setDraft('ORB-U-23456789'));
    const stalePartySave=result.current.save;
    await act(async()=>{expect(await stalePartySave('other')).toBe(false);});
    await act(async()=>{await result.current.select('other');});
    act(()=>result.current.setDraft('ORB-U-ABCDEFGH'));
    const staleOrganizationSave=result.current.save;
    await act(async()=>{expect(await stalePartySave('party')).toBe(false);});
    expect(result.current.draft).toBe('ORB-U-ABCDEFGH');
    rerender({org:'next-org'});
    expect(await staleOrganizationSave('other')).toBe(false);
    await act(async()=>{await result.current.select('new-party');});
    act(()=>result.current.setDraft('ORB-U-ABCDEFGH'));
    const unmountedSave=result.current.save;
    unmount();
    expect(await unmountedSave('new-party')).toBe(false);
    expect(invitations()).toEqual([]);
});

it('accepts the newly created party ID and a deliberate new invitation after revocation',async()=>{
    const {result}=renderHook(()=>useMasterPartyLink('org'));
    await act(async()=>{await result.current.select('');});
    act(()=>result.current.setDraft('ORB-U-23456789'));
    request.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce([shared]);
    await act(async()=>{expect(await result.current.save('party')).toBe(true);});
    const first=invitations()[0];
    expect(first).toMatchObject({party:'party',organization:'org',recipient:'ORB-U-23456789'});
    act(()=>result.current.setConfirm(shared as never));
    request.mockResolvedValueOnce({saved:true}).mockResolvedValueOnce([]);
    await act(async()=>{await result.current.revoke();});
    expect(request).toHaveBeenCalledWith('party-sharing',{action:'revoke',id:shared.id});
    act(()=>result.current.setDraft(first.recipient));
    await act(async()=>{expect(await result.current.save('party')).toBe(true);});
    expect(invitations()).toHaveLength(2);
    expect(invitations()[1]).toEqual({...first,id:expect.any(String)});
    expect(invitations()[1].id).not.toBe(first.id);
});

it('keeps Android local-first profiles free of invitation controls and requests',async()=>{
    const platform=vi.spyOn(Capacitor,'getPlatform').mockReturnValue('android');
    try {
        render(<StrictMode><Harness/></StrictMode>);
        fireEvent.click(screen.getByRole('button',{name:'Select party'}));
        expect(screen.queryByLabelText('Customer Orbis ID')).not.toBeInTheDocument();
        await act(async()=>{expect(await hook.save('party')).toBe(true);});
        expect(request).not.toHaveBeenCalled();
    } finally { platform.mockRestore(); }
});

it('does not clear a newer draft when the earlier invitation finishes',async()=>{
    const {result}=renderHook(()=>useMasterPartyLink('org'));
    await act(async()=>{await result.current.select('party');});
    act(()=>result.current.setDraft('ORB-U-23456789'));
    const acknowledgement=deferred<{saved:boolean}>();
    request.mockReturnValueOnce(acknowledgement.promise).mockResolvedValueOnce([shared]);
    let first!:Promise<boolean>;
    act(()=>{first=result.current.save('party');});
    act(()=>result.current.setDraft('ORB-U-ABCDEFGH'));
    await act(async()=>{acknowledgement.resolve({saved:true});expect(await first).toBe(true);});
    expect(result.current.draft).toBe('ORB-U-ABCDEFGH');
    expect(result.current.active).toEqual([shared]);
    expect(invitations()).toHaveLength(1);
});

it('keeps the QA Master link read-only and distinguishes no match from lookup failure', async () => {
    vi.stubEnv('VITE_KHATA_QA_CENTRE','true');
    const platform=vi.spyOn(Capacitor,'getPlatform').mockReturnValue('android');
    const relay=vi.mocked(requestStatementRelay);
    try {
        relay.mockResolvedValue([{id:'bound',module:'lottery',company:'org',party:'party',companyName:'Source',partyName:'Seller',recipient:'ORB-U-23456789',status:'accepted',outgoing:true}] as never);
        const {result}=renderHook(()=>useMasterPartyLink('org',{actor:'fixture',companyName:'Source'}));
        await act(async()=>{await result.current.select('party')});
        const view=render(<MasterPartyLink language="en" link={result.current}/>);
        expect(screen.getByText('ORB-U-23456789')).toBeVisible();
        expect(screen.queryByLabelText('Customer Orbis ID')).not.toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        act(()=>{result.current.setDraft('ORB-U-ABCDEFGH');result.current.setConfirm(result.current.active[0])});
        await act(async()=>{expect(await result.current.save('party')).toBe(true);await result.current.revoke()});
        expect(relay.mock.calls.map(([,command])=>command)).toEqual([{action:'list'}]);
        await act(async()=>{await result.current.select('other')});
        view.rerender(<MasterPartyLink language="en" link={result.current}/>);
        expect(screen.getByText('No existing link matched this party.')).toBeVisible();
        relay.mockRejectedValueOnce(new Error('PRIVATE_SENTINEL'));
        await act(async()=>{await result.current.select('party')});
        view.rerender(<MasterPartyLink language="en" link={result.current}/>);
        expect(screen.getByRole('alert')).toHaveTextContent('No link was changed.');
        expect(screen.getByRole('alert')).toHaveTextContent('QA-LINK: unknown');
        expect(screen.queryByText(/PRIVATE_SENTINEL/)).not.toBeInTheDocument();
        relay.mockRejectedValueOnce(Object.assign(Error('PRIVATE_SENTINEL'),{status:503,code:'KHATA_DATA_UNAVAILABLE'}));
        await act(async()=>{await result.current.select('party')});
        view.rerender(<MasterPartyLink language="en" link={result.current}/>);
        expect(screen.getByRole('alert')).toHaveTextContent('HTTP 503 · service-unavailable');
        expect(screen.queryByText(/PRIVATE_SENTINEL/)).not.toBeInTheDocument();
        expect(relay.mock.calls.map(([,command])=>command)).toEqual([{action:'list'},{action:'list'},{action:'list'},{action:'list'}]);
    } finally {relay.mockReset();platform.mockRestore();vi.unstubAllEnvs()}
});

it.each([
 [new Error('AUTH_REQUIRED'),'session'],
 [Object.assign(new Error('private'),{code:'SHARE_NOT_AVAILABLE',status:403}),'binding'],
 [Object.assign(new Error('private'),{status:403}),'http'],
 [Object.assign(new Error('private'),{status:503}),'http'],
 [new Error('KHATA_QA_RELAY_RESPONSE_INVALID'),'response'],
 [new SyntaxError('private'),'response'],
 [new TypeError('private'),'transport'],
 [new Error('KHATA_DATA_NOT_CONFIGURED'),'config'],
 [new Error('secret private value'),'unknown'],
])('classifies a QA lookup failure without returning raw details', (failure,expected)=>{
  expect(classifyQaLookupFailure(failure)).toBe(expected)
})

it.each([
 [401,'irrelevant','session-rejected'],[403,'SHARE_NOT_AVAILABLE','approved-binding-denied'],
 [403,'KHATA_ORIGIN_DENIED','origin-denied'],[400,'KHATA_INPUT_INVALID','request-rejected'],
 [422,'P0001','service-operation-rejected'],[429,'KHATA_RATE_LIMITED','rate-limited'],
 [503,'KHATA_DATA_UNAVAILABLE','service-unavailable'],[503,'SHARE_NOT_AVAILABLE','unclassified-response'],
 [500,'private sql or token','unclassified-response'],
])('reports only allowlisted HTTP status/phase for QA (%s)',(status,code,phase)=>{
 const error=Object.assign(new Error('secret raw response'),{status,code})
 expect(qaLookupHttpEvidence(error)).toBe('HTTP '+status+' · '+phase)
})
it('rejects invalid or non-error HTTP status evidence',()=>{
 for(const status of [NaN,399,600,401.2,'503'])expect(qaLookupHttpEvidence(Object.assign(Error('secret'),{status}))).toBeNull()
 expect(qaLookupHttpEvidence({status:503,code:'KHATA_DATA_UNAVAILABLE'})).toBeNull()
})
