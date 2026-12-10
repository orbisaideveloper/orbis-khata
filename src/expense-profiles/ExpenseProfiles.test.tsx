import {afterEach,it,expect,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import ExpenseProfiles from './ExpenseProfiles';
import {runProfiles,type ProfileCommand,type ProfileState} from './model';
import {WorkSwitch} from './ScheduleFields';
afterEach(()=>{cleanup();vi.restoreAllMocks();sessionStorage.clear();});
const id='11111111-1111-4111-8111-111111111111';
it('saves a zero-opening profile then settles its scheduled balance through the expense journal',async()=>{
 let state:ProfileState={categories:[{id,name:'Salary'}],profiles:[],payments:[]};
 const post=vi.fn().mockResolvedValue(null),changed=vi.fn();
 const gateway=async <T,>(_operation:string,input:unknown):Promise<T>=>{state=await runProfiles(state,input as ProfileCommand,post);return structuredClone(state) as T;};
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles company={id} userId={id} language="en" gateway={gateway} onBack={vi.fn()} onChanged={changed} onLock={vi.fn()} blocked={false}/>);
 fireEvent.click(await screen.findByRole('button',{name:'＋ Profile'}));
 fireEvent.change(screen.getByLabelText('Profile name'),{target:{value:'Worker'}});
 fireEvent.change(screen.getByLabelText('Profile amount'),{target:{value:'100'}});
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(state.profiles).toHaveLength(1));
 expect(post).not.toHaveBeenCalled();
 expect(state.profiles[0].opening).toBe("0");
 fireEvent.click(await screen.findByRole('button',{name:/Worker/}));
 fireEvent.change(screen.getByLabelText('Profile payment amount'),{target:{value:'50'}});
 fireEvent.click(screen.getByRole('button',{name:'Save payment'}));
 await waitFor(()=>expect(post).toHaveBeenCalledWith(expect.objectContaining({amount:'5000',kind:'charge',method:'cash'})));
 expect(window.confirm).toHaveBeenCalledTimes(2);
 expect(state.payments).toHaveLength(1);
});
it('shows pause control only for salary and labels the inclusive stop day',()=>{
 const schedule={kind:'BILL' as const,mode:'CALENDAR' as const,start:'2026-11-01',amount:'2000000',changes:[]},change=vi.fn();
 const view=render(<WorkSwitch value={schedule} language="en" onChange={change}/>);
 expect(screen.queryByRole('button')).not.toBeInTheDocument();
 view.rerender(<WorkSwitch value={{...schedule,kind:'SALARY'}} language="en" onChange={change}/>);
 fireEvent.change(screen.getByLabelText('Last paid work day'),{target:{value:'2026-11-10'}});
 fireEvent.click(screen.getByRole('button',{name:'Stop salary'}));
 expect(change).toHaveBeenCalledWith(false,'2026-11-10');
});

const profileId='22222222-2222-4222-8222-222222222222', spareId='33333333-3333-4333-8333-333333333333';
const pendingKey=`orbis.expense-profiles.pending.v1:${id}:${id}`;
const baseProfile={id:profileId,categoryId:id,name:'Old payee',schedule:{kind:'BILL' as const,mode:'ONCE' as const,start:'2026-11-01',amount:'10000',changes:[]},opening:'0',openingDate:'2026-11-01'};
const baseState=(profiles:ProfileState['profiles']=[baseProfile]):ProfileState=>({categories:[{id,name:'Salary'},{id:spareId,name:'Spare'}],profiles,payments:[]});
function fixture(initial:ProfileState, fail?: (command:ProfileCommand)=>void) {
 let state=initial;
 const post=vi.fn().mockResolvedValue(null), changed=vi.fn(), lock=vi.fn();
 const calls:ProfileCommand[]=[];
 const gateway=async <T,>(_operation:string, input:unknown):Promise<T>=>{
   const command=input as ProfileCommand;calls.push(command);fail?.(command);
   state=await runProfiles(state,command,post);
   return structuredClone(state) as T;
 };
 const props={company:id,userId:id,language:'en' as const,gateway,onBack:vi.fn(),onChanged:changed,onLock:lock,blocked:false};
 return {props,calls,post,changed,lock,state:()=>state};
}
it('restores the original pending payment across remount and only clears it after acceptance',async()=>{
 let fail=true;
 const f=fixture(baseState(), c=>{ if(c.action==='pay'&&fail){fail=false;throw Error('offline');} });
 vi.spyOn(window,'confirm').mockReturnValue(true);
 const view=render(<ExpenseProfiles {...f.props}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}));
 fireEvent.change(screen.getByLabelText('Profile payment amount'),{target:{value:'20.50'}});
 fireEvent.change(screen.getByLabelText('Profile payment method'),{target:{value:'bank'}});
 fireEvent.click(screen.getByRole('button',{name:'Save payment'}));
 await screen.findByText('Resolve the previous save first.');
 const attempt=JSON.parse(sessionStorage.getItem(pendingKey)!);
 expect(attempt.payment).toMatchObject({amount:'2050',method:'bank'});
 expect(f.post).not.toHaveBeenCalled();
 view.unmount();
 render(<ExpenseProfiles {...f.props}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Retry same entry'}));
 await waitFor(()=>expect(f.changed).toHaveBeenCalledOnce());
 expect(f.calls.filter(c=>c.action==='pay')).toEqual([attempt,attempt]);
 expect(f.post).toHaveBeenCalledOnce();
 expect(sessionStorage.getItem(pendingKey)).toBeNull();
});

