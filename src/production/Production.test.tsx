import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {Production} from './Production';
import type {InventoryReport} from '../inventory/model';
function productionFixture():InventoryReport{return {items:[{id:'feed',name:'Feed',code:'F',unit:'bag'},{id:'milk',name:'Milk',code:'M',unit:'litre'}],warehouses:[{id:'w',name:'Main',code:'W'}],stocks:[],count:3,documents:['purchase','production-input','production-output'].map((kind,index)=>({id:String(index),company:'c',kind:kind as InventoryReport['documents'][number]['kind'],date:'2026-10-01',code:'',name:'',unit:'',party:null,reference:'',note:'Test',lines:[{item:index===2?'milk':'feed',warehouse:'w',to:null,quantity:'500000000',rate:index===0?'5000':'0'}],total:index===0?'2500000':'0',reversed:false,party_name:null}))};}

import {saveWorkspacePending} from '../accounting/workspace-pending';
import {BookServicesContext,type BookServices} from '../books-services';
const company='11111111-1111-4111-8111-111111111111',userId='production-owner',request=vi.fn(),changed=vi.fn(),retry=vi.fn();
let result:{data:{inventory:ReturnType<typeof productionFixture>}|null;failed:boolean;retry:()=>void};
vi.mock('../accounting/use-business-report',()=>({useBusinessReport:()=>result}));
beforeEach(()=>{sessionStorage.clear();vi.clearAllMocks();request.mockResolvedValue({ok:true});const inventory=productionFixture();inventory.items=inventory.items.map(i=>({...i,id:i.id==='feed'?company:'22222222-2222-4222-8222-222222222222'}));inventory.warehouses[0].id=company;for(const d of inventory.documents)for(const l of d.lines){l.item=l.item==='feed'?company:'22222222-2222-4222-8222-222222222222';l.warehouse=company;}result={data:{inventory},failed:false,retry};});
afterEach(()=>{vi.unstubAllGlobals();cleanup();vi.restoreAllMocks();});
function mount(language:'en'|'bn'|'hi'='en'){return render(<BookServicesContext.Provider value={{request} as unknown as BookServices}><Production {...{company,userId,language}} to="2026-10-31" version={0} onChanged={changed}/></BookServicesContext.Provider>);}
function fill(){fireEvent.change(screen.getByLabelText('Item'),{target:{value:company}});fireEvent.change(screen.getByLabelText('Quantity'),{target:{value:'1'}});fireEvent.change(screen.getByLabelText('Note'),{target:{value:'Feed'}});}
it('saves directly once with exact units and no review step',async()=>{let finish!:(value:unknown)=>void;request.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));mount();expect(screen.getByText(/₹50[.]00/u)).toBeInTheDocument();fill();const form=screen.getByRole('button',{name:'Save'}).closest('form')!;fireEvent.submit(form);fireEvent.submit(form);expect(request).toHaveBeenCalledTimes(1);expect(request.mock.calls[0][1]).toMatchObject({kind:'input',quantity:'1000000',note:'Feed'});finish({ok:true});await screen.findByText('Saved.');expect(changed).toHaveBeenCalledOnce();expect(sessionStorage).toHaveLength(0);});
it('preserves an uncertain output and retries the identical command',async()=>{request.mockRejectedValueOnce(new Error('network'));mount();fireEvent.change(screen.getByLabelText('Type'),{target:{value:'output'}});fireEvent.change(screen.getByLabelText('Item'),{target:{value:'22222222-2222-4222-8222-222222222222'}});fireEvent.change(screen.getByLabelText('Quantity'),{target:{value:'2'}});fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByText('Save not confirmed. Retry this same entry.');expect(screen.queryByRole('button',{name:'Edit'})).not.toBeInTheDocument();const original=request.mock.calls[0][1];fireEvent.click(screen.getByRole('button',{name:'Retry same entry'}));await screen.findByText('Saved.');expect(request.mock.calls[1][1]).toEqual(original);expect(original).toMatchObject({kind:'output',note:'Production entry'});});
it('restores the same owner/company request and permits editing after server rejection',async()=>{const p={company,action:'production',id:crypto.randomUUID(),date:'2026-10-01',kind:'input',item:company,warehouse:company,quantity:'1000000',note:'Feed'};saveWorkspacePending(userId+':production',company,p);request.mockRejectedValueOnce({code:'P0001',reason:'INSUFFICIENT_PRODUCTION_STOCK'});mount();fireEvent.click(screen.getByRole('button',{name:'Retry same entry'}));await screen.findByText('Insufficient raw material in this godown on this date.');fireEvent.click(screen.getByRole('button',{name:'Edit'}));expect(screen.getByRole('button',{name:'Save'})).toBeInTheDocument();expect(sessionStorage).toHaveLength(0);});
it('blocks invalid entries and unavailable safe-retry storage and handles report failure',async()=>{result.failed=true;const view=mount();fireEvent.click(screen.getByRole('button',{name:'Retry'}));expect(retry).toHaveBeenCalledOnce();view.unmount();result.failed=false;const data=result.data;result.data=null;const loading=mount();expect(screen.getByText('Loading…')).toBeInTheDocument();loading.unmount();result.data=data;mount();fireEvent.submit(screen.getByRole('button',{name:'Save'}).closest('form')!);expect(screen.getByText('Check date, item and quantity.')).toBeInTheDocument();fill();const blockedWrite=vi.fn(()=>{throw new Error('blocked');});vi.stubGlobal('sessionStorage',{setItem:blockedWrite});fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByText('Save not confirmed. Retry this same entry.');expect(blockedWrite).toHaveBeenCalledOnce();expect(request).not.toHaveBeenCalled();});
it.each(['bn','hi'] as const)('renders localized zero-output and unknown-cost accounts in %s',language=>{result.data!.inventory.documents=[];mount(language);expect(screen.getByRole('heading',{level:2})).toBeInTheDocument();expect(screen.getAllByText('—').length).toBeGreaterThan(0);});
it('exposes missing cost and excludes raw items when choosing the first output',()=>{const inventory=result.data!.inventory;inventory.documents=inventory.documents.filter(d=>d.kind!=='purchase'&&d.kind!=='production-output');mount();expect(screen.getByRole('alert')).toHaveTextContent('historical stock');fireEvent.change(screen.getByLabelText('Type'),{target:{value:'output'}});expect(screen.queryByRole('option',{name:'Feed (bag)'})).not.toBeInTheDocument();});

