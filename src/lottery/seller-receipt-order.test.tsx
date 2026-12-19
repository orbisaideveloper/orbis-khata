import { IDBFactory } from 'fake-indexeddb'
import { runLottery } from './service'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DailySellerEntry, sellerRecoveryFallbackToken, resolveSellerRecoveryFallback } from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailySellerEntry'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

afterEach(() => { cleanup(); localStorage.clear() })

it('records payment against an unchanged saved seller row without updating that draft again', async () => {
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const party = { id: 'seller', name: 'Synthetic seller', partyType: 'SELLER', ticketRatePaise: '100' }
  const draft = { id: 'sale', partyId: party.id, occurredAt: day, status: 'DRAFT', syncVersion: 2, reference: 'TEST',
    dispatchQuantity: '10', morningReturnQuantity: '0', dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0', partyPayablePaise: '1000' }
  const workspace = { organization: { id: 'org', tdsRateBps: 0, userLedgerStorage: 'CLOUD' }, parties: [party],
    draftSales: [draft], sales: [], payments: [], stockistEntries: [], periods: [] } as unknown as LotteryWorkspace
  const update = vi.fn().mockRejectedValue(new Error('SELLER_DRAFT_CONFLICT'))
  const pay = vi.fn().mockResolvedValue(undefined)
  render(<DailySellerEntry organizationId="org" workspace={workspace} localStore={null} localScope={{ ownerKind: 'PUBLIC_USER', ownerId: 'test-owner' }}
    onSaveDraft={vi.fn()} onUpdateDraft={update} onDeleteDraft={vi.fn()} onCorrectPosted={vi.fn()}
    onUpdateTdsRate={vi.fn()} onSavePayment={pay}/>)
  fireEvent.change(screen.getByLabelText('Receipt Cash'), { target: { value: '1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save receipt' }))
  await waitFor(() => expect(pay).toHaveBeenCalledOnce(), { timeout: 500 })
  expect(update).not.toHaveBeenCalled()
})

it('retains the original fallback recovery copy and rejects marking a newer fallback as resolved',()=>{
 const key='orbis.khata.lottery.pending-seller-row.org.seller.2026-11-16';
 localStorage.setItem(key,'old pending copy');const token=sellerRecoveryFallbackToken('org','seller','2026-11-16');
 resolveSellerRecoveryFallback('org','seller','2026-11-16',token);expect(localStorage.getItem(key)).toBe('old pending copy');expect(localStorage.getItem(key+':resolved')).toBe(token);
 localStorage.setItem(key,'newer edit');expect(()=>resolveSellerRecoveryFallback('org','seller','2026-11-16',token)).toThrow('RECOVERY_LOCAL_CHANGED');expect(localStorage.getItem(key)).toBe('newer edit');
});

it('does not attach a previous day save acknowledgement to the newly opened day', async () => {
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const other='2026-11-15';
 const party={id:'seller',name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'100'};
 const draft=(id:string,day:string)=>({id,partyId:'seller',occurredAt:day,status:'DRAFT',syncVersion:2,reference:id,dispatchQuantity:10,morningReturnQuantity:0,dayReturnQuantity:0,eveningReturnQuantity:0,commissionPaise:'0',partyPayablePaise:'1000'});
 const workspace={organization:{id:'org',tdsRateBps:0,userLedgerStorage:'CLOUD'},parties:[party],draftSales:[draft('TODAY-BILL',today),draft('OTHER-BILL',other)],sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace;
 let resolveSave:(value:unknown)=>void=()=>undefined;
 const update=vi.fn(()=>new Promise(resolve=>{resolveSave=resolve}));
 render(<DailySellerEntry organizationId="org" workspace={workspace} localStore={null} localScope={{ownerKind:'PUBLIC_USER',ownerId:'test-owner'}} onSaveDraft={vi.fn()} onUpdateDraft={update as never} onDeleteDraft={vi.fn()} onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()}/>);
 fireEvent.change(screen.getByLabelText('Synthetic seller dispatch'),{target:{value:'12'}});
 fireEvent.click(screen.getByRole('button',{name:'Save row'}));
 await waitFor(()=>expect(update).toHaveBeenCalled());
 fireEvent.change(screen.getByLabelText('Entry date for all sellers'),{target:{value:other}});
 await screen.findByText('OTHER-BILL');
 await act(async()=>{resolveSave({id:'TODAY-BILL',reference:'TODAY-BILL',status:'DRAFT',syncVersion:3});});
 await waitFor(()=>expect(screen.queryByText('TODAY-BILL')).not.toBeInTheDocument());
 expect(screen.getByText('OTHER-BILL')).toBeInTheDocument();
});

it('reloads resolved bill values without clearing a manually typed, unsent receipt',async()=>{
 const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const party={id:'seller',name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'100'};
 const draft={id:'correct-bill',reference:'SERVER-BILL',partyId:'seller',occurredAt:day,status:'DRAFT',syncVersion:2,dispatchQuantity:10,morningReturnQuantity:0,dayReturnQuantity:0,eveningReturnQuantity:0,commissionPaise:'0'};
 const workspace={organization:{id:'org',tdsRateBps:0,userLedgerStorage:'CLOUD'},parties:[party],draftSales:[draft],sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace;
 const props={organizationId:'org',workspace,localStore:null,onSaveDraft:vi.fn(),onUpdateDraft:vi.fn(),onDeleteDraft:vi.fn(),onCorrectPosted:vi.fn(),onUpdateTdsRate:vi.fn(),onSavePayment:vi.fn()};
 const view=render(<DailySellerEntry {...props} recoveryEpoch={0}/>);
 fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'25'}});
 view.rerender(<DailySellerEntry {...props} workspace={{...workspace,draftSales:[{...draft,reference:'UPDATED-SERVER-BILL'}]} as unknown as LotteryWorkspace} recoveryEpoch={1}/>);
 await screen.findByText('UPDATED-SERVER-BILL');expect(screen.getByLabelText('Receipt Cash')).toHaveValue('25');expect(props.onSavePayment).not.toHaveBeenCalled();
});