it('discards invalid recovery drafts and clears definitively rejected payments without claiming a write',async()=>{
 sessionStorage.setItem(pendingKey,'{malformed');
 let first=true;
 const f=fixture(baseState(),c=>{
    if(c.action==='list'&&first){first=false;throw Error('temporarily unavailable');}
    if(c.action==='pay')throw Object.assign(Error('declined'),{code:'23514'});
 });
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles {...f.props}/>);
 await screen.findByText('Could not load accounts. Retry.');
 fireEvent.click(screen.getByRole('button',{name:'Retry'}));
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}));
 expect(screen.queryByRole('button',{name:'Retry same entry'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Profile payment amount'),{target:{value:'12.25'}});
 fireEvent.click(screen.getByRole('button',{name:'Save payment'}));
 await waitFor(()=>expect(f.calls.filter(c=>c.action==='pay')).toHaveLength(1));
 await waitFor(()=>expect(sessionStorage.getItem(pendingKey)).toBeNull());
 expect(screen.queryByText('Resolve the previous save first.')).not.toBeInTheDocument();
 expect(f.post).not.toHaveBeenCalled();
 expect(f.changed).not.toHaveBeenCalled();
});

it('renames and removes only an unused expense category after two confirmations',async()=>{
 const f=fixture(baseState());
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
 const prompt=vi.spyOn(window,'prompt').mockReturnValueOnce(null).mockReturnValueOnce('  Utilities  ');
 render(<ExpenseProfiles {...f.props}/>);
 await screen.findByRole('button',{name:/Old payee/});
 expect(screen.getByRole('button',{name:'Remove Salary'})).toBeDisabled();
 fireEvent.click(screen.getByRole('button',{name:'＋ Category'}));
 expect(f.calls.every(c=>c.action==='list')).toBe(true);
 const spare=screen.getByRole('button',{name:'Remove Spare'}).parentElement!;
 fireEvent.click(within(spare).getByRole('button',{name:'Edit'}));
 await screen.findByRole('button',{name:'Remove Utilities'});
 expect(prompt).toHaveBeenLastCalledWith('Category name','Spare');
 expect(f.state().categories).toContainEqual({id:spareId,name:'Utilities'});
 confirm.mockReturnValueOnce(true).mockReturnValueOnce(false);
 fireEvent.click(screen.getByRole('button',{name:'Remove Utilities'}));
 expect(f.calls.some(c=>c.action==='category-delete')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Remove Utilities'}));
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Remove Utilities'})).not.toBeInTheDocument());
 expect(f.state().profiles).toEqual([baseProfile]);
 expect(f.post).not.toHaveBeenCalled();
});

it('preserves negative opening on profile correction, rejects invalid opening text, and blocks deleting history',async()=>{
 const f=fixture(baseState([{...baseProfile,opening:'-11000'}]));
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles {...f.props}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Old payee.*Advance/}));
 const remove=screen.getByRole('button',{name:'Delete'});
 expect(remove).toBeDisabled();
 fireEvent.click(within(remove.parentElement!).getByRole('button',{name:'Edit'}));
 expect(screen.getByLabelText('Profile opening direction')).toHaveValue('advance');
 expect(screen.getByLabelText('Profile opening amount')).toHaveValue('110.00');
 fireEvent.change(screen.getByLabelText('Profile opening amount'),{target:{value:'invalid'}});
 fireEvent.submit(screen.getByRole('button',{name:'Save'}).closest('form')!);
 await screen.findByText('Check the amount.');
 expect(f.calls.some(c=>c.action==='save')).toBe(false);
 fireEvent.change(screen.getByLabelText('Profile opening amount'),{target:{value:'12.30'}});
 fireEvent.change(screen.getByLabelText('Profile opening date'),{target:{value:'2026-11-02'}});
 confirm.mockReturnValueOnce(false);
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 expect(f.calls.some(c=>c.action==='save')).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(f.changed).toHaveBeenCalledOnce());
 expect(f.state().profiles[0]).toMatchObject({id:profileId,opening:'-1230',openingDate:'2026-11-02'});
 expect(f.post).not.toHaveBeenCalled();
});

