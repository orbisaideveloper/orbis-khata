import { runLottery } from '../lottery/service';
import { lotteryProjection } from '../customer-view/relay/source';
import { exerciseSyntheticReconnect, type SyntheticCheck } from './relay-synthetic';

const fixtureOwner = '11111111-1111-7111-8111-111111111112';
const fixtureDay = '2026-10-30';
const fixtureClock = () => new Date(fixtureDay + 'T10:00:00Z');
const caseIds = ['lottery.stockist.return', 'lottery.stockist.correction-conflict', 'lottery.seller.direct-post', 'lottery.seller.combined-receipt', 'lottery.seller.receipt-only', 'lottery.seller.offline-reopen', 'lottery.customer.reconnect-replay'] as const;
type CaseId = typeof caseIds[number];
type Verdict = 'PASS' | 'FAIL' | 'CANCELLED';
type Check = SyntheticCheck;
type CaseResult = { id: CaseId; verdict: Verdict; checks: Check[] };
const provenance = {
  offline: 'FIXTURE_STATE_REOPEN',
  online: 'SIMULATED_RECONNECT',
  isolatedHostedServer: 'NOT_VERIFIED',
  signedAndroidDevice: 'NOT_VERIFIED',
} as const;
type LotterySyntheticReport = {
  schema: 1;
  scope: 'lottery-domain-memory-fixture';
  fixtureDay: typeof fixtureDay;
  status: Verdict;
  provenance: typeof provenance;
  results: CaseResult[];
};

function newFixture(signal: AbortSignal | undefined) {
  let state: unknown = {};
  let step = 0;
  const run = async (method: string, payload: Record<string, unknown>) => {
    signal?.throwIfAborted();
    const outcome = await runLottery(state, { method, payload, operationId: '00000000-0000-4000-8000-' + String(++step).padStart(12, '0') }, fixtureOwner, fixtureClock);
    signal?.throwIfAborted();
    state = outcome.state;
    return outcome.result;
  };
  // Runtime-neutral fixture persistence; this does not exercise Android SQLCipher.
  return Object.assign(run, { reopen: () => {
    const exported = JSON.stringify(state);
    state = {};
    state = JSON.parse(exported);
  } });
}

async function stockistFixture(id: CaseId, signal: AbortSignal | undefined, seed: number): Promise<Check[]> {
  const run = newFixture(signal);
  const organization = await run('createOrganization', { name: 'Quality Centre synthetic organization' });
  const stockist = await run('createParty', { organizationId: organization.id, name: 'Synthetic stockist', partyType: 'STOCKIST', ticketRatePaise: String(900 + seed) });
  const row = { organizationId: organization.id, partyId: stockist.id, occurredAt: fixtureDay,
    purchaseQuantity: '100', morningReturnQuantity: '35', commissionPaise: '0' };
  const entry = await run('saveDailyStockistEntry', { ...row, expectedStockistRevision: { id: null, version: 0 } });
  if (id === 'lottery.stockist.return') {
    return [
      { field: 'netPurchaseQuantity', expected: '65', actual: String(entry.netPurchaseQuantity) },
      { field: 'grossPurchasePaise', expected: String(65 * (900 + seed)), actual: String(entry.grossPurchasePaise) },
    ];
  }
  await run('correctAccountingTransaction', { organizationId: organization.id, entityType: 'STOCKIST_ENTRY',
    entityId: entry.id, operationId: 'quality-ledger-correction', expectedVersion: 0,
    replacement: { purchaseQuantity: '120' }, reason: 'Synthetic stale-write regression' });
  let result = 'ACCEPTED';
  try {
    await run('saveDailyStockistEntry', { ...row, expectedStockistRevision: { id: entry.id, version: 0 } });
  } catch (error) {
    if (signal?.aborted) signal.throwIfAborted();
    result = error instanceof Error && error.message === 'STOCKIST_CORRECTION_CONFLICT'
      ? 'STOCKIST_CORRECTION_CONFLICT' : 'UNEXPECTED_ERROR';
  }
  const projected = await run('getWorkspace', { organizationId: organization.id });
  return [
    { field: 'stale save', expected: 'STOCKIST_CORRECTION_CONFLICT', actual: result },
    { field: 'remaining row count', expected: '1', actual: String(projected.stockistEntries.length) },
    { field: 'preserved purchaseQuantity', expected: '120', actual: String(projected.stockistEntries[0]?.purchaseQuantity) },
  ];
}

