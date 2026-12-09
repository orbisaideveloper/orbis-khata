import { expect,it } from 'vitest'
import { khataOperation } from './server-gateway'
import { expenseCommand } from './expense-model'
const base={id:'11111111-1111-4111-8111-111111111111',company:'22222222-2222-4222-8222-222222222222',date:'2026-10-01',kind:'charge',amount:'100',category:'Rent',payee:'Owner',method:'cash',parent:null,reference:'R1',note:''}
const operation=(input:unknown)=>khataOperation({version:'orbis.khata.data.v1',operation:'expense-post',input})
it('accepts direct cash, bank and unpaid expenses and only explicit linked payments',()=>{
  for(const method of ['cash','bank',null])expect(operation({...base,method})).not.toBeNull()
  expect(operation({...base,kind:'payment',parent:base.id})).not.toBeNull()
  expect(operation({...base,kind:'reversal',method:null,parent:base.id,note:'Correction'})).not.toBeNull()
})
it.each([{amount:'0'},{amount:'1.2'},{amount:'-1'},{amount:'1000000000000'},{date:'2026-02-30'},{company:'bad'},{owner_id:'forged'},{kind:'payment'},{kind:'reversal'},{method:'credit-card'},{category:' '},{note:'x'.repeat(501)}])('rejects invalid expense input %j',change=>{
  expect(operation({...base,...change})).toBeNull()
})
it('bounds expense report queries and refuses ownership overrides',()=>{
  const envelope={version:'orbis.khata.data.v1',operation:'expense-report',input:{company:base.company,from:base.date,to:base.date,offset:0}}
  expect(khataOperation(envelope)).not.toBeNull()
  for(const change of [{offset:-1},{offset:1.2},{from:'2026-11-01'},{owner:'forged'}])expect(khataOperation({...envelope,input:{...envelope.input,...change}})).toBeNull()
  expect(expenseCommand(null)).toBeNull()
})

const line = {description:'Supplies',quantity:'2000000',rate:'50',unit:'box'}
const bill = (lines: unknown, command: unknown = base) =>
  khataOperation({version:'orbis.khata.data.v1',operation:'expense-bill',input:{command,lines}})

it('accepts the exact sum of multiple invoice lines, including an explicitly free line', () => {
  const lines = [line,{description:'Free sample',quantity:'1000000',rate:'0',unit:'each'}]
  expect(bill(lines)).toEqual({operation:'expense-bill',input:{command:base,lines}})
  expect(bill(lines,{...base,amount:'101'})).toBeNull()
  expect(bill(lines,{...base,amount:'99'})).toBeNull()
  expect(bill([{...line,unit_rate:'0.50'}])).not.toBeNull()
  expect(bill([{...line,unit_rate:'unreadable decimal'}])).toBeNull()
})

it.each([
  ['missing lines', null], ['no lines', []], ['more than 50 lines', Array.from({length:51},()=>line)],
  ['null line', [null]], ['extra line data', [{...line,extra:'not a bill field'}]],
  ['numeric description', [{...line,description:12}]], ['blank description', [{...line,description:' '}]],
  ['long description', [{...line,description:'x'.repeat(121)}]], ['numeric quantity', [{...line,quantity:2}]],
  ['zero quantity', [{...line,quantity:'0'}]], ['fractional quantity', [{...line,quantity:'1.5'}]],
  ['numeric rate', [{...line,rate:50}]], ['negative rate', [{...line,rate:'-50'}]],
  ['numeric unit', [{...line,unit:1}]], ['long unit', [{...line,unit:'x'.repeat(25)}]],
  ['numeric optional rate', [{...line,unit_rate:0}]],
] as const)('rejects an expense bill with %s before posting', (_label, lines) => {
  expect(bill([line])).not.toBeNull()
  expect(bill(lines)).toBeNull()
})

it('rejects an invalid command even when the expense lines reconcile', () => {
  expect(bill([line], null)).toBeNull()
  expect(bill([line], {...base,company:'wrong'})).toBeNull()
  expect(khataOperation({version:'orbis.khata.data.v1',operation:'expense-bill',
    input:{command:base,lines:[line],metadata:'not part of the contract'}})).toBeNull()
})