it('keeps partial bank payment when a variable bill is voided, and reverses only the chosen payment',async()=>{
 const billId='44444444-4444-4444-8444-444444444444';
 const payId='55555555-5555-4555-8555-555555555555';
 const profile={...baseProfile,schedule:{...baseProfile.schedule,amount:'0',mode:'VARIABLE' as const}};
 const f=fixture({...baseState([profile]),bills:[{id:billId,profileId,date:'2026-11-01',amount:'9000'}],
   payments:[{id:payId,profileId,date:'2026-11-02',amount:'3400',method:'bank'}]});
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles {...f.props}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}));
 expect(screen.getByText('Due: ₹56.00')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Cancel bill'}));
 await screen.findByText('Advance: ₹34.00');
 expect(f.state().bills?.[0]).toMatchObject({id:billId,voided:true});
 expect(f.state().payments[0]).toMatchObject({id:payId,amount:'3400',method:'bank'});
 expect(f.post).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText(/2026-11-02 · ₹34.00/).parentElement!.querySelector('button')!);
 await waitFor(()=>expect(f.post).toHaveBeenCalledOnce());
 expect(f.post).toHaveBeenCalledWith(expect.objectContaining({kind:'reversal',parent:payId,amount:'3400'}));
 await screen.findByText('Due: ₹0.00');
 expect(f.state().payments[0]).toMatchObject({id:payId,voided:true});
});

it('does not post an advance until the extra warning is accepted and preserves its resulting signed balance',async()=>{
 const f=fixture(baseState());
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles {...f.props}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}));
 fireEvent.change(screen.getByLabelText('Profile payment amount'),{target:{value:'0'}});
 fireEvent.click(screen.getByRole('button',{name:'Save payment'}));
 expect(confirm).not.toHaveBeenCalled();
 fireEvent.change(screen.getByLabelText('Profile payment amount'),{target:{value:'120'}});
 confirm.mockReturnValueOnce(false);
 fireEvent.click(screen.getByRole('button',{name:'Save payment'}));
 expect(confirm).toHaveBeenCalledWith(expect.stringContaining('The excess will be an advance'));
 expect(f.post).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Save payment'}));
 await screen.findByText('Advance: ₹20.00');
 expect(f.calls.filter(c=>c.action==='pay')).toEqual([expect.objectContaining({
   company:id,payment:expect.objectContaining({amount:'12000',profileId,allowAdvance:true,method:'cash'}),
 })]);
 expect(f.post).toHaveBeenCalledOnce();
});

