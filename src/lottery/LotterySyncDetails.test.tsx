import { LotteryLanguage } from './language';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LotterySyncDetails } from './LotterySyncDetails';
import type { AccountingSellerWorkingRecord } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore';
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes';
const record = {key:'isolated-row',partyId:'seller',occurredAt:'2026-11-15',syncState:'ERROR'} as AccountingSellerWorkingRecord;
const workspace = {parties:[{id:'seller',name:'Synthetic seller'}]} as LotteryWorkspace;
afterEach(cleanup);
it('reveals the existing failed local party/date without deleting or retrying records',()=>{
 const before=JSON.stringify(record);
 render(<LotterySyncDetails label="Sync error" records={[record]} workspace={workspace} warning={null}/>);
 const dot=screen.getByRole('button',{name:'Accounting local sync status'});
 expect(dot).toHaveAttribute('data-sync','pending');
 expect(screen.queryByRole('region')).toBeNull();fireEvent.click(dot);
 expect(screen.getByText('Synthetic seller')).toBeInTheDocument();expect(screen.getByText(/2026-11-15 · ERROR/)).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/delete|reset|retry/i})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Close'}));expect(screen.queryByRole('region')).toBeNull();expect(JSON.stringify(record)).toBe(before);
});
it('keeps a genuinely synced indicator green and reports storage warnings without raw error details',()=>{
 const view=render(<LotterySyncDetails label="Synced" records={[]} workspace={workspace} warning={null}/>);
 expect(screen.getByRole('button',{name:'Accounting local sync status'})).toHaveAttribute('data-sync','ok');
 view.rerender(<LotterySyncDetails label="Storage warning" records={[]} workspace={workspace} warning="private-driver-error"/>);
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}));
 expect(screen.getByText('Local recovery storage needs attention.')).toBeInTheDocument();expect(screen.queryByText('private-driver-error')).toBeNull();
});

it('opens a centered accessible dialog, shows only safe errors, and reviews the exact row',async()=>{
 const review=vi.fn().mockResolvedValue(true);
 render(<LotterySyncDetails label="Sync error" records={[record]} workspace={workspace} warning={null} onReview={review} readFailure={async()=> 'SELLER_DRAFT_CONFLICT'}/>);
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}));
 const modal=await screen.findByRole('dialog',{name:'Local sync details'});
 expect(modal.parentElement).toBe(document.body);
 expect(await screen.findByText('SELLER_DRAFT_CONFLICT')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Close'}).textContent).toBe('×');
 fireEvent.click(screen.getByRole('button',{name:'Review entry'}));
 await waitFor(()=>expect(review).toHaveBeenCalledWith(record));
 await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
});
it('preserves the dialog when current save blocks review and never exposes unknown raw errors',async()=>{
 render(<LotterySyncDetails label="Sync error" records={[record]} workspace={workspace} warning={null} onReview={async()=>false} readFailure={async()=> 'private payload'}/>);
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}));
 fireEvent.click(screen.getByRole('button',{name:'Review entry'}));
 await screen.findByRole('status');expect(screen.getByRole('dialog')).toBeInTheDocument();expect(screen.queryByText('private payload')).toBeNull();
 fireEvent(screen.getByRole('dialog'),new Event('cancel',{bubbles:true,cancelable:true}));
 expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
 ['bn','হিসাবের সিঙ্কের অবস্থা','সিঙ্কের অবস্থা','সিঙ্কে সমস্যা','ত্রুটি'],
 ['hi','खाते की सिंक स्थिति','सिंक की स्थिति','सिंक में समस्या','त्रुटि'],
 ['en','Accounting local sync status','Sync status','Sync error','ERROR'],
] as const)('shows popup heading, summary and row state in selected language %s',(language,button,heading,summary,state)=>{
 render(<LotteryLanguage.Provider value={language}><LotterySyncDetails label="Sync error" records={[record]} workspace={workspace} warning={null}/></LotteryLanguage.Provider>);
 fireEvent.click(screen.getByRole('button',{name:button}));
 expect(screen.getByRole('heading',{name:heading})).toBeInTheDocument();
 expect(screen.getByText(summary,{selector:'.lottery-sync-summary'})).toBeInTheDocument();
 expect(screen.getByText(`2026-11-15 · ${state}`)).toBeInTheDocument();
});

