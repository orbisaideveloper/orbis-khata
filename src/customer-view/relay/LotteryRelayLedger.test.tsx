import {cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {exportLedger} from '../../accounting/ledger-export'
import {LotteryRelayLedger,lotteryRelayDays} from './LotteryRelayLedger'
import type {Dataset,Row} from './model'
vi.mock('../../accounting/ledger-export',()=>({exportLedger:vi.fn()}))
vi.mock('../../native/open-document',()=>({reservePdfWindow:()=>undefined}))
const previous = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal')
afterEach(()=>{
 cleanup()
 if(previous) Object.defineProperty(HTMLDialogElement.prototype,'showModal',previous)
 else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal')
})
const base={account:'receivable' as const,date:'2026-12-15'}
const source:Dataset={scope:{module:'lottery',company:'one',party:'party',companyName:'Agency',partyName:'Party'},rows:[
 {...base,id:'opening',date:'2026-12-13',kind:'opening',reference:'',amount:'10000'},
 {...base,id:'bill',kind:'POSTED',reference:'B1',amount:'52650',value:'52650',lotteryDetail:{bill:{quantity:'100',returned:'40',netQuantity:'60',gross:'60000',commission:'7500',tds:'150'}}},
 {...base,id:'p2',kind:'payment',reference:'P2',amount:'-30000',value:'30000',lotteryDetail:{payment:{pwtPaise:'30000'}}},
 {...base,id:'p1',kind:'payment',reference:'P1',amount:'-20000',value:'20000',lotteryDetail:{payment:{cashPaise:'10000',bankPaise:'10000'}}},
 {...base,id:'p3',date:'2026-12-16',kind:'payment',reference:'P3',amount:'-1000',value:'1000',lotteryDetail:{payment:{cashPaise:'1000'}}},
]}
it('groups complete days and keeps day difference separate from the running balance',()=>{
 const {sections}=lotteryRelayDays(source,'2026-12-16')
 expect(sections[0].days.map(d=>[d.date,d.billed,d.paid,d.balance])).toEqual([
  ['2026-12-16',0n,1000n,11650n],['2026-12-15',52650n,50000n,12650n],
 ])
 expect(sections[0].days[1].payments.map(r=>r.id)).toEqual(['p1','p2'])
})
function view(dataset=source,owner?:React.ComponentProps<typeof LotteryRelayLedger>['owner']){
 Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){ this.open=true }})
 render(<LotteryRelayLedger dataset={dataset} through="2026-12-16" language="en" owner={owner}/>)
}
it('numbers distinct payments only on a multiple-payment date and keeps exact tender amounts',()=>{
 view()
 fireEvent.click(screen.getByRole('button',{name:'15/12/26'}))
 const card=within(screen.getByRole('dialog',{name:'Day details'}))
 expect(card.getByRole('heading',{name:/Payment 1/})).toHaveTextContent('₹200.00')
 expect(card.getByRole('heading',{name:/Payment 2/})).toHaveTextContent('₹300.00')
 expect(card.getByText('Net commission').parentElement).toHaveTextContent('₹73.50')
 expect(card.getByText('Today’s bill').parentElement).toHaveTextContent('₹526.50')
 expect(card.getByText('Day difference').parentElement).toHaveTextContent('₹26.50')
 fireEvent.click(screen.getByRole('button',{name:'16/12/26'}))
 expect(card.queryByRole('heading',{name:/Payment 1/})).toBeNull()
 expect(card.getByRole('heading',{name:/^Payment /})).toHaveTextContent('₹10.00')
})
it('shows missing details in historical v1 copies instead of assuming cash or inventing a breakdown',()=>{
 const rows:Row[]=source.rows.map(({lotteryDetail,...row})=>row)
 view({...source,rows})
 fireEvent.click(screen.getByRole('button',{name:'15/12/26'}))
 expect(screen.getByText('Bill breakdown is unavailable in this copy.')).toBeVisible()
 expect(screen.getAllByText('Payment methods are unavailable in this copy.')).toHaveLength(2)
 expect(screen.queryByText('Cash')).toBeNull()
})