it('shows the exact stop and resume dates without rewriting salary work history',async()=>{
 const f=fixture(baseState([{...baseProfile,schedule:{...baseProfile.schedule,kind:'SALARY',mode:'CALENDAR'}}]));
 vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles {...f.props}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}));
 const stopDate=screen.getByLabelText('Last paid work day');
 fireEvent.change(stopDate,{target:{value:'2026-10-30'}});
 fireEvent.click(screen.getByRole('button',{name:'Stop schedule'}));
 await screen.findByText('Check the date.');
 expect(f.calls.some(c=>c.action==='save')).toBe(false);
 fireEvent.change(stopDate,{target:{value:'2026-11-10'}});
 fireEvent.click(screen.getByRole('button',{name:'Stop schedule'}));
 const resumeDate=await screen.findByLabelText('Resume date');
 expect(resumeDate).toHaveAttribute('min','2026-11-11');
 fireEvent.change(resumeDate,{target:{value:'2026-11-16'}});
 fireEvent.click(screen.getByRole('button',{name:'Start schedule'}));
 await screen.findByText('2026-11-16 · Active');
 expect(screen.getByText('2026-11-11 · Stopped')).toBeInTheDocument();
 expect(f.state().profiles[0].schedule.changes).toEqual([
   {date:'2026-11-11',active:false},{date:'2026-11-16',active:true},
 ]);
 expect(f.post).not.toHaveBeenCalled();
});

it('filters inline schedules by their actual category and only clears the caller selection after a confirmed deletion',async()=>{
 const f=fixture(baseState([baseProfile,{...baseProfile,id:spareId,categoryId:spareId,name:'Different category'}]));
 const choose=vi.fn(), confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
 render(<ExpenseProfiles {...f.props} entry={{category:'salary',subcategory:'',payee:'Old payee',onPick:choose}}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}));
 expect(screen.queryByRole('button',{name:/Different category/})).not.toBeInTheDocument();
 expect(choose).toHaveBeenCalledExactlyOnceWith(baseProfile);
 confirm.mockReturnValueOnce(true).mockReturnValueOnce(false);
 fireEvent.click(screen.getByRole('button',{name:'Delete'}));
 expect(f.calls.some(c=>c.action==='delete')).toBe(false);
 expect(choose).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Delete'}));
 await waitFor(()=>expect(choose).toHaveBeenLastCalledWith(null));
 expect(f.calls.filter(c=>c.action==='delete')).toEqual([expect.objectContaining({company:id,id:profileId})]);
 expect(f.state().profiles.map(row=>row.name)).toEqual(['Different category']);
 expect(f.post).not.toHaveBeenCalled();
});

it('R7 records selected schedule dates and category and an opening advance without a cash posting',async()=>{
 const f=fixture(baseState([]))
 render(<ExpenseProfiles {...f.props}/>)
 const categories=await screen.findByText('Manage categories',{selector:'summary'})
 fireEvent.click(categories)
 expect(categories.closest('details')).toHaveAttribute('open')
 expect(categories.closest('details')).toHaveTextContent('Spare')
 fireEvent.click(screen.getByRole('button',{name:'＋ Profile'}))
 fireEvent.change(screen.getByLabelText('Profile name'),{target:{value:'Scheduled supplier'}})
 fireEvent.change(screen.getByLabelText('Profile category'),{target:{value:spareId}})
 fireEvent.change(screen.getByLabelText('Profile amount'),{target:{value:'25'}})
 fireEvent.change(screen.getByLabelText('Schedule start'),{target:{value:'2026-11-03'}})
 fireEvent.change(screen.getByLabelText('Schedule end'),{target:{value:'2026-11-30'}})
 expect(screen.getByLabelText('Schedule end')).toHaveAttribute('min','2026-11-03')
 fireEvent.change(screen.getByLabelText('Schedule end'),{target:{value:''}})
 const opening=screen.getByText('Opening balance',{selector:'summary'})
 fireEvent.click(opening)
 expect(opening.closest('details')).toHaveAttribute('open')
 fireEvent.change(screen.getByLabelText('Profile opening direction'),{target:{value:'advance'}})
 fireEvent.change(screen.getByLabelText('Profile opening amount'),{target:{value:'12.50'}})
 fireEvent.change(screen.getByLabelText('Profile opening date'),{target:{value:'2026-11-04'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await waitFor(()=>expect(f.changed).toHaveBeenCalledOnce())
 expect(f.state().profiles[0]).toMatchObject({categoryId:spareId,opening:'-1250',openingDate:'2026-11-04',schedule:{start:'2026-11-03'}})
 expect(f.state().profiles[0].schedule).not.toHaveProperty('end')
 expect(f.post).not.toHaveBeenCalled()
})

it('R7 retries the same unavailable profile read and discards an unsaved edit without posting',async()=>{
 let fail=true
 const f=fixture(baseState(),command=>{
  if(command.action==='list' && fail){fail=false;throw Error('offline')}
 })
 const back=vi.fn()
 render(<ExpenseProfiles {...f.props} onBack={back}/>)
 fireEvent.click(await screen.findByRole('button',{name:'Retry'}))
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}))
 fireEvent.click(screen.getByRole('button',{name:/List/}).parentElement!.querySelectorAll('button')[1])
 fireEvent.change(screen.getByLabelText('Profile name'),{target:{value:'Unsaved edit'}})
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
 expect(screen.queryByLabelText('Profile name')).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:/List/}))
 expect(screen.getByRole('button',{name:/Old payee/})).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:/Back/}))
 expect(back).toHaveBeenCalledOnce()
 expect(f.calls.some(c=>c.action==='save')).toBe(false)
 expect(f.post).not.toHaveBeenCalled()
})

