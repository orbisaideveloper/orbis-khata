import { accountingBusinessDate } from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate";
import { lotteryExpenseOutstanding } from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingExpenseBalance";
import type { LotteryExpenseCategory, LotteryExpenseProfile, LotteryParty, LotteryWorkspace } from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes";
import { lotteryOpening } from "./opening-balance";

export type PriorityRow = {
  id: string;
  name: string;
  type: "Seller" | "Customer" | "Stockist" | "Expense";
  amountPaise: bigint;
};

type PriorityBooks = Pick<LotteryWorkspace, "parties" | "archivedParties" | "sales" | "draftSales" | "stockistEntries" | "customerBills" | "payments" | "expenseProfiles" | "expenseCategories" | "expensePayments" | "expenseBills" | "voidedExpenseMonths">;
type Totals = Map<string, bigint>;

export function expenseProfileLabel(profile: LotteryExpenseProfile, categories: LotteryExpenseCategory[]) {
  const category = categories.find(item => item.id === profile.categoryId)?.name || "Expense";
  return `${category} › ${profile.name}`;
}

function addDatedAmounts<Row extends {partyId: string; occurredAt: string}>(
  rows: readonly Row[], totals: Totals, included: (date: string) => boolean, amount: (row: Row) => string,
) {
  for (const row of rows) {
    const total = totals.get(row.partyId);
    if (total !== undefined && included(row.occurredAt)) totals.set(row.partyId, total + BigInt(amount(row)));
  }
}

function comparePriority(left: PriorityRow, right: PriorityRow) {
  if (left.amountPaise === right.amountPaise) return left.name.localeCompare(right.name);
  return left.amountPaise > right.amountPaise ? -1 : 1;
}

function accountDirection(type: LotteryParty["partyType"]): Exclude<PriorityRow["type"], "Expense"> | null {
  if (type === "SELLER") return "Seller";
  if (type === "CUSTOMER") return "Customer";
  if (type === "STOCKIST" || type === "SERVICE_STOCKIST") return "Stockist";
  return null;
}

function partyOpeningBalances(parties: readonly LotteryParty[], through: string) {
  // The former lookup returns the first active match, then the first archived match.
  const openings = new Map<string, bigint>();
  for (const party of parties) if (!openings.has(party.id)) openings.set(party.id, lotteryOpening(party, through));
  return openings;
}

function datedInclusion(through: string) {
  const included = new Map<string, boolean>();
  return (value: string) => {
    const cached = included.get(value);
    if (cached !== undefined) return cached;
    const day = accountingBusinessDate(value);
    const result = Boolean(day && day <= through);
    // Limit retained timestamp keys when a large history uses unique times.
    if (included.size < 512) included.set(value, result);
    return result;
  };
}

function paymentTotals(workspace: PriorityBooks, bills: Record<Exclude<PriorityRow["type"], "Expense">, Totals>, included: (date: string) => boolean) {
  const receipts: Totals = new Map();
  const payments: Totals = new Map();
  for (const id of bills.Seller.keys()) receipts.set(id, 0n);
  for (const id of bills.Customer.keys()) receipts.set(id, 0n);
  for (const id of bills.Stockist.keys()) payments.set(id, 0n);
  for (const payment of workspace.payments) {
    if (payment.direction !== "RECEIPT" && payment.direction !== "PAYMENT") continue;
    const totals = payment.direction === "RECEIPT" ? receipts : payments;
    const total = totals.get(payment.partyId);
    if (total !== undefined && included(payment.occurredAt)) totals.set(payment.partyId, total + BigInt(payment.totalAmountPaise));
  }
  return { receipts, payments };
}

function addExpensePriorities(workspace: PriorityBooks, through: string, receivables: PriorityRow[], payables: PriorityRow[]) {
  for (const profile of workspace.expenseProfiles) {
    // Keep recurring/voided and opening logic identical to the single-profile path.
    const balance = lotteryExpenseOutstanding(workspace, profile.id, through);
    if (balance === 0n) continue;
    (balance < 0n ? receivables : payables).push({
      id: profile.id, name: expenseProfileLabel(profile, workspace.expenseCategories),
      type: "Expense", amountPaise: balance < 0n ? -balance : balance,
    });
  }
}

/** One dated scan per input list, then the same priority order and exact paise totals. */
export function lotteryPriorityBalances(workspace: PriorityBooks, through: string): {receivables: PriorityRow[]; payables: PriorityRow[]} {
  const parties = [...workspace.parties, ...(workspace.archivedParties ?? [])];
  const openings = partyOpeningBalances(parties, through);
  const bills = { Seller: new Map<string, bigint>(), Customer: new Map<string, bigint>(), Stockist: new Map<string, bigint>() };
  for (const party of parties) {
    const type = accountDirection(party.partyType);
    if (type) bills[type].set(party.id, 0n);
  }
  const included = datedInclusion(through);
  addDatedAmounts(workspace.sales, bills.Seller, included, row => row.netPayablePaise);
  addDatedAmounts(workspace.draftSales, bills.Seller, included, row => row.netPayablePaise);
  addDatedAmounts(workspace.stockistEntries, bills.Stockist, included, row => row.netPayablePaise);
  addDatedAmounts(workspace.customerBills, bills.Customer, included, row => row.amountPaise);
  const { receipts, payments } = paymentTotals(workspace, bills, included);
  const receivables: PriorityRow[] = [];
  const payables: PriorityRow[] = [];
  for (const { id, name, partyType } of parties) {
    const type = accountDirection(partyType);
    if (!type) continue;
    const paid = type === "Stockist" ? payments : receipts;
    const amountPaise = (openings.get(id) ?? 0n) + (bills[type].get(id) ?? 0n) - (paid.get(id) ?? 0n);
    if (amountPaise > 0n) (type === "Stockist" ? payables : receivables).push({id, name, type, amountPaise});
  }
  addExpensePriorities(workspace, through, receivables, payables);
  receivables.sort(comparePriority);
  payables.sort(comparePriority);
  return { receivables, payables };
}