it('retains newer same-day edits while carrying the first save identity into the next update',async()=>{
 const party={id:'seller',name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'100'};
 const workspace={organization:{id:'org',tdsRateBps:0,userLedgerStorage:'CLOUD'},parties:[party],draftSales:[],sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace;
 let finish:(value:unknown)=>void=()=>undefined;
 const create=vi.fn(()=>new Promise(resolve=>{finish=resolve}));
 const update=vi.fn().mockResolvedValue({id:'CREATED',reference:'CREATED',status:'DRAFT',syncVersion:2});
 render(<DailySellerEntry organizationId="org" workspace={workspace} localStore={null} onSaveDraft={create as never} onUpdateDraft={update} onDeleteDraft={vi.fn()} onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()}/>);
 fireEvent.change(screen.getByLabelText('Synthetic seller dispatch'),{target:{value:'10'}});
 fireEvent.click(screen.getByRole('button',{name:'Save row'}));await waitFor(()=>expect(create).toHaveBeenCalledOnce());
 fireEvent.change(screen.getByLabelText('Synthetic seller dispatch'),{target:{value:'12'}});
 await act(async()=>{finish({id:'CREATED',reference:'CREATED',status:'DRAFT',syncVersion:1});});
 await screen.findByText('CREATED');expect(screen.getByLabelText('Synthetic seller dispatch')).toHaveValue('12');
 fireEvent.click(screen.getByRole('button',{name:'Save row'}));
 await waitFor(()=>expect(update).toHaveBeenCalledWith('CREATED',expect.objectContaining({dispatchQuantity:'12',expectedVersion:1})));
 expect(create).toHaveBeenCalledOnce();
});

