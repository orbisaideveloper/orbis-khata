import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ItemMaster, PartyMaster } from './Masters'
import { demoMasters, demoRequest, resetDemo, saveDemoItem, saveDemoParty, deleteDemoParty, deleteDemoItem, readDeviceLocalSnapshot, restoreDeviceLocalSnapshot } from './store'
import { emptyPartyDetails, type DemoParty } from './master-model'
import type { Report } from '../accounting/model'
const company='11111111-1111-4111-8111-111111111111'
beforeEach(resetDemo);afterEach(()=>{cleanup();vi.restoreAllMocks()})
it('requires only item name and unit; optional code/rate stay empty and the list shows the name once',()=>{
 const changed=vi.fn(),props={language:'en' as const,company,onChanged:changed}
 const view=render(<ItemMaster {...props} items={[]}/>)
 fireEvent.click(screen.getByRole('button',{name:/Add item/}))
 expect(screen.getByLabelText('Name')).toBeRequired();expect(screen.getByLabelText('Unit')).toBeRequired()
 expect(screen.getByLabelText('Code (optional)')).not.toBeRequired();expect(screen.getByLabelText('Rate (optional)')).not.toBeRequired()
 fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Milk'}});fireEvent.change(screen.getByLabelText('Unit'),{target:{value:'litre'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 const items=demoMasters(company).items;expect(items).toHaveLength(1);expect(items[0]).toMatchObject({name:'Milk',code:'',default_rate:null})
 view.rerender(<ItemMaster {...props} items={items}/>);expect(screen.getAllByText('Milk')).toHaveLength(1)
})
it('adds optional code and default rate later without making another item',()=>{
 const item={id:crypto.randomUUID(),company,name:'Milk',unit:'litre',code:'',default_rate:null};saveDemoItem(item)
 render(<ItemMaster language="en" company={company} items={demoMasters(company).items} onChanged={()=>{}}/>)
 fireEvent.click(screen.getByRole('button',{name:'Edit: Milk'}))
 fireEvent.change(screen.getByLabelText('Code (optional)'),{target:{value:'M1'}});fireEvent.change(screen.getByLabelText('Rate (optional)'),{target:{value:'75'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 expect(demoMasters(company).items).toEqual([{...item,code:'M1',default_rate:'7500'}])
})
it('saves contact, credit terms and an old balance without recording new income',async()=>{
 render(<PartyMaster language="en" company={company} parties={[]} onChanged={()=>{}}/>)
 fireEvent.click(screen.getByRole('button',{name:/Add party/}))
 for(const [label,value]of [['Name','Trader'],['Phone number','9876543210'],['Address','Krishnanagar'],['Credit limit (optional)','10000'],['Credit days (optional)','30']]as const)fireEvent.change(screen.getByLabelText(label),{target:{value}})
 fireEvent.change(screen.getByLabelText('Opening balance'),{target:{value:'due'}})
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'500'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 const party=demoMasters(company).parties[0];expect(party).toMatchObject({phone:'9876543210',address:'Krishnanagar',credit_limit:'1000000',credit_days:30,opening_amount:'50000',opening_side:'due'})
 const report=await demoRequest<Report>('report',{company,from:'2026-01-01',to:'2099-12-31',offset:0,party:party.id})
 expect(report.parties[0].receivable).toBe('50000');expect(report.entries).toHaveLength(0);expect(report.balances.sales).toBeUndefined();expect(report.opening_entries).toHaveLength(1)
 expect(Object.values(report.balances).reduce((n,r)=>n+BigInt(r!.closing),0n)).toBe(0n)
})
it.each([['customer','due','receivable','50000'],['customer','advance','receivable','-50000'],['supplier','due','payable','-50000'],['supplier','advance','payable','50000']]as const)('keeps %s %s on the correct side',async(kind,side,account,amount)=>{
 const party:DemoParty={id:crypto.randomUUID(),company,name:'Trader',kind,receivable:'0',payable:'0',...emptyPartyDetails,opening_side:side,opening_amount:'50000',opening_date:'2026-10-01'};saveDemoParty(party)
 const report=await demoRequest<Report>('report',{company,from:'2026-10-01',to:'2026-10-25',offset:0,party:party.id})
 expect(report.balances[account]?.closing).toBe(amount);expect(report.balances.sales).toBeUndefined();expect(report.balances.purchases).toBeUndefined()
})
it('settles an old expense payable without recognizing that old expense again',async()=>{
 const party:DemoParty={id:crypto.randomUUID(),company,name:'Power',kind:'expense',receivable:'0',payable:'0',...emptyPartyDetails,opening_side:'due',opening_amount:'10000',opening_date:'2026-10-01'};saveDemoParty(party)
 await demoRequest('expense-post',{id:crypto.randomUUID(),company,date:'2026-10-25',kind:'payment',amount:'4000',category:'Power',payee:'Power',method:'bank',parent:party.id,reference:'',note:''})
 const report=await demoRequest<Report>('report',{company,from:'2026-10-01',to:'2026-10-25',offset:0,party:null})
 expect(report.balances.expenses).toBeUndefined();expect(report.balances.expense_payable?.closing).toBe('-6000');expect(report.balances.bank?.closing).toBe('-4000')
})

it('requires two confirmations before deleting unused demo masters and keeps used parties',async()=>{
 const party:DemoParty={id:crypto.randomUUID(),company,name:'Unused customer',kind:'customer',receivable:'0',payable:'0',...emptyPartyDetails};saveDemoParty(party)
 const confirm=vi.spyOn(window,'confirm').mockReturnValue(false),changed=vi.fn();render(<PartyMaster language="en" company={company} parties={demoMasters(company).parties} onChanged={changed}/>)
 fireEvent.click(screen.getByRole('button',{name:'Delete: Unused customer'}));expect(demoMasters(company).parties).toHaveLength(1);confirm.mockReturnValue(true);fireEvent.click(screen.getByRole('button',{name:'Delete: Unused customer'}));expect(demoMasters(company).parties).toHaveLength(0);expect(changed).toHaveBeenCalledOnce();cleanup()
 const used={...party,id:crypto.randomUUID(),name:'Used customer'};saveDemoParty(used);await demoRequest('post',{id:crypto.randomUUID(),company,party:used.id,kind:'sale',date:'2026-10-25',amount:'100',method:'cash',reference:'',note:'',reverses:null})
 render(<PartyMaster language="en" company={company} parties={demoMasters(company).parties} onChanged={changed}/>);fireEvent.click(screen.getByRole('button',{name:'Delete: Used customer'}));expect(screen.getByRole('alert')).toBeInTheDocument();expect(demoMasters(company).parties).toHaveLength(1)
 expect(()=>deleteDemoParty('other',used.id)).toThrow('PARTY_NOT_ACCESSIBLE')
})
it('deletes unused items but rejects an item with stock history',async()=>{
 const item={id:crypto.randomUUID(),company,name:'Unused item',unit:'piece',code:'',default_rate:null};saveDemoItem(item);vi.spyOn(window,'confirm').mockReturnValue(true);render(<ItemMaster language="en" company={company} items={demoMasters(company).items} onChanged={()=>{}}/>);fireEvent.click(screen.getByRole('button',{name:'Delete: Unused item'}));expect(demoMasters(company).items).toHaveLength(0);cleanup()
 const used={...item,id:crypto.randomUUID(),name:'Stock item'};saveDemoItem(used);const supplier:DemoParty={id:crypto.randomUUID(),company,name:'Supplier',kind:'supplier',receivable:'0',payable:'0',...emptyPartyDetails};saveDemoParty(supplier)
 const report=await demoRequest<{warehouses:{id:string}[]}>('inventory-report',{company,from:'2026-10-01',to:'2026-10-25',offset:0});await demoRequest('inventory-post',{id:crypto.randomUUID(),company,kind:'purchase',date:'2026-10-25',code:'',name:'',unit:'',party:supplier.id,reference:'',note:'',lines:[{item:used.id,warehouse:report.warehouses[0].id,to:null,quantity:'1000000',rate:'100'}]})
 expect(()=>deleteDemoItem(company,used.id)).toThrow('ITEM_IN_USE');expect(()=>deleteDemoItem('other',used.id)).toThrow('ITEM_NOT_ACCESSIBLE')
})
it('requires reviewed confirmation for changing an existing opening balance and preserves it when cancelled',()=>{const party:DemoParty={id:crypto.randomUUID(),company,name:'Opening trader',kind:'supplier',receivable:'0',payable:'0',...emptyPartyDetails};saveDemoParty(party);const saved=demoMasters(company).parties[0];const changed=vi.fn();const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);render(<PartyMaster language="en" company={company} parties={[saved]} onChanged={changed}/>);fireEvent.click(screen.getByRole('button',{name:'Edit: Opening trader'}));fireEvent.change(screen.getByLabelText('Opening balance'),{target:{value:'due'}});fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'6500.00'}});fireEvent.change(screen.getByLabelText('Balance date'),{target:{value:'2026-10-01'}});fireEvent.click(screen.getByRole('button',{name:'Save'}));expect(demoMasters(company).parties[0].opening_amount).toBe('0');expect(changed).not.toHaveBeenCalled();confirm.mockReturnValue(true);fireEvent.click(screen.getByRole('button',{name:'Save'}));expect(demoMasters(company).parties[0].opening_amount).toBe('650000');expect(changed).toHaveBeenCalledOnce();});
it('highlights an existing normalized party and prevents a duplicate save without changing its bills',async()=>{
 const existing:DemoParty={id:crypto.randomUUID(),company,name:'Sample Trader',kind:'customer',receivable:'0',payable:'0',...emptyPartyDetails,phone:'+91 55501 23456'};saveDemoParty(existing);
 render(<PartyMaster language="en" company={company} parties={[existing]} onChanged={()=>{}}/>);fireEvent.click(screen.getByRole('button',{name:/Add party/}));
 fireEvent.change(screen.getByLabelText('Name'),{target:{value:' sample  trader '}});fireEvent.change(screen.getByLabelText('Phone number'),{target:{value:'5550123456'}});
 expect(screen.getByText('Matching party already exists')).toBeVisible();fireEvent.click(screen.getByRole('button',{name:'Save'}));expect(await screen.findByRole('alert')).toHaveTextContent('already exist');expect(demoMasters(company).parties).toHaveLength(1);
});

