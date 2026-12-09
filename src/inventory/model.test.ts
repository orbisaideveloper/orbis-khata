import { inventoryPendingKey, restoreInventory } from './pending'
import { afterEach, expect, it } from 'vitest'
import { billTotal, displayQuantity, inventoryCommand, quantity } from './model'
const id='11111111-1111-4111-8111-111111111111'
const other='22222222-2222-4222-8222-222222222222'
const base={id,company:id,kind:'purchase',date:'2026-10-25',code:'',name:'',unit:'',party:id,reference:'P1',note:'',lines:[{item:id,warehouse:id,to:null,quantity:'1250000',rate:'12345'}]}
it('calculates fractional quantities and rounds each bill line in exact paise',()=>{
 expect(quantity('1.250001')).toBe('1250001')
 expect(displayQuantity('1250001')).toBe('1.250001')
 expect(displayQuantity('-1000000')).toBe('-1')
 expect(billTotal(base.lines)).toBe(15431n)
 expect(billTotal([{...base.lines[0],quantity:'500000',rate:'1'}])).toBe(1n)
})
it.each(['0','-1','1e3','1,5','1.0000001','1000000','NaN'])('rejects invalid quantity %s',value=>{expect(()=>quantity(value)).toThrow()})
it('validates exact fields and rejects arbitrary objects, dates and units',()=>{
 expect(inventoryCommand(base)).not.toBeNull()
 expect(inventoryCommand({...base,extra:true})).toBeNull()
 expect(inventoryCommand({...base,date:'2026-02-30'})).toBeNull()
 expect(inventoryCommand({...base,note:'<script>'})).toBeNull()
 expect(inventoryCommand({...base,lines:[{...base.lines[0],rate:{toString:()=> '123'}}]})).toBeNull()
})
it('supports arbitrary fixed unit names and enforces master and transfer shapes',()=>{
 const item={...base,kind:'item',code:'MILK-01',name:'Milk',unit:'লিটার',party:null,lines:[]}
 expect(inventoryCommand(item)).not.toBeNull()
 expect(inventoryCommand({...item,unit:' '})).toBeNull()
 expect(inventoryCommand({...item,unit:''})).toBeNull()
 const transfer={...base,kind:'transfer',party:null,note:'Move',lines:[{...base.lines[0],rate:'0',to:other}]}
 expect(inventoryCommand(transfer)).not.toBeNull()
 expect(inventoryCommand({...transfer,lines:[{...transfer.lines[0],to:id}]})).toBeNull()
 expect(inventoryCommand({...transfer,note:''})).toBeNull()
})
it('bounds bill size and amount without binary floating point',()=>{
 expect(inventoryCommand({...base,lines:Array(51).fill(base.lines[0])})).toBeNull()
 expect(inventoryCommand({...base,lines:[{...base.lines[0],quantity:'999999999999',rate:'999999999999'}]})).toBeNull()
})

afterEach(()=>sessionStorage.clear())
it('recovers encoded Unicode and legacy pending commands without changing their identity',()=>{
 const command={...base,reference:'বিল-১',note:'দুধ কেনা'}
 for(const stored of [JSON.stringify(command),encodeURIComponent(JSON.stringify(command))]){
  sessionStorage.setItem(inventoryPendingKey('owner'),stored)
  expect(restoreInventory('owner')).toEqual(command)
  expect(restoreInventory('another-owner')).toBeNull()
  expect(sessionStorage.getItem(inventoryPendingKey('owner'))).toBe(stored)
 }
})
it('rejects poisoned, malformed and oversized retry storage without erasing it',()=>{
 const inputs=[
  encodeURIComponent(JSON.stringify({...base,note:'<script>attack</script>'})),
  JSON.stringify({...base,extra:'injected'}),
  '%E0%A4%A',
  'x'.repeat(98305),
  encodeURIComponent(JSON.stringify({...base,note:'x'.repeat(32769)})),
 ]
 for(const stored of inputs){
  sessionStorage.setItem(inventoryPendingKey('owner'),stored)
  expect(restoreInventory('owner')).toBeNull()
  expect(sessionStorage.getItem(inventoryPendingKey('owner'))).toBe(stored)
 }
})

