import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {LotteryWorkspaceHistory} from './LotteryWorkspaceHistory'
import {lotteryFetch} from './transport'
vi.mock('./transport',()=>({lotteryFetch:vi.fn()}))
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();vi.clearAllMocks()})

it('R7 clears the former audit when switching kind, then exports only the authorized ledger page',async()=>{
 const first={id:'audit-only',offset:0,complete:true,json:'old audit'}
 const second={id:'ledger-1',offset:2,complete:false,json:'selected ledger fragment'}
 vi.mocked(lotteryFetch).mockResolvedValueOnce(Response.json({entries:[first]})).mockResolvedValueOnce(Response.json({entries:[second]}))
 const save=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{})
 const make=vi.fn().mockReturnValue('blob:fixture')
 const drop=vi.fn()
 vi.stubGlobal('URL',Object.assign(class extends URL {},{createObjectURL:make,revokeObjectURL:drop}))
 render(<LotteryWorkspaceHistory organizationId="fixture-org"/>)
 fireEvent.click(screen.getByText('Audit and ledger history',{selector:'summary'}))
 fireEvent.click(screen.getByRole('button',{name:'Search'}))
 await screen.findByText('audit-only',{selector:'summary'})
 fireEvent.change(screen.getByLabelText('History type'),{target:{value:'ledger'}})
 expect(screen.queryByText('audit-only')).toBeNull()
 expect(screen.queryByRole('button',{name:'Export this page'})).toBeNull()
 expect(lotteryFetch).toHaveBeenCalledTimes(1)
 fireEvent.click(screen.getByRole('button',{name:'Search'}))
 const row=await screen.findByText('ledger-1 · +2',{selector:'summary'})
 expect(row.closest('details')).not.toHaveAttribute('open')
 fireEvent.click(row)
 expect(row.closest('details')).toHaveAttribute('open')
 expect(row.closest('details')).toHaveTextContent('selected ledger fragment')
 fireEvent.click(screen.getByRole('button',{name:'Export this page'}))
 await waitFor(()=>expect(save).toHaveBeenCalledOnce())
 expect(lotteryFetch).toHaveBeenLastCalledWith(expect.stringContaining('organizationId=fixture-org&kind=ledger'))
 const blob=make.mock.calls[0][0] as Blob
 expect(blob.type).toBe('application/json')
 expect((save.mock.contexts[0] as HTMLAnchorElement).download).toBe('lottery-ledger-page.json')
 const content=await new Promise<string>((yes,no)=>{const reader=new FileReader(); reader.onload=()=>yes(String(reader.result));reader.onerror=no;reader.readAsText(blob)})
 expect(JSON.parse(content)).toEqual({version:1,kind:'ledger',entries:[second]})
})