it('keeps deleted master identities through a snapshot round trip', () => {
 const party: DemoParty = { id: crypto.randomUUID(), company, name: 'Unused', kind: 'customer', receivable: '0', payable: '0', ...emptyPartyDetails }
 const item = { id: crypto.randomUUID(), company, name: 'Unused', unit: 'piece', code: '', default_rate: null }
 saveDemoParty(party)
 saveDemoItem(item)
 deleteDemoParty(company, party.id)
 deleteDemoItem(company, item.id)
 const snapshot = readDeviceLocalSnapshot()
 resetDemo()
 restoreDeviceLocalSnapshot(snapshot)
 expect(readDeviceLocalSnapshot().deletedMasters).toEqual([
  { company, id: party.id, kind: 'party' },
  { company, id: item.id, kind: 'item' },
 ])
 expect(demoMasters(company)).toEqual({ parties: [], items: [] })
})

it('R7 cancels the selected item edit without changing the stock master',()=>{
 const stock={id:crypto.randomUUID(),company,name:'Rice feed',unit:'kg',code:'F-1',default_rate:'7000'}
 saveDemoItem(stock)
 const changed=vi.fn()
 render(<ItemMaster language="en" company={company} items={demoMasters(company).items} onChanged={changed}/>)
 fireEvent.click(screen.getByRole('button',{name:'Edit: Rice feed'}))
 fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Not stored'}})
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
 expect(screen.queryByLabelText('Name')).toBeNull()
 expect(demoMasters(company).items).toEqual([stock])
 expect(changed).not.toHaveBeenCalled()
})