it('R7 publishes only the exact reviewed recovery outcome with no automatic retry',async()=>{
 const scoped={...record,row:{dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'2'}} as AccountingSellerWorkingRecord
 const onRecover=vi.fn().mockResolvedValue('confirmed')
 render(<LotterySyncDetails label="Sync error" records={[scoped]} workspace={workspace} warning={null} onRecover={onRecover}/>)
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}))
 expect(onRecover).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Retry save'}))
 await screen.findByText('The server entry is confirmed. No duplicate was posted.')
 expect(onRecover).toHaveBeenCalledExactlyOnceWith(scoped,'retry')
})

it('explains missing stock without offering remote recovery on a device-local Seller row',async()=>{
 const onInspect=vi.fn()
 const onRecover=vi.fn()
 const onReview=vi.fn().mockResolvedValue(true)
 const scoped={...record,row:{dispatchQuantity:'500',morningReturnQuantity:'30',dayReturnQuantity:'20',eveningReturnQuantity:'50',commissionRupees:'50'}} as AccountingSellerWorkingRecord
 render(<LotterySyncDetails label="Sync error" records={[scoped]} workspace={workspace} warning={null}
  deviceLocal onInspect={onInspect} onRecover={onRecover} onReview={onReview} readFailure={async()=> 'NEGATIVE_STOCK'}/>)
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}))
 expect(await screen.findByText(/Bill not posted: not enough ticket stock/)).toBeVisible()
 expect(screen.getByText(/Server recovery does not apply/)).toBeVisible()
 expect(screen.queryByRole('button',{name:'Retry save'})).toBeNull()
 expect(onInspect).not.toHaveBeenCalled()
 expect(onRecover).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Review entry'}))
 expect(onReview).toHaveBeenCalledExactlyOnceWith(scoped)
})

it('distinguishes a posted bill from a differing local pending copy for the same day',()=>{
 const scoped={...record,syncState:'PENDING' as const}
 const posted={...workspace,sales:[{status:'POSTED',partyId:scoped.partyId,occurredAt:scoped.occurredAt}]} as unknown as LotteryWorkspace
 render(<LotterySyncDetails label="Pending sync (1)" records={[scoped]} workspace={posted} warning={null} deviceLocal/>)
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}))
 expect(screen.getByRole('heading',{name:'Phone entry status'})).toBeVisible()
 expect(screen.getByText('Phone working copies (1)',{selector:'.lottery-sync-summary'})).toBeVisible()
 expect(screen.queryByText('Pending sync (1)')).toBeNull()
 expect(screen.getByText(/A posted bill for this date is in the ledger/)).toBeVisible()
 expect(screen.getByText(/not the customer delivery status/)).toBeVisible()
})

it('keeps server pending counts distinct from phone working copies', () => {
 render(<LotteryLanguage.Provider value="bn"><LotterySyncDetails label="Pending sync (2)" records={[]} workspace={workspace} warning={null}/></LotteryLanguage.Provider>);
 fireEvent.click(screen.getByRole('button', {name:'হিসাবের সিঙ্কের অবস্থা'}));
 expect(screen.getByText('সিঙ্কের অপেক্ষায় (2)', {selector:'.lottery-sync-summary'})).toBeVisible();
 expect(screen.queryByText('ফোনের কাজের কপি (2)')).not.toBeInTheDocument();
});

it.each([
 ['SELLER_FINAL_CONFLICT', 'The local entry and server version differ. Review the entry first.'],
 ['KHATA_BUSY', 'The earlier save was not confirmed. Open the entry to check the message.'],
] as const)('explains the safe recovery reason %s', async (code, message) => {
 render(<LotterySyncDetails label="Sync error" records={[record]} workspace={workspace} warning={null} readFailure={async()=>code}/>);
 fireEvent.click(screen.getByRole('button', {name:'Accounting local sync status'}));
 expect(await screen.findByText(message)).toBeVisible();
 expect(screen.getByText(code)).toBeVisible();
});