it('limits the customer to 20 calendar days while retaining earlier money in the running balance',()=>{
 const dataset={...source,rows:[...source.rows,
  {...base,id:'older-bill',date:'2026-11-26',kind:'POSTED',reference:'Old',amount:'20000'},
  {...base,id:'first-in-range',date:'2026-11-27',kind:'payment',reference:'Early',amount:'-5000'},
  {...base,id:'future',date:'2026-12-17',kind:'POSTED',reference:'Future',amount:'90000'},
 ]}
 view(dataset)
 expect(screen.getByText('Last 20 days')).toBeVisible()
 expect(screen.queryByRole('button',{name:'26/11/26'})).toBeNull()
 const first=screen.getByRole('button',{name:'27/11/26'})
 expect(first.closest('tr')).toHaveTextContent('₹150.00')
 expect(screen.queryByRole('button',{name:'17/12/26'})).toBeNull()
 expect(screen.queryByRole('button',{name:'More dates'})).toBeNull()
 expect(screen.getByText('Closing balance:').closest('p')).toHaveTextContent('₹266.50')
})
it('lets the owner use a different period and shows saved times only in the owner detail',()=>{
 const time='2026-12-15T10:30:00+05:30'
 view(source,{from:'2026-12-15',times:{p1:time}})
 const row=screen.getByRole('button',{name:'15/12/26'})
 expect(row.closest('tr')).toHaveTextContent('₹126.50')
 fireEvent.click(row)
 const card=within(screen.getByRole('dialog',{name:'Day details'}))
 expect(card.getByText('10:30 am IST')).toHaveAttribute('datetime',time)
 expect(card.getByText('Balance').parentElement).toHaveTextContent('₹126.50')
 expect(screen.queryByText('Last 20 days')).toBeNull()
})

it('exports the earliest applicable date when the owner has no lower bound',async()=>{
 const unordered:Dataset={...source,rows:[...source.rows.slice(1),
  {...base,id:'future',date:'2026-12-17',kind:'POSTED',reference:'Future',amount:'20000'},
  source.rows[0],
 ]}
 view(unordered,{})
 expect(screen.getByText('All entries through 16/12/26')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Save PDF'}))
 await vi.waitFor(()=>expect(exportLedger).toHaveBeenCalledWith(expect.objectContaining({
  from:'13/12/26',to:'16/12/26',
 }), 'pdf',undefined))
})

it('restores earlier posted rows on widening the date range without counting the previous receipt twice', () => {
 const dataset:Dataset={...source,rows:[
  {...base,id:'dec19-bill',date:'2026-12-19',kind:'POSTED',reference:'B19',amount:'255100'},
  {...base,id:'dec19-payment',date:'2026-12-19',kind:'payment',reference:'P19',amount:'-50000'},
  {...base,id:'dec21-bill',date:'2026-12-21',kind:'POSTED',reference:'B21',amount:'250200'},
 ]}
 const renderLedger=(from:string)=><LotteryRelayLedger dataset={dataset} through="2026-12-21" language="en" owner={{from}}/>
 const {rerender}=render(renderLedger('2026-12-21'))
 expect(screen.queryByRole('button',{name:'19/12/26'})).toBeNull()
 expect(screen.getByRole('button',{name:'21/12/26'}).closest('tr')).toHaveTextContent('₹4,553.00')
 rerender(renderLedger('2026-12-15'))
 expect(screen.getByRole('button',{name:'19/12/26'}).closest('tr')).toHaveTextContent(/₹2,551\.00.*₹500\.00.*₹2,051\.00/u)
 expect(screen.getByRole('button',{name:'21/12/26'}).closest('tr')).toHaveTextContent('₹4,553.00')
})

it('routes only the owner date to the correction screen; recipient dialog remains read-only',()=>{
 const openDate=vi.fn()
 view(source,{onOpenDate:openDate,from:'2026-12-15'})
 fireEvent.click(screen.getByRole('button',{name:'15/12/26'}))
 expect(openDate).toHaveBeenCalledWith('2026-12-15')
 expect(screen.queryByRole('dialog',{name:'Day details'})).toBeNull()
 cleanup()
 view(source)
 fireEvent.click(screen.getByRole('button',{name:'15/12/26'}))
 expect(screen.getByRole('dialog',{name:'Day details'})).toBeVisible()
 expect(screen.queryByRole('button',{name:/^(Edit|Save)$/})).toBeNull()
 expect(openDate).toHaveBeenCalledTimes(1)
})