it('R7 stores the email and selected two-way party opening account without posting income',async()=>{
 render(<PartyMaster language="en" company={company} parties={[]} onChanged={()=>{}}/>)
 fireEvent.click(screen.getByRole('button',{name:/Add party/}))
 fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Two-way trader'}})
 fireEvent.change(screen.getByLabelText('Category'),{target:{value:'both'}})
 const rel=screen.getByRole('combobox',{name:/Relation/i})
 fireEvent.change(rel,{target:{value:'payable'}})
 fireEvent.change(screen.getByLabelText(/email/i),{target:{value:'fixture@example.test'}})
 fireEvent.change(screen.getByLabelText('Opening balance'),{target:{value:'due'}})
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'25.50'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 const p=demoMasters(company).parties[0]
 expect(p).toMatchObject({email:'fixture@example.test',kind:'both',opening_account:'payable',opening_amount:'2550'})
 const report=await demoRequest<Report>('report',{company,from:'2026-01-01',to:'2099-12-31',offset:0,party:p.id})
 expect(report.entries).toHaveLength(0)
 expect(report.parties[0].payable).toBe('2550')
})

it('R7 filters item and party searches, then cancels the exact contact editor without altering saved data',()=>{
 const supplier:DemoParty={...emptyPartyDetails,id:crypto.randomUUID(),company,name:'Grain merchant',kind:'supplier',receivable:'0',payable:'0',phone:'+91 55501 01234'}
 const customer:DemoParty={...supplier,id:crypto.randomUUID(),name:'Milk buyer',kind:'customer',phone:'5550201234'}
 const grain={id:crypto.randomUUID(),company,name:'Grain sack',unit:'kg',code:'SKU-221',default_rate:'25000'}
 const bottle={...grain,id:crypto.randomUUID(),name:'Milk bottle',code:'SKU-772'}
 for(const party of [supplier,customer])saveDemoParty(party)
 for(const item of [grain,bottle])saveDemoItem(item)
 const changed=vi.fn(),onCancelCreate=vi.fn()
 const view=render(<ItemMaster language="en" company={company} items={demoMasters(company).items} onChanged={changed}/>)
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'SKU-772'}})
 expect(screen.getByText('Milk bottle · SKU-772')).toBeVisible()
 expect(screen.queryByText('Grain sack')).toBeNull()
 view.unmount()
 render(<PartyMaster language="en" company={company} parties={demoMasters(company).parties} onChanged={changed} onCancelCreate={onCancelCreate}/>)
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'Grain merchant'}})
 expect(screen.queryByText('Milk buyer')).toBeNull()
 expect(screen.getByRole('link',{name:supplier.phone})).toHaveAttribute('href','tel:+915550101234')
 fireEvent.click(screen.getByRole('button',{name:'Edit: Grain merchant'}))
 fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Not stored'}})
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
 expect(onCancelCreate).toHaveBeenCalledOnce()
 expect(demoMasters(company).parties).toEqual(expect.arrayContaining([expect.objectContaining({id:supplier.id,name:supplier.name}),expect.objectContaining({id:customer.id,name:customer.name})]))
 expect(changed).not.toHaveBeenCalled()
})