it('reopens a syncing seller draft after interrupted acknowledgement and replays its original operation without a payment', async () => {
  const owner = '01234567-89ab-7def-8123-456789abcdef'
  const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.resetModules()
  try {
    const { getLotteryAccountingLocalStore } = await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore')
    let state: unknown = {}
    const run = async (method: string, payload: Record<string, unknown>) => {
      const result = await runLottery(state, { method, payload, operationId: crypto.randomUUID() }, owner)
      state = result.state
      return result.result
    }
    const org = await run('createOrganization', { name: 'Synthetic interruption' })
    const party = await run('createParty', { organizationId: org.id, name: 'Synthetic seller', partyType: 'SELLER', ticketRatePaise: '100' })
    const scope = { organizationId: org.id, ownerId: owner, ownerKind: 'PUBLIC_USER' as const }
    const load = () => run('getWorkspace', { organizationId: org.id }) as Promise<LotteryWorkspace>
    const store = getLotteryAccountingLocalStore()!
    const row = { partyId: party.id, dispatchQuantity: '10', morningReturnQuantity: '1',
      dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionRupees: '2' }
    await store.stageSellerRow(scope, date, row)
    await store.markSellerRowSyncing!(scope, date, row)
    const [operation] = await store.listPendingOutbox(scope)
    expect(operation).toMatchObject({ status: 'SYNCING', attempts: 1, expectedVersion: 0 })
    const first = await run('createDailySellerDraft', {
      organizationId: org.id, partyId: party.id, occurredAt: date, dispatchQuantity: '10',
      morningReturnQuantity: '1', dayReturnQuantity: '0', eveningReturnQuantity: '0',
      commissionPaise: '200', operationId: operation.operationId, expectedVersion: operation.expectedVersion,
    })
    const workspace = await load()

    // Discard the connection object, not the synthetic persistent browser storage.
    vi.resetModules()
    const reopened = (await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore')).getLotteryAccountingLocalStore()!
    expect(reopened).not.toBe(store)
    const create = vi.fn(async (payload: Record<string, unknown>) => (await run('createDailySellerDraft', payload)).sale)
    const update = vi.fn(async (saleId: string, payload: Record<string, unknown>) =>
      (await run('updateDailySellerDraft', { ...payload, saleId })).sale)
    const pay = vi.fn()
    render(<DailySellerEntry organizationId={org.id} workspace={workspace} localScope={scope}
      localStore={reopened} onSaveDraft={create} onUpdateDraft={update} onDeleteDraft={vi.fn()}
      onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()} onSavePayment={pay} />)
    await waitFor(() => expect(create.mock.calls.length + update.mock.calls.length).toBeGreaterThan(0))
    if (update.mock.results[0]?.value) {
      await expect(update.mock.results[0].value).resolves.toMatchObject({ id: first.sale.id })
    }
    expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      operationId: operation.operationId, expectedVersion: 0, dispatchQuantity: '10', commissionPaise: '200',
    }))
    await waitFor(async () => expect(await reopened.listPendingOutbox(scope)).toEqual([]))
    const result = await load()
    expect(result.draftSales.map(draft => draft.id)).toEqual([first.sale.id])
    expect(result.draftSales).toEqual(workspace.draftSales)
    expect(result.sales).toEqual(workspace.sales)
    expect(result.payments).toEqual(workspace.payments)
    expect(result.ledgerEntries).toEqual(workspace.ledgerEntries)
    expect(result.summary.methodBalances?.cashPaise).toBe('0')
    expect(update).not.toHaveBeenCalled()
    expect(pay).not.toHaveBeenCalled()
  } finally {
    cleanup()
    vi.unstubAllGlobals()
  }
})