it.each([['en','Stock transfer','Production Input','Production Output','Source godown','Receiving godown'],['bn','স্টক ট্রান্সফার','প্রোডাকশন ইনপুট','প্রোডাকশন আউটপুট','যে গোডাউন থেকে কাঁচামাল যাবে','যে গোডাউনে দুধ জমবে'],['hi','स्टॉक ट्रांसफर','प्रोडक्शन इनपुट','प्रोडक्शन आउटपुट','कच्चा माल भेजने वाला गोदाम','दूध प्राप्त करने वाला गोदाम']] as const)('labels production transfers and warehouse direction in %s', (language,heading,input,output,source,destination)=>{
 mount(language);expect(screen.getByRole('heading',{name:heading})).toBeInTheDocument();const option=screen.getByRole('option',{name:input});expect(screen.getByLabelText(source)).toBeInTheDocument();fireEvent.change(option.parentElement!,{target:{value:'output'}});expect(screen.getByRole('option',{name:output})).toBeInTheDocument();expect(screen.getByLabelText(destination)).toBeInTheDocument();
});

it('shows scoped stock only as a hint, updates godown and clears on output switch without submitting it',()=>{
 const inventory=result.data!.inventory;inventory.warehouses.push({id:'33333333-3333-4333-8333-333333333333',name:'Other',code:'O'});inventory.stocks=[{item:company,warehouse:company,opening:'0',incoming:'12500000',outgoing:'0',closing:'12500000'},{item:company,warehouse:'33333333-3333-4333-8333-333333333333',opening:'0',incoming:'3000000',outgoing:'0',closing:'3000000'}];mount();const quantity=screen.getByLabelText('Quantity');expect(quantity).toHaveAttribute('placeholder','');fireEvent.change(screen.getByLabelText('Item'),{target:{value:company}});expect(quantity).toHaveAttribute('placeholder','Stock (2026-10-31): 12.5 bag');expect(quantity).toHaveValue('');fireEvent.change(screen.getByLabelText('Source godown'),{target:{value:'33333333-3333-4333-8333-333333333333'}});expect(quantity).toHaveAttribute('placeholder','Stock (2026-10-31): 3 bag');fireEvent.change(quantity,{target:{value:'1'}});expect(quantity).toHaveValue('1');expect(request).not.toHaveBeenCalled();fireEvent.change(screen.getByLabelText('Type'),{target:{value:'output'}});fireEvent.change(screen.getByLabelText('Item'),{target:{value:'22222222-2222-4222-8222-222222222222'}});expect(screen.getByLabelText('Quantity')).toHaveAttribute('placeholder','Stock (2026-10-31): 0 litre');
});

it('R7 opens production history without a write and retains the chosen authorized production date',async()=>{
 mount()
 const history=screen.getByText('Production history',{selector:'summary'})
 expect(history.closest('details')).not.toHaveAttribute('open')
 fireEvent.click(history)
 expect(history.closest('details')).toHaveAttribute('open')
 expect(history.closest('details')).toHaveTextContent('2026-10-01 · Production Input')
 expect(request).not.toHaveBeenCalled()
 fill()
 const date=screen.getByLabelText('Date')
 fireEvent.change(date,{target:{value:'2099-12-31'}})
 const form=screen.getByRole('button',{name:'Save'}).closest('form')!
 fireEvent.submit(form)
 expect(screen.getByText('Check date, item and quantity.')).toBeVisible()
 expect(request).not.toHaveBeenCalled()
 fireEvent.change(date,{target:{value:'2026-10-18'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await screen.findByText('Saved.')
 expect(request).toHaveBeenCalledExactlyOnceWith('workspace',expect.objectContaining({
  action:'production',company,kind:'input',date:'2026-10-18',quantity:'1000000',
 }))
})
