import {beforeEach,expect,it,vi} from 'vitest'
const mock=vi.hoisted(()=>({request:vi.fn()}))
vi.mock('../native-local/route',()=>({androidLocalFirst:()=>true}))
vi.mock('../native-local/runtime',()=>({nativeLocalActor:()=> 'owner'}))
vi.mock('../auth/client',()=>({authClient:null}))
vi.mock('../accounting/api',()=>({requestOwnerBoundLottery:(_actor:string,input:unknown,beforeDispatch:()=>void)=>{beforeDispatch();return mock.request(input)}}))
vi.mock('../customer-view/relay/wake',()=>({notifyLotteryStatement:vi.fn()}))
import {lotteryFetch} from './transport'
beforeEach(()=>{sessionStorage.clear();mock.request.mockReset().mockResolvedValue({payment:{id:'receipt'}})})
it('uses the durable native receipt identity across a process storage reset and strips local metadata',async()=>{
 const operationId='11e11111-1111-4111-8111-111111111111'
 const payment={organizationId:'org',partyId:'seller',occurredAt:'2026-12-24',direction:'RECEIPT',totalAmountPaise:'1234',methodSplit:{cashPaise:'1234'}}
 const body=JSON.stringify({...payment,nativeReceiptOperationId:operationId})
 mock.request.mockRejectedValueOnce(new Error('ANDROID_LOCAL_SAVE_UNCERTAIN_REVIEW_LEDGER'))
 expect((await lotteryFetch('/lottery/payments',{method:'POST',body})).ok).toBe(false)
 sessionStorage.clear()
 expect((await lotteryFetch('/lottery/payments',{method:'POST',body})).ok).toBe(true)
 expect(mock.request.mock.calls.map(call=>call[0])).toEqual(Array(2).fill({method:'recordPayment',payload:payment,operationId}))
 expect(sessionStorage).toHaveLength(0)
})
it('fails closed before mutation if a native receipt identity is invalid or used on an unrelated operation',async()=>{
 const operationId='11e11111-1111-4111-8111-111111111111'
 for(const [path,id] of [['/lottery/payments','invalid'],['/lottery/parties',operationId]]){
  const response=await lotteryFetch(path,{method:'POST',body:JSON.stringify({nativeReceiptOperationId:id})})
  expect(response.status).toBe(422)
 }
 expect(mock.request).not.toHaveBeenCalled()
})
it('never confirms or wakes on mismatched party day acknowledgements',async()=>{
 const {notifyLotteryStatement}=await import('../customer-view/relay/wake')
 vi.mocked(notifyLotteryStatement).mockClear()
 const nativeDayOperationId=crypto.randomUUID()
 const request=()=>lotteryFetch('/lottery/day-correction',{method:'POST',body:JSON.stringify({nativeDayOperationId})})
 for(const ack of [{},{committed:false,operationId:nativeDayOperationId},{committed:true,operationId:crypto.randomUUID()}]){
  mock.request.mockResolvedValueOnce(ack)
  expect((await request()).status).toBe(409)
 }
 expect(notifyLotteryStatement).not.toHaveBeenCalled()
})