it('posts an explicitly saved draft, reports a rejected final Save without losing the draft, and keeps receipts independent', async () => {
 const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})
 const party={id:'seller',name:'Final seller',partyType:'SELLER',ticketRatePaise:'100'}
 const draft={id:'draft-final',partyId:party.id,occurredAt:day,status:'DRAFT',syncVersion:2,reference:'DRAFT-REF',
  dispatchQuantity:'100',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',netPayablePaise:'10000'}
 const workspace={organization:{id:'org',tdsRateBps:0,userLedgerStorage:'CLOUD'},parties:[party],draftSales:[draft],
  sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace
 const finalize=vi.fn().mockRejectedValueOnce(new Error('SELLER_FINAL_CONFLICT'))
  .mockResolvedValueOnce({id:draft.id,status:'POSTED',syncVersion:3,reference:'POSTED-REF'})
 const pay=vi.fn().mockResolvedValue(undefined)
 const update=vi.fn()
 render(<DailySellerEntry organizationId="org" workspace={workspace} localStore={null}
  onSaveDraft={vi.fn()} onUpdateDraft={update} onDeleteDraft={vi.fn()} onCorrectPosted={vi.fn()}
  onUpdateTdsRate={vi.fn()} onFinalize={finalize} onSavePayment={pay}/>)
 expect(finalize).not.toHaveBeenCalled()
 const save=screen.getByRole('button',{name:'Save row'})
 fireEvent.click(save)
 await screen.findByText('SELLER_FINAL_CONFLICT')
 expect(screen.getByText('DRAFT-REF')).toBeVisible()
 fireEvent.click(save)
 await screen.findByText('POSTED-REF')
 expect(finalize).toHaveBeenNthCalledWith(2,expect.objectContaining({saleId:draft.id,expectedStatus:'DRAFT',expectedVersion:2}))
 expect(update).not.toHaveBeenCalled()
 fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'2'}})
 fireEvent.click(screen.getByRole('button',{name:'Save receipt'}))
 await waitFor(()=>expect(pay).toHaveBeenCalledOnce())
 expect(finalize).toHaveBeenCalledTimes(2)
})

it('does not reverse a posted seller bill while editing; an explicit save identifies exactly that bill',async()=>{
 const day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})
 const party={id:'seller',name:'Final seller',partyType:'SELLER',ticketRatePaise:'100'}
 const posted={id:'before',partyId:party.id,occurredAt:day,status:'POSTED',syncVersion:2,reference:'BEFORE-EDIT',
  dispatchQuantity:'100',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',netPayablePaise:'10000'}
 const workspace={organization:{id:'org',tdsRateBps:0,userLedgerStorage:'CLOUD'},parties:[party],draftSales:[],
  sales:[posted],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace
 const legacy=vi.fn()
 const finalize=vi.fn().mockResolvedValue({id:'after',status:'POSTED',reference:'AFTER-EDIT',syncVersion:3})
 render(<DailySellerEntry organizationId="org" workspace={workspace} localStore={null}
  onSaveDraft={vi.fn()} onUpdateDraft={vi.fn()} onDeleteDraft={vi.fn()} onCorrectPosted={legacy}
  onUpdateTdsRate={vi.fn()} onFinalize={finalize}/>)
 fireEvent.change(screen.getByLabelText('Final seller dispatch'),{target:{value:'120'}})
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,850))})
 expect(legacy).not.toHaveBeenCalled()
 expect(finalize).not.toHaveBeenCalled()
 expect(screen.getByText('BEFORE-EDIT')).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Save row'}))
 await screen.findByText('AFTER-EDIT')
 expect(finalize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({saleId:posted.id,expectedStatus:'POSTED',expectedVersion:2,dispatchQuantity:'120'}))
 expect(legacy).not.toHaveBeenCalled()
})

