import {afterEach,it,expect,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {DailyStockistEntry} from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailyStockistEntry';
import type {LotteryWorkspace,LotteryDailyStockistEntryIdentity} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes';
const day='2026-11-01',party={id:'stockist',name:'Test stockist',partyType:'STOCKIST',ticketRatePaise:'100'};
const workspace={organization:{tdsRateBps:0},parties:[party],stockistEntries:[],sales:[],draftSales:[]} as unknown as LotteryWorkspace;
afterEach(()=>{cleanup();vi.useRealTimers();localStorage.clear();});
it('does not retry a failed unchanged row forever and retains it for manual retry',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const save=vi.fn().mockRejectedValue(new Error('Save rejected'));
 render(<DailyStockistEntry organizationId="org" workspace={workspace} onSave={save}/>);
 fireEvent.change(screen.getByLabelText('Test stockist purchase',{exact:true}),{target:{value:'100'}});
 fireEvent.change(screen.getByLabelText('Test stockist morning return',{exact:true}),{target:{value:'20'}});
 await act(async()=>{await vi.advanceTimersByTimeAsync(800);});
 expect(save).not.toHaveBeenCalled();
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledTimes(1);
 expect(screen.getByRole('alert')).toHaveTextContent('Save rejected');
 expect(screen.getByText('Not saved')).toBeInTheDocument();
 await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
 expect(save).toHaveBeenCalledTimes(1);
 expect(screen.getByLabelText('Test stockist morning return',{exact:true})).toHaveValue('20');
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledTimes(2);
 await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
 expect(save).toHaveBeenCalledTimes(2);
});
it('shows a nonblocking mismatch and saves a stockist return with no seller entry',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const entry={id:'entry',partyId:'stockist',occurredAt:day,purchaseQuantity:'100',morningReturnQuantity:'20',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'};
 const save=vi.fn().mockResolvedValue(entry as unknown as LotteryDailyStockistEntryIdentity);
 const props={organizationId:'org',workspace,onSave:save};
 const view=render(<DailyStockistEntry {...props}/>);
 fireEvent.change(screen.getByLabelText('Test stockist purchase',{exact:true}),{target:{value:'100'}});
 fireEvent.change(screen.getByLabelText('Test stockist morning return',{exact:true}),{target:{value:'20'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledWith(expect.objectContaining({purchaseQuantity:'100',morningReturnQuantity:'20',expectedStockistRevision:{id:null,version:0}}));
 view.rerender(<DailyStockistEntry {...props} workspace={{...workspace,stockistEntries:[entry]} as unknown as LotteryWorkspace}/>);
 expect(screen.getByLabelText('Return reconciliation')).toHaveAttribute('data-mismatch','true');
 expect(screen.getByText('Mismatch. Stockist entries can still be saved.')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Save table'})).toBeEnabled();
});

it('preserves a newer edit made while the earlier save is in flight',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 let complete!:(value:LotteryDailyStockistEntryIdentity)=>void;
 const first=new Promise<LotteryDailyStockistEntryIdentity>(resolve=>{complete=resolve;});
 const save=vi.fn().mockReturnValueOnce(first).mockResolvedValue({id:'entry'});
 render(<DailyStockistEntry organizationId="org" workspace={workspace} onSave={save}/>);
 fireEvent.change(screen.getByLabelText('Test stockist purchase',{exact:true}),{target:{value:'100'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 fireEvent.change(screen.getByLabelText('Test stockist morning return',{exact:true}),{target:{value:'30'}});
 await act(async()=>{await vi.advanceTimersByTimeAsync(800);});
 expect(save).toHaveBeenCalledTimes(1);
 await act(async()=>{complete({id:'entry'} as unknown as LotteryDailyStockistEntryIdentity);await first;});
 await act(async()=>{await vi.advanceTimersByTimeAsync(800);});
 expect(save).toHaveBeenCalledTimes(1);
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledTimes(2);
 expect(save.mock.calls[1][0]).toMatchObject({purchaseQuantity:'100',morningReturnQuantity:'30'});
 expect(screen.getByLabelText('Test stockist morning return',{exact:true})).toHaveValue('30');
 expect(screen.getByText('Saved',{exact:true})).toBeInTheDocument();
 await act(async()=>{await vi.advanceTimersByTimeAsync(4000);});
 expect(save).toHaveBeenCalledTimes(2);
});

it('replaces an acknowledged clean row with a newer Ledger projection without writing again',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const original={id:'entry',partyId:party.id,occurredAt:day,purchaseQuantity:'100',morningReturnQuantity:'10',dayReturnQuantity:'4',eveningReturnQuantity:'2',commissionPaise:'0'};
 const save=vi.fn().mockResolvedValue(original);
 const props={organizationId:'org',workspace:{...workspace,stockistEntries:[original]} as unknown as LotteryWorkspace,onSave:save};
 const view=render(<DailyStockistEntry {...props}/>);
 const morning=()=>screen.getByLabelText('Test stockist morning return',{exact:true});
 fireEvent.change(morning(),{target:{value:'12'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledWith(expect.objectContaining({morningReturnQuantity:'12',expectedStockistRevision:{id:'entry',version:0}}));
 const corrected={...original,correctionVersion:1,morningReturnQuantity:'25',dayReturnQuantity:'7',commissionPaise:'150'};
 view.rerender(<DailyStockistEntry {...props} workspace={{...workspace,stockistEntries:[corrected]} as unknown as LotteryWorkspace}/>);
 expect(morning()).toHaveValue('25');
 expect(screen.getByLabelText('Test stockist day return',{exact:true})).toHaveValue('7');
 expect(screen.getByText(/Total return 34 · Net purchase 66/)).toBeInTheDocument();
 const date=screen.getByLabelText('Entry date for all stockists');
 fireEvent.change(date,{target:{value:'2026-11-02'}});
 fireEvent.change(date,{target:{value:day}});
 expect(morning()).toHaveValue('25');
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));await vi.advanceTimersByTimeAsync(1000);});
 expect(save).toHaveBeenCalledTimes(1);
});

it('refreshes clean stockists while leaving a different interrupted save pending',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const other={...party,id:'other',name:'Other stockist'};
 const original={id:'entry',partyId:party.id,occurredAt:day,purchaseQuantity:'100',morningReturnQuantity:'5',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'};
 const otherEntry={...original,id:'other-entry',partyId:other.id};
 let rejectSave!:(reason:Error)=>void;
 const pending=new Promise<LotteryDailyStockistEntryIdentity>((_,reject)=>{rejectSave=reject});
 const save=vi.fn().mockReturnValue(pending);
 const originalWorkspace={...workspace,parties:[party,other],stockistEntries:[original,otherEntry]} as unknown as LotteryWorkspace;
 const props={organizationId:'org',workspace:originalWorkspace,onSave:save};
 const view=render(<DailyStockistEntry {...props}/>);
 const morning=(name:string)=>screen.getByLabelText(name+' morning return',{exact:true});
 fireEvent.change(morning(party.name),{target:{value:'12'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledTimes(1);
 view.rerender(<DailyStockistEntry {...props} workspace={{...originalWorkspace,stockistEntries:[{...original,morningReturnQuantity:'7'},{...otherEntry,morningReturnQuantity:'18'}]} as unknown as LotteryWorkspace}/>);
 expect(morning(party.name)).toHaveValue('12');
 fireEvent.change(screen.getByRole('combobox',{name:'Stockist'}),{target:{value:other.id}});
 expect(morning(other.name)).toHaveValue('18');
 await act(async()=>{rejectSave(new Error('Connection interrupted'));await pending.catch(()=>{});});
 fireEvent.change(screen.getByRole('combobox',{name:'Stockist'}),{target:{value:party.id}});
 expect(morning(party.name)).toHaveValue('12');
 expect(screen.getByText('Not saved',{exact:true})).toBeInTheDocument();
 await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});
 expect(save).toHaveBeenCalledTimes(1);
});

it.each([undefined,0])('does not auto-write an older recovered draft (revision %s) over Ledger',async(revision)=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const canonical={id:'entry',partyId:party.id,occurredAt:day,purchaseQuantity:'100',morningReturnQuantity:'25',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',correctionVersion:1};
 const key=`orbis.khata.lottery.pending-stockist-row.org.${party.id}.${day}`;
 localStorage.setItem(key,JSON.stringify({partyId:party.id,purchaseQuantity:'100',morningReturnQuantity:'12',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'0',correctionVersion:revision,saved:true,pending:true}));
 const save=vi.fn().mockResolvedValue(canonical);
 const confirmation=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
 try {
  render(<DailyStockistEntry organizationId="org" workspace={{...workspace,stockistEntries:[canonical]} as unknown as LotteryWorkspace} onSave={save}/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Test stockist morning return',{exact:true})).toHaveValue('12');
  expect(screen.getByLabelText('Return reconciliation')).toHaveTextContent('Stockist 25');
  expect(JSON.parse(localStorage.getItem(key)??'null')).toMatchObject({morningReturnQuantity:'12',pending:true});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('The older draft was not auto-saved');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({morningReturnQuantity:'12'}));
 } finally {
  confirmation.mockRestore();
 }
});

it('does not display an older save acknowledgement over a newer projected correction',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const original={id:'entry',partyId:party.id,occurredAt:day,purchaseQuantity:'100',morningReturnQuantity:'10',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'};
 let acknowledge!:(entry:LotteryDailyStockistEntryIdentity)=>void;
 const inflight=new Promise<LotteryDailyStockistEntryIdentity>(resolve=>{acknowledge=resolve;});
 const save=vi.fn().mockReturnValue(inflight);
 const view=render(<DailyStockistEntry organizationId="org" workspace={{...workspace,stockistEntries:[original]} as unknown as LotteryWorkspace} onSave={save}/>);
 const morning=()=>screen.getByLabelText('Test stockist morning return',{exact:true});
 fireEvent.change(morning(),{target:{value:'12'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenCalledTimes(1);
 view.rerender(<DailyStockistEntry organizationId="org" workspace={{...workspace,stockistEntries:[{...original,correctionVersion:1,morningReturnQuantity:'25'}]} as unknown as LotteryWorkspace} onSave={save}/>);
 expect(morning()).toHaveValue('12');
 await act(async()=>{acknowledge(original);await inflight;});
 expect(morning()).toHaveValue('25');
 expect(screen.getByText('Saved',{exact:true})).toBeInTheDocument();
 await act(async()=>{await vi.advanceTimersByTimeAsync(1200);});
 expect(save).toHaveBeenCalledTimes(1);
});

it('keeps an unsaved stockist edit and tells the user to refresh on a server revision conflict',async()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(day+'T10:00:00Z'));
 const save=vi.fn().mockRejectedValue(Object.assign(new Error('STOCKIST CORRECTION CONFLICT'),{code:'STOCKIST_CORRECTION_CONFLICT'}));
 render(<DailyStockistEntry organizationId="org" workspace={workspace} onSave={save}/>);
 const purchase=screen.getByLabelText('Test stockist purchase',{exact:true});
 fireEvent.change(purchase,{target:{value:'100'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(screen.getByRole('alert')).toHaveTextContent('Your edit was not saved. Refresh and review');
 expect(purchase).toHaveValue('100');
 expect(screen.getByText('Not saved')).toBeInTheDocument();
 await act(async()=>{await vi.advanceTimersByTimeAsync(4000);});
 expect(save).toHaveBeenCalledOnce();
});

it('refreshes the Stockist Table exactly once after distinct serial save outcomes',async()=>{
 const other={...party,id:'other',name:'Other stockist'};
 const save=vi.fn().mockResolvedValueOnce({id:'entry'}).mockRejectedValueOnce(new Error('Second entry not confirmed'));
 const refresh=vi.fn().mockResolvedValue(true);
 render(<DailyStockistEntry organizationId="org" workspace={{...workspace,parties:[party,other]} as LotteryWorkspace} onSave={save} onRefreshAfterTable={refresh}/>);
 fireEvent.click(screen.getByRole('button',{name:'Table view'}));
 fireEvent.change(screen.getByLabelText('Test stockist purchase',{exact:true}),{target:{value:'100'}});
 fireEvent.change(screen.getByLabelText('Other stockist purchase',{exact:true}),{target:{value:'200'}});
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Save table'}));});
 expect(save).toHaveBeenNthCalledWith(1,expect.objectContaining({partyId:party.id,purchaseQuantity:'100'}),true);
 expect(save).toHaveBeenNthCalledWith(2,expect.objectContaining({partyId:other.id,purchaseQuantity:'200'}),true);
 expect(refresh).toHaveBeenCalledOnce();
 expect(screen.getByRole('alert')).toHaveTextContent('Second entry not confirmed');
 expect(screen.getByText('Saved',{exact:true})).toBeInTheDocument();
 expect(screen.getByText('Not saved',{exact:true})).toBeInTheDocument();
 expect(screen.getByLabelText('Other stockist purchase',{exact:true})).toHaveValue('200');
});