async function sellerFixture(id: CaseId, signal: AbortSignal | undefined, seed: number): Promise<Check[]> {
  const run = newFixture(signal);
  const { id: organizationId } = await run('createOrganization', { name: 'Synthetic direct seller posting' });
  const stockist = await run('createParty', { organizationId, name: 'Synthetic stockist', partyType: 'STOCKIST', ticketRatePaise: '900' });
  const seller = await run('createParty', { organizationId, name: 'Synthetic seller', partyType: 'SELLER', ticketRatePaise: String(1000 + seed) });
  const date = { organizationId, occurredAt: fixtureDay };
  await run('saveDailyStockistEntry', { ...date, partyId: stockist.id, purchaseQuantity: '30', commissionPaise: '0' });
  const bill = { ...date, partyId: seller.id, dispatchQuantity: '10', morningReturnQuantity: '0',
    dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0', expectedStatus: 'NEW', expectedVersion: 0 };
  const receiptPaise = String(200 + seed);
  const receipt = { totalAmountPaise: receiptPaise, methodSplit: { cashPaise: receiptPaise } };
  if (id === 'lottery.seller.combined-receipt' || id === 'lottery.customer.reconnect-replay') {
    await run('saveDailySellerWithReceipt', { bill, receipt });
  } else if (id === 'lottery.seller.receipt-only') {
    await run('recordPayment', { ...date, partyId: seller.id, ...receipt, direction: 'RECEIPT' });
  } else {
    await run('finalizeDailySellerEntry', bill);
  }
  if (id === 'lottery.seller.offline-reopen') run.reopen();
  const book = await run('getWorkspace', { organizationId });
  if (id === 'lottery.customer.reconnect-replay') {
    return exerciseSyntheticReconnect(lotteryProjection(book, {
      module: 'lottery', company: organizationId, companyName: 'Synthetic test book',
      party: seller.id, partyName: 'Synthetic seller',
    }, true), signal, String(10 * (1000 + seed) - (200 + seed)));
  }
  if (id === 'lottery.seller.combined-receipt' || id === 'lottery.seller.receipt-only') {
    const receiptOnly = id === 'lottery.seller.receipt-only';
    return [
      { field: 'posted seller rows', expected: receiptOnly ? '0' : '1', actual: String(book.sales.length) },
      { field: 'working drafts', expected: '0', actual: String(book.draftSales.length) },
      { field: 'receipt party', expected: 'SAME_PARTY', actual: book.payments[0]?.partyId === seller.id ? 'SAME_PARTY' : 'OTHER_PARTY' },
      { field: 'posted receipts', expected: '1', actual: String(book.payments.length) },
      { field: 'received paise', expected: receiptPaise, actual: String(book.payments[0]?.totalAmountPaise) },
    ];
  }
  return [
    { field: 'posted seller rows', expected: '1', actual: String(book.sales.length) },
    { field: 'public working drafts', expected: '0', actual: String(book.draftSales.length) },
    { field: 'seller bill paise', expected: String(10 * (1000 + seed)), actual: String(book.sales[0]?.netPayablePaise) },
  ];
}

async function runCase(id: CaseId, signal: AbortSignal | undefined, seed: number): Promise<CaseResult> {
  try {
    signal?.throwIfAborted();
    const checks = id.startsWith('lottery.stockist.') ? await stockistFixture(id, signal, seed) : await sellerFixture(id, signal, seed);
    return { id, verdict: checks.every(check => check.expected === check.actual) ? 'PASS' : 'FAIL', checks };
  } catch {
    return { id, verdict: signal?.aborted ? 'CANCELLED' : 'FAIL', checks: [] };
  }
}

/** Runs only checked-in fixtures on fresh in-memory state. No auth, real dataset, or network inputs. */
export async function runLotterySyntheticQuality(
  signal?: AbortSignal,
  progress?: (completed: number, total: number) => void,
  seed = 0,
): Promise<LotterySyntheticReport> {
  const results: CaseResult[] = [];
  progress?.(0, caseIds.length);
  for (const id of caseIds) {
    results.push(await runCase(id, signal, seed));
    progress?.(results.length, caseIds.length);
  }
  let status: 'FAIL' | 'CANCELLED' | 'PASS' = 'PASS';
  if (results.some(result => result.verdict === 'FAIL')) status = 'FAIL';
  else if (results.some(result => result.verdict === 'CANCELLED')) status = 'CANCELLED';
  return { schema: 1, scope: 'lottery-domain-memory-fixture', fixtureDay, status, provenance, results };
}