it('keeps master commands separate from stock movement and requires the correct document fields', () => {
  const warehouse = {...base,kind:'warehouse',party:null,lines:[],code:'G01',name:'Godown'}
  expect(inventoryCommand(warehouse)).toEqual(warehouse)
  for (const invalid of [{party:id},{lines:base.lines},{code:''},{name:''},{unit:'bag'}])
    expect(inventoryCommand({...warehouse,...invalid})).toBeNull()
  const item = {...warehouse,kind:'item',unit:'bag'}
  expect(inventoryCommand(item)).toEqual(item)
  for (const invalid of [{party:id},{lines:base.lines},{code:''},{name:''},{unit:''}])
    expect(inventoryCommand({...item,...invalid})).toBeNull()
  for (const invalid of [{code:'wrong'},{name:'wrong'},{unit:'wrong'},{party:null},{lines:[]},{lines:null}])
    expect(inventoryCommand({...base,...invalid})).toBeNull()
})

it.each([
  ['missing fields', {id}], ['array envelope', []], ['wrong command ID', {...base,id:'bad'}],
  ['wrong company',{...base,company:'bad'}], ['non-text kind',{...base,kind:4}],
  ['unrecognized kind',{...base,kind:'unknown'}], ['non-text date',{...base,date:20300101}],
  ['wrong date shape',{...base,date:'1/1/2030'}], ['impossible date',{...base,date:'2027-02-29'}],
  ['wrong code type',{...base,code:10}], ['long code',{...base,code:'x'.repeat(41)}],
  ['long name',{...base,name:'x'.repeat(121)}], ['invalid unit',{...base,unit:'\u007f'}],
  ['bad reference',{...base,reference:'\u0005'}], ['long reference',{...base,reference:'x'.repeat(81)}],
  ['long note',{...base,note:'x'.repeat(501)}], ['spaced code',{...base,code:' G1 '}],
  ['spaced name',{...base,name:' Goods '}], ['spaced unit',{...base,unit:' pcs '}],
  ['malformed roundoff',{...base,roundoff:'1.5'}], ['numeric roundoff',{...base,roundoff:1}],
] as const)('rejects malformed inventory envelope: %s', (_label, input) => {
  expect(inventoryCommand(input)).toBeNull()
})

it.each([
  ['non-record',null], ['extra line field',{...base.lines[0],extra:'wrong'}],
  ['invalid item',{...base.lines[0],item:'wrong'}], ['invalid warehouse',{...base.lines[0],warehouse:'wrong'}],
  ['missing quantity',{...base.lines[0],quantity:null}], ['zero quantity',{...base.lines[0],quantity:'0'}],
  ['fractional internal quantity',{...base.lines[0],quantity:'1.5'}], ['invalid destination',{...base.lines[0],to:other}],
  ['zero legacy purchase rate',{...base.lines[0],rate:'0'}], ['rounded-zero legacy value',{...base.lines[0],quantity:'1',rate:'1'}],
  ['decimal precision outside contract',{...base.lines[0],unit_rate:'1.123456789'}],
  ['numeric precise rate',{...base.lines[0],unit_rate:2}], ['invalid legacy field with precise rate',{...base.lines[0],rate:'wrong',unit_rate:'1.99'}],
] as const)('rejects invalid stock valuation line: %s', (_label, line) => {
  expect(inventoryCommand({...base,lines:[line]})).toBeNull()
})

it('accepts precise rates and valid purchase roundoff while keeping opening and transfer money-neutral', () => {
  const priced = {...base,roundoff:'-1',lines:[{...base.lines[0],rate:'199',unit_rate:'1.99',quantity:'1250000'}]}
  expect(inventoryCommand(priced)).toEqual(priced)
  expect(billTotal(priced.lines)).toBe(249n)
  const opening = {...base,kind:'opening',party:null,note:'Counted stock',lines:[{...base.lines[0],rate:'0'}]}
  expect(inventoryCommand(opening)).toEqual(opening)
  expect(billTotal(opening.lines)).toBe(0n)
  expect(inventoryCommand({...opening,roundoff:'1'})).toBeNull()
  expect(inventoryCommand({...opening,party:id})).toBeNull()
  expect(inventoryCommand({...opening,lines:[{...opening.lines[0],rate:'1'}]})).toBeNull()
  expect(inventoryCommand({...opening,lines:[{...opening.lines[0],unit_rate:'1.00'}]})).toBeNull()
  const transfer = {...opening,kind:'transfer',lines:[{...opening.lines[0],to:other}]}
  expect(inventoryCommand(transfer)).toEqual(transfer)
  expect(inventoryCommand({...transfer,lines:[{...transfer.lines[0],to:null}]})).toBeNull()
  expect(inventoryCommand({...transfer,lines:[{...transfer.lines[0],rate:'1'}]})).toBeNull()
})
