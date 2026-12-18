import {cleanup,fireEvent,render,screen,within} from '@testing-library/react'
import {afterEach,expect,it} from 'vitest'
import {LotteryRelayLedger,lotteryRelayDays} from './LotteryRelayLedger'
import type {Dataset,Row} from './model'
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
function view(dataset=source){
 Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){ this.open=true }})
 render(<LotteryRelayLedger dataset={dataset} through="2026-12-16" language="en"/>)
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
