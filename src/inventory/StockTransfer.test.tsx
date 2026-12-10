import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {StockTransfer} from './StockTransfer';
import {BookServicesContext,type BookServices} from '../books-services';
import type {InventoryReport} from './model';
const company='11111111-1111-4111-8111-111111111111',item='22222222-2222-4222-8222-222222222222',source='33333333-3333-4333-8333-333333333333',dest='44444444-4444-4444-8444-444444444444';
const data={items:[{id:item,name:'Feed',unit:'kg',code:'F'}],warehouses:[{id:source,name:'Main',code:'M'},{id:dest,name:'Other',code:'O'}],stocks:[{item,warehouse:source,closing:'20000000',opening:'0',incoming:'0',outgoing:'0'}],documents:[],count:0} satisfies InventoryReport;
afterEach(()=>{cleanup();sessionStorage.clear();});
function mount(productionEnabled=true,request=vi.fn(async()=>null)){const changed=vi.fn();render(<BookServicesContext.Provider value={{request} as unknown as BookServices}><StockTransfer company={company} userId="owner" language="en" data={data} to="2026-10-01" onChanged={changed} productionEnabled={productionEnabled} blocked={false}/></BookServicesContext.Provider>);return {request,changed};}
function fill(){fireEvent.change(screen.getByLabelText('Item'),{target:{value:item}});fireEvent.change(screen.getByLabelText('Quantity'),{target:{value:'15'}});}
it('routes directly to the existing production command with one selected default godown',async()=>{const {request}=mount();expect(screen.getByLabelText('Source godown')).toHaveValue(source);fill();expect(screen.getByText('Current stock: 20 kg')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByText('Saved.');expect(request).toHaveBeenCalledWith('workspace',expect.objectContaining({action:'production',kind:'input',item,warehouse:source,quantity:'15000000'}));});
it('transfers between godowns and does not expose Production when disabled',async()=>{const {request}=mount(false);expect(screen.queryByRole('option',{name:'Production'})).not.toBeInTheDocument();fill();fireEvent.change(screen.getByLabelText('Destination godown'),{target:{value:dest}});fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByText('Saved.');expect(request).toHaveBeenCalledWith('inventory-post',expect.objectContaining({kind:'transfer',lines:[{item,warehouse:source,to:dest,quantity:'15000000',rate:'0'}]}));});
it('creates an optional named godown without an opening expense or stock entry',async()=>{const {request}=mount(false);fireEvent.click(screen.getByText('+ Create godown'));fireEvent.change(screen.getByLabelText('Godown name'),{target:{value:'Shop'}});fireEvent.click(screen.getByRole('button',{name:'Add godown'}));await screen.findByText('Saved.');expect(request).toHaveBeenCalledWith('inventory-post',expect.objectContaining({kind:'warehouse',name:'Shop',lines:[]}));expect(request).toHaveBeenCalledTimes(1);});
it('retries the exact uncertain transfer ID after remount instead of posting again',async()=>{const request=vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue(null);mount(true,request);fill();fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByRole('button',{name:'Retry same entry'});const first=request.mock.calls[0];cleanup();mount(true,request);fireEvent.click(screen.getByRole('button',{name:'Retry same entry'}));await waitFor(()=>expect(request).toHaveBeenCalledTimes(2));expect(request.mock.calls[1]).toEqual(first);});

it('clears a stale destination when switching source and sends only the reviewed date and route',async()=>{
 const {request}=mount(true)
 const mode=screen.getByRole('combobox',{name:'Send to'})
 fireEvent.change(mode,{target:{value:'warehouse'}})
 fireEvent.change(screen.getByLabelText('Destination godown'),{target:{value:dest}})
 fireEvent.change(screen.getByLabelText('Source godown'),{target:{value:dest}})
 expect(screen.getByLabelText('Destination godown')).toHaveValue('')
 expect(request).not.toHaveBeenCalled()
 fireEvent.change(screen.getByLabelText('Destination godown'),{target:{value:source}})
 fireEvent.change(screen.getByLabelText('Date'),{target:{value:'2026-09-25'}})
 fill()
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await screen.findByText('Saved.')
 expect(request).toHaveBeenCalledExactlyOnceWith('inventory-post',expect.objectContaining({
   company,kind:'transfer',date:'2026-09-25',lines:[{item,warehouse:dest,to:source,quantity:'15000000',rate:'0'}]
 }))
})
