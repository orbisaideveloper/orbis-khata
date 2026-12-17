import {afterEach,expect,it} from 'vitest'
import {restoreBill,retainBill,clearBill} from './recovery'
import type {KhataOperation} from '../accounting/server-gateway'
const id='11111111-1111-4111-8111-111111111111'
const bill:KhataOperation={operation:'inventory-post',input:{id,company:id,kind:'purchase',date:'2026-10-25',code:'',name:'',unit:'',party:id,reference:'বাংলা বিল',note:'',lines:[{item:id,warehouse:id,to:null,quantity:'3000000',rate:'3333',unit_rate:'33.33333333'}]}}
afterEach(()=>sessionStorage.clear())
it('restores the exact bill only for its owner and clears it after a confirmed response',()=>{retainBill('owner',bill);expect(restoreBill('owner')).toEqual(bill);expect(restoreBill('another')).toBeNull();clearBill('owner');expect(restoreBill('owner')).toBeNull()})
it('rejects changed, malformed and oversized recovery data',()=>{for(const raw of ['%xx','x'.repeat(196609),encodeURIComponent(JSON.stringify({version:'orbis.khata.data.v1',...bill,input:{...bill.input,note:'<script>'}}))]){sessionStorage.setItem('khata-bill-recovery-v1:owner',raw);expect(restoreBill('owner')).toBeNull()}})

const other='22222222-2222-4222-8222-222222222222'
const savedInvoice = (kind: 'sale' | 'purchase'): KhataOperation => ({
    operation: 'workspace',
    input: {company:id, action:'invoice-save', command:{company:id, action:'bill',
        bill:{...bill.input, kind}, paid:'1250', account:'cash', roundoff:'0'},
        ...(kind==='purchase'?{production:true}:{})},
})
const expenseInvoice: KhataOperation = { operation:'workspace', input:{company:id,action:'invoice-save',command:{
    company:id,action:'expense',id,command:{id,company:id,date:'2026-10-25',kind:'charge',
        amount:'10000',category:'Power',payee:'Power company',method:'bank',parent:null,reference:'1',note:''},
    discount:'0',lines:[{description:'Power',quantity:'1000000',rate:'10000',unit_rate:'100',unit:''}],
}}}
it.each([savedInvoice('sale'),savedInvoice('purchase'),expenseInvoice])('preserves the validated invoice-save envelope exactly (%#)',invoice=>{
    retainBill('owner',invoice)
    expect(restoreBill('owner')).toEqual(invoice)
    expect(restoreBill('another')).toBeNull()
    clearBill('owner')
    expect(restoreBill('owner')).toBeNull()
})
it('rejects an unrelated workspace action and an invoice with mismatched companies',()=>{
    const invoice=savedInvoice('sale')
    for(const operation of [
        {operation:'workspace',input:{company:id,action:'settings'}},
        {...invoice,input:{...invoice.input,company:other}},
    ] satisfies KhataOperation[]) {
        expect(()=>retainBill('owner',operation)).toThrow('INVALID_BILL')
        sessionStorage.setItem('khata-bill-recovery-v1:owner',encodeURIComponent(JSON.stringify({version:'orbis.khata.data.v1',...operation})))
        expect(restoreBill('owner')).toBeNull()
    }
})