it('R7 distinguishes the dated variable bill from its later payment and confirms only the latter posts',async()=>{
 const f=fixture(baseState([{...baseProfile,schedule:{...baseProfile.schedule,amount:'0',mode:'VARIABLE'}}]))
 vi.spyOn(window,'confirm').mockReturnValue(true)
 render(<ExpenseProfiles {...f.props}/>)
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}))
 const add=screen.getByText('Add actual bill',{selector:'summary'})
 fireEvent.click(add)
 const details=within(add.closest('details')!)
 fireEvent.change(details.getByLabelText('Bill date'),{target:{value:'2026-11-09'}})
 fireEvent.change(details.getByLabelText('Bill amount'),{target:{value:'90'}})
 fireEvent.click(details.getByRole('button',{name:/Save/}))
 await waitFor(()=>expect(f.state().bills?.[0]).toMatchObject({profileId,date:'2026-11-09',amount:'9000'}))
 expect(f.post).not.toHaveBeenCalled()
 const payment=screen.getByLabelText('Profile payment amount')
 const form=within(payment.closest('form')!)
 fireEvent.change(payment,{target:{value:'35'}})
 fireEvent.change(form.getByLabelText('Date'),{target:{value:'2026-11-10'}})
 fireEvent.click(form.getByRole('button',{name:'Save payment'}))
 await waitFor(()=>expect(f.post).toHaveBeenCalledOnce())
 expect(f.state().payments[0]).toMatchObject({profileId,date:'2026-11-10',amount:'3500'})
 expect(f.state().bills?.[0]).toMatchObject({date:'2026-11-09',amount:'9000'})
})

it('R7 opens salary schedule and unchanged history independently and discards a new draft',async()=>{
 const f=fixture(baseState([{...baseProfile,schedule:{...baseProfile.schedule,kind:'SALARY',mode:'CALENDAR',changes:[{date:'2026-11-04',active:false}]}}]))
 render(<ExpenseProfiles {...f.props} entry={{category:'salary',subcategory:'',payee:'Old payee',onPick:vi.fn()}}/>)
 fireEvent.click(await screen.findByRole('button',{name:'＋ New schedule'}))
 fireEvent.change(screen.getByLabelText('Profile amount'),{target:{value:'18.93'}})
 fireEvent.click(screen.getByRole('button',{name:'Saved schedules'}))
 expect(screen.queryByLabelText('Profile amount')).toBeNull()
 expect(f.state().profiles).toHaveLength(1)
 fireEvent.click(await screen.findByRole('button',{name:/Old payee/}))
 const schedule=screen.getByText('Stop / resume schedule',{selector:'summary'})
 const history=screen.getByText('Work history',{selector:'summary'})
 fireEvent.click(schedule)
 expect(schedule.closest('details')).toHaveAttribute('open')
 expect(history.closest('details')).not.toHaveAttribute('open')
 fireEvent.click(history)
 expect(history.closest('details')).toHaveAttribute('open')
 expect(history.closest('details')).toHaveTextContent('2026-11-04 · Stopped')
 expect(f.calls.every(c=>c.action==='list')).toBe(true)
 expect(f.post).not.toHaveBeenCalled()
})