describe("test APK settled seller auto-post", () => {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const party = { id: "seller", name: "Test seller", partyType: "SELLER", ticketRatePaise: "100" };
  const draft = {
    id: "historical-draft", partyId: party.id, occurredAt: day, status: "DRAFT", syncVersion: 2,
    reference: "HISTORICAL-DRAFT", dispatchQuantity: "100", morningReturnQuantity: "0",
    dayReturnQuantity: "0", eveningReturnQuantity: "0", commissionPaise: "0", netPayablePaise: "10000",
  };
  const setup = (options: { recovered?: boolean; enabled?: boolean } = {}) => {
    const workspace = {
      organization: { id: "org", tdsRateBps: 0, userLedgerStorage: "CLOUD" }, parties: [party],
      draftSales: options.recovered ? [draft] : [], sales: [], payments: [], stockistEntries: [], periods: [],
    } as unknown as LotteryWorkspace;
    const finalize = vi.fn()
      .mockResolvedValueOnce({ id: "authoritative-bill", status: "POSTED", syncVersion: 1, reference: "FIRST-POST" })
      .mockResolvedValueOnce({ id: "corrected-bill", status: "POSTED", syncVersion: 2, reference: "CORRECTED-POST" });
    const draftSave = vi.fn().mockResolvedValue(null);
    const component = (organizationId = "org") => <DailySellerEntry organizationId={organizationId}
      workspace={workspace} localStore={null} onSaveDraft={draftSave} onUpdateDraft={vi.fn()}
      onDeleteDraft={vi.fn()} onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()}
      onFinalize={finalize} autoPostSettledRows={options.enabled !== false} />;
    return { finalize, draftSave, component, ...render(component()) };
  };
  const settle = async () => act(async () => { await vi.advanceTimersByTimeAsync(250); });
  const dispatch = () => screen.getByLabelText("Test seller dispatch");
  const edit = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

  it("posts once after leaving the row and sends later edits through the same authoritative bill identity", async () => {
    vi.useFakeTimers();
    try {
      const { finalize, draftSave } = setup();
      const commission = screen.getByLabelText("Test seller commission amount");
      edit(dispatch(), "5");
      await settle();
      expect(finalize).not.toHaveBeenCalled();
      fireEvent.blur(dispatch(), { relatedTarget: commission });
      edit(commission, "1");
      await settle();
      expect(finalize).not.toHaveBeenCalled();
      fireEvent.blur(commission);
      await settle();
      expect(finalize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        expectedStatus: "NEW", dispatchQuantity: "5", commissionPaise: "100",
      }));
      expect(draftSave).not.toHaveBeenCalled();
      edit(dispatch(), "10");
      fireEvent.blur(dispatch());
      await settle();
      expect(finalize).toHaveBeenCalledTimes(2);
      expect(finalize).toHaveBeenLastCalledWith(expect.objectContaining({
        saleId: "authoritative-bill", expectedStatus: "POSTED", expectedVersion: 1, dispatchQuantity: "10",
      }));
    } finally { vi.useRealTimers(); }
  });

  it("does not post old drafts, invalid rows, or pending row exits across scope change and unmount", async () => {
    vi.useFakeTimers();
    try {
      const { finalize, component, rerender, unmount } = setup({ recovered: true });
      fireEvent.blur(dispatch());
      await settle();
      expect(finalize).not.toHaveBeenCalled();
      edit(dispatch(), "0");
      fireEvent.blur(dispatch());
      await settle();
      expect(finalize).not.toHaveBeenCalled();
      edit(dispatch(), "12");
      fireEvent.blur(dispatch());
      rerender(component("other-org"));
      await settle();
      expect(finalize).not.toHaveBeenCalled();
      edit(dispatch(), "12");
      fireEvent.blur(dispatch());
      unmount();
      await settle();
      expect(finalize).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("waits for an in-flight draft identity and cannot race the manual button into a duplicate bill", async () => {
    vi.useFakeTimers();
    try {
      const { finalize, draftSave } = setup();
      let acknowledge!: (identity: unknown) => void;
      draftSave.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve; }));
      edit(dispatch(), "40");
      await act(async () => { await vi.advanceTimersByTimeAsync(800); });
      expect(draftSave).toHaveBeenCalledOnce();
      fireEvent.blur(dispatch());
      await settle();
      expect(finalize).not.toHaveBeenCalled();
      await act(async () => acknowledge({ id: "late-draft", reference: "ACK", status: "DRAFT", syncVersion: 1 }));
      // Manual confirmation can win the race. The waiting exit must not submit again.
      fireEvent.click(screen.getByRole("button", { name: "Save row" }));
      await settle();
      expect(finalize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        saleId: "late-draft", expectedStatus: "DRAFT", expectedVersion: 1, dispatchQuantity: "40",
      }));
    } finally { vi.useRealTimers(); }
  });

  it("keeps non-test builds on the existing manual Final Save", async () => {
    vi.useFakeTimers();
    try {
      const { finalize } = setup({ enabled: false });
      edit(dispatch(), "10");
      fireEvent.blur(dispatch());
      await settle();
      expect(finalize).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});

it('stores a backdated return before dispatch without publishing or duplicating a financial entry', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.resetModules()
  try {
    const { getLotteryAccountingLocalStore } = await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore')
    const store = getLotteryAccountingLocalStore()!
    const scope = { ownerKind: 'PUBLIC_USER' as const, ownerId: 'return-test-owner', organizationId: 'return-org' }
    const date = '2026-12-18'
    const party = { id: 'seller', name: 'Synthetic seller', partyType: 'SELLER', ticketRatePaise: '650' }
    const workspace = { organization: { id: scope.organizationId, userLedgerStorage: 'DEVICE', tdsRateBps: 200 },
      parties: [party], sales: [], draftSales: [], payments: [], stockistEntries: [], periods: [] } as unknown as LotteryWorkspace
    const finalize = vi.fn().mockResolvedValue({id:'one-sale',reference:'ONE',status:'POSTED',syncVersion:1})
    const pay = vi.fn()
    const props = {organizationId:scope.organizationId,workspace, localScope:scope, localStore:store,
      onFinalize:finalize,onSaveDraft:vi.fn(),onUpdateDraft:vi.fn(),onDeleteDraft:vi.fn(),
      onCorrectPosted:vi.fn(),onUpdateTdsRate:vi.fn(),onSavePayment:pay,allowDeviceFinalize:true,autoPostSettledRows:true}
    const view = render(<DailySellerEntry {...props}/>)
    fireEvent.change(screen.getByLabelText('Entry date for all sellers'),{target:{value:date}})
    await waitFor(()=>expect(screen.getByLabelText('Entry date for all sellers')).toHaveValue(date))
    fireEvent.change(screen.getByLabelText('Synthetic seller morning return'),{target:{value:'20'}})
    fireEvent.click(screen.getByRole('button',{name:'Save row'}))
    await screen.findByText(/Return saved on this phone/)
    expect(await store.loadSellerRows(scope,date)).toMatchObject([{syncState:'LOCAL_SAVED',row:{morningReturnQuantity:'20'}}])
    expect(await store.listPendingOutbox(scope)).toEqual([])
    expect(finalize).not.toHaveBeenCalled()
    expect(pay).not.toHaveBeenCalled()
    view.unmount()
    render(<DailySellerEntry {...props}/>)
    fireEvent.change(screen.getByLabelText('Entry date for all sellers'),{target:{value:date}})
    await waitFor(()=>expect(screen.getByLabelText('Synthetic seller morning return')).toHaveValue('20'))
    fireEvent.change(screen.getByLabelText('Synthetic seller dispatch'),{target:{value:'30'}})
    fireEvent.click(screen.getByRole('button',{name:'Save row'}))
    await waitFor(()=>expect(finalize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      occurredAt:date, dispatchQuantity:'30', morningReturnQuantity:'20',
    })))
    await waitFor(async()=>expect(await store.loadSellerRows(scope,date)).toEqual([]))
    expect(pay).not.toHaveBeenCalled()
  } finally { cleanup(); vi.unstubAllGlobals() }
})