it('acceptance selects the existing exact party from duplicate suggestions without creating another identity',()=>{
 const existing:DemoParty={...emptyPartyDetails,id:crypto.randomUUID(),company,name:'Sample Trader',kind:'customer',receivable:'0',payable:'0',phone:'5550123456'}
 saveDemoParty(existing)
 const onCreated=vi.fn(),onChanged=vi.fn()
 const props={language:'en' as const,company,parties:[existing],onChanged}
 const view=render(<PartyMaster {...props} onCreated={onCreated}/>)
 function matchingSuggestion(){
  fireEvent.click(screen.getByRole('button',{name:/Add party/}))
  fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Sample Trader'}})
  fireEvent.change(screen.getByLabelText('Phone number'),{target:{value:existing.phone}})
  return screen.getByRole('button',{name:'Sample Trader · '+existing.phone+' · '+existing.id.slice(-6)})
 }
 fireEvent.click(matchingSuggestion())
 expect(onCreated).toHaveBeenCalledExactlyOnceWith(existing)
 expect(demoMasters(company).parties).toEqual([expect.objectContaining({id:existing.id})])
 expect(onChanged).not.toHaveBeenCalled()
 view.unmount()
 render(<PartyMaster {...props}/>)
 fireEvent.click(matchingSuggestion())
 expect(screen.getByRole('heading',{name:'Edit'})).toBeVisible()
 expect(screen.getByLabelText('Name')).toHaveValue(existing.name)
 expect(screen.getByLabelText('Phone number')).toHaveValue(existing.phone)
 expect(demoMasters(company).parties).toHaveLength(1)
})
