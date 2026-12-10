import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Dashboard } from './Dashboard'
import type { Report } from '../accounting/model'
afterEach(cleanup)
it('includes supplier and expense dues in the total to pay without calling them profit',()=>{
 const report:Report={balances:{payable:{opening:'0',movement:'-50000',closing:'-50000'},expense_payable:{opening:'0',movement:'-20000',closing:'-20000'}},ledger_balances:{},parties:[{id:'s',name:'Supplier',kind:'supplier',receivable:'0',payable:'50000'}],entries:[],count:0,as_of:'2026-10-26'}
 const expenses={balances:{},categories:[],entries:[],count:0,bills:[{id:'e',effective_date:'2026-10-01',category:'Rent',payee:'Landlord',amount:'20000',due:'20000'}]}
 const open=vi.fn(),refresh=vi.fn()
 render(<Dashboard language="en" companyName="Shop" report={report} expenses={expenses} onOverview={open} failed={false} onRetry={refresh} onOpen={()=>{}} onBill={()=>{}} partyCount={0} itemCount={0}/>)
 expect(screen.getByText('₹700.00')).toBeInTheDocument();expect(screen.getByRole('button',{name:/Daily summary/})).toBeInTheDocument()
 fireEvent.click(screen.getByRole('button',{name:'To pay'}));expect(open).toHaveBeenCalledWith('payable')
 fireEvent.click(screen.getByRole('button',{name:'Refresh balances'}));expect(refresh).toHaveBeenCalledOnce()
})
it('shows the top three dues, combined liquidity and negative component styling with all drill-downs',()=>{
 const report:Report={balances:{cash:{opening:'0',movement:'-5000',closing:'-5000'},bank:{opening:'0',movement:'1000',closing:'1000'}},ledger_balances:{},parties:[1,4,3,2].map(n=>({id:String(n),name:'Party '+n,kind:'customer',receivable:String(n*10000),payable:'0'})),entries:[],count:0,as_of:'2026-10-29'};const open=vi.fn();const expenses={balances:{},categories:[],bills:[],entries:[],count:0};
 const {container,rerender}=render(<Dashboard language="en" companyName="Shop" report={report} expenses={expenses} onOverview={open} failed={false} onRetry={()=>{}} onOpen={()=>{}} onBill={()=>{}} partyCount={4} itemCount={0}/>);
 expect(container.querySelectorAll('.kh-summary-grid>.kh-metric')).toHaveLength(4);expect(Array.from(container.querySelectorAll('.kh-top-parties>span')).map(row=>row.textContent)).toEqual(['Party 4₹400.00','Party 3₹300.00','Party 2₹200.00']);expect(container.querySelector('.kh-liquidity')).toHaveClass('is-negative');expect(screen.getByRole('button',{name:'Cash'})).toHaveClass('is-negative');fireEvent.click(screen.getByRole('button',{name:'Cash & Bank'}));expect(open).toHaveBeenLastCalledWith('liquidity');fireEvent.click(screen.getByRole('button',{name:'Cash'}));expect(open).toHaveBeenLastCalledWith('cash');fireEvent.click(screen.getByRole('button',{name:'Bank'}));expect(open).toHaveBeenLastCalledWith('bank');fireEvent.click(screen.getByRole('button',{name:'Expense details'}));expect(open).toHaveBeenLastCalledWith('expenses');
 rerender(<Dashboard language="bn" companyName="Shop" report={{...report,balances:{}}} expenses={expenses} onOverview={open} failed={false} onRetry={()=>{}} onOpen={()=>{}} onBill={()=>{}} partyCount={4} itemCount={0}/>);expect(container.querySelector('.kh-liquidity')).toHaveClass('is-positive');
});
it('shows the last three paid expenses by date inside the existing expense summary',()=>{
 const report:Report={balances:{expenses:{opening:'0',movement:'1000',closing:'1000'}},ledger_balances:{},parties:[],entries:[],count:0,as_of:'2026-10-24'};
 const expenses={balances:{},categories:[],bills:[],count:4,entries:[1,2,3,4].map(n=>({id:String(n),effective_date:'2026-10-2'+n,payee:'Payee '+n,category:'Travel',kind:'charge' as const,method:'cash' as const,amount:String(n*100),parent_id:null,reverses_id:null,reference:'E'+n,note:'',reversed:false}))};
 render(<Dashboard language="en" companyName="Shop" report={report} expenses={expenses} onOverview={vi.fn()} failed={false} onRetry={vi.fn()} onOpen={vi.fn()} onBill={vi.fn()} partyCount={0} itemCount={0}/>);
 const card=screen.getByRole('button',{name:'Expense details'});expect(card).toHaveTextContent('Payee 4');expect(card).toHaveTextContent('Payee 3');expect(card).toHaveTextContent('Payee 2');expect(card).not.toHaveTextContent('Payee 1');expect(card).not.toHaveTextContent('2026-10-24');expect(card).not.toHaveTextContent('Travel');
});

it('R7 retries an unavailable dashboard and opens only the explicitly selected report or bill route',()=>{
 const onRetry=vi.fn(),onOpen=vi.fn(),onBill=vi.fn(),onOverview=vi.fn()
 const {container}=render(<Dashboard language="en" companyName="Shop" report={null} expenses={{balances:{},categories:[],entries:[],count:0,bills:[]}} failed onRetry={onRetry} onOpen={onOpen} onBill={onBill} onOverview={onOverview} partyCount={0} itemCount={0}/>)
 const alert=screen.getByRole('alert')
 fireEvent.click(alert.querySelector('button')!)
 expect(onRetry).toHaveBeenCalledOnce()
 expect(onBill).not.toHaveBeenCalled()
 expect(onOverview).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:/Daily summary/}))
 expect(onOpen).toHaveBeenLastCalledWith('reports')
 for(const [i,kind] of ['sale','purchase','expense'].entries()) {
  const button=container.querySelectorAll<HTMLButtonElement>('.kh-quick-actions button')[i]
  fireEvent.click(button)
  expect(onBill).toHaveBeenLastCalledWith(kind)
 }
 for(const [i,route] of ['parties','items','all-ledgers','stock','ledger','bills'].entries()) {
  const button=container.querySelectorAll<HTMLButtonElement>('.kh-module-grid button')[i]
  fireEvent.click(button)
  expect(onOpen).toHaveBeenLastCalledWith(route)
 }
 expect(onBill).toHaveBeenCalledTimes(3)
 expect(onOpen).toHaveBeenCalledTimes(7)
})
