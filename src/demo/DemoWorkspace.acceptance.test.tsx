import {useState} from 'react'
import {cleanup, fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {BookServicesContext,type BookServices} from '../books-services'
import {BooksNavigation,type BooksPage} from '../books-navigation'
import {defaultSettings} from '../accounting/workspace-contract'
import {today} from '../accounting/model'
import {DemoWorkspace} from './DemoWorkspace'

const company='11111111-1111-4111-8111-111111111111'
const party='22222222-2222-4222-8222-222222222222'
const invoice='33333333-3333-4333-8333-333333333333'
const name='Synthetic company'
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();vi.useRealTimers()})
function fixture(start:BooksPage){
 const day=today()
 const receipt={id:invoice,company,party_id:party,party_name:'Contract supplier',kind:'purchase',effective_date:day,amount_minor:'2450',debit_account:'inventory',credit_account:'payable',reversed:false,reference:'ACC-501',note:'Scoped report'}
 const bill={id:invoice,company,party,party_name:receipt.party_name,kind:'purchase',date:day,reference:receipt.reference,total:'2450',lines:[]}
 let failure=false, removed=false
 const request=vi.fn(async(op:string,input:Record<string,unknown>):Promise<unknown>=>{
  if(op==='companies')return [{id:company,name}]
  if(op==='masters')return {items:[],parties:[]}
  if(op==='workspace'&&input.action==='settings')return defaultSettings()
  if(op==='workspace'&&input.action==='detail')return {voucher:receipt,bill,payments:[],company_name:name,party_name:receipt.party_name,item_names:{}}
  if(op==='workspace'&&input.action==='correct'){removed=true;return {ok:true}}
  if(op==='report'){
   if(failure){failure=false;throw new Error('Synthetic read failure')}
   return {entries:removed?[]:[receipt],balances:{},ledger_balances:{},parties:[],count:removed?0:1,as_of:day}
  }
  if(op==='inventory-report')return {items:[],warehouses:[],stocks:[],documents:removed?[]:[bill],count:removed?0:1}
  if(op==='expense-report')return {entries:[],balances:{},categories:[],bills:[],count:0}
  return []
 })
 const services={request} as unknown as BookServices
 function View(){
  const [page,open]=useState<BooksPage>(start)
  return <BookServicesContext.Provider value={services}><BooksNavigation.Provider value={{page,open}}><DemoWorkspace language="en"/></BooksNavigation.Provider></BookServicesContext.Provider>
 }
 render(<View/>)
 return {request,receipt,failNext:()=>{failure=true}}
}

it.each([
 ['2027-01-01T06:00:00Z','2026-12-31'],
 ['2027-01-15T06:00:00Z','2027-01-14'],
] as const)('acceptance overview-specific error Home returns to the same scoped dashboard after a report read failure (%s)',async(clock,previousDay)=>{
 vi.setSystemTime(new Date(clock))
 const {request,failNext}=fixture('home')
 fireEvent.click(await screen.findByRole('button',{name:'Cash & Bank'}))
 await screen.findByRole('heading',{name:'Cash / Bank'})
 // Yesterday always changes the initial month-to-date range, including its first day.
 const priorCalls=request.mock.calls.length
 failNext()
 fireEvent.click(screen.getByRole('button',{name:'Yesterday'}))
 const error=await screen.findByRole('alert')
 expect(request.mock.calls.slice(priorCalls)).toContainEqual(['report',{
  company,from:previousDay,to:previousDay,offset:0,party:null,
 }])
 expect(error).toHaveTextContent('Could not load balances')
 fireEvent.click(within(error).getByRole('button',{name:'Home'}))
 expect(await screen.findByRole('heading',{name:'At a glance'})).toBeVisible()
 expect(screen.getByLabelText('Company')).toHaveValue(company)
 expect(request.mock.calls.some(([,input])=>input.action==='correct')).toBe(false)
})

it.each(['reports','bills'] as const)('acceptance %s report correction refreshes the parent once and removes only the corrected voucher',async initial=>{
 vi.spyOn(window,'confirm').mockReturnValue(true)
 const {request,receipt}=fixture(initial)
 const view=await screen.findByRole('region',{name:'Business reports'})
 if(initial==='reports')fireEvent.click(within(view).getByRole('button',{name:'Bill register'}))
 fireEvent.click(await within(view).findByRole('button',{name:receipt.reference}))
 const dialog=await screen.findByRole('dialog',{name:'Entry details'})
 await within(dialog).findByText(/Scoped report|ACC-501/)
 const reads=request.mock.calls.filter(([op,args])=>op==='report'&&args.company===company).length
 fireEvent.click(within(dialog).getByRole('button',{name:'Delete'}))
 await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Entry details'})).toBeNull())
 expect(window.confirm).toHaveBeenCalledTimes(2)
 expect(request.mock.calls.filter(([,a])=>a.action==='correct')).toEqual([
  ['workspace',expect.objectContaining({company,target:invoice,replacement:null})],
 ])
 expect(await screen.findByText('No bills in this period.')).toBeVisible()
 expect(request.mock.calls.filter(([op,args])=>op==='report'&&args.company===company).length).toBeGreaterThan(reads)
})
