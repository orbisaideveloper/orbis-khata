import { type LotteryWorkspace, type LotteryParty } from "../../models/lotteryAccountingTypes";
import { throughDate, dateKey, type LedgerTxn, inDateRange, PARTY_PAYMENT_METHODS, type LedgerBookType, type LedgerBook, ledgerBookLabel } from "./ledgerTypes";
import { formatPaise } from "../../models/lotteryAccountingMoney";
import { lotteryOpening } from '../../../../../../src/lottery/opening-balance';


export type PartyLedgerEvent = {
  id: string;
  date: string;
  business: bigint;
  money: bigint;
  detail: string;
};

function appendReceiptEvents(
  events: PartyLedgerEvent[],
  workspace: LotteryWorkspace,
  partyId: string,
  to: string,
) {
  for (const payment of workspace.payments) {
    if (
      payment.partyId !== partyId ||
      payment.direction !== "RECEIPT" ||
      !throughDate(payment.occurredAt, to)
    )
      continue;
    events.push({
      id: `payment-${payment.id}`,
      date: payment.occurredAt,
      business: 0n,
      money: BigInt(payment.totalAmountPaise),
      detail: `Received ${formatPaise(payment.totalAmountPaise)} · ${splitText(
        payment.methodSplit,
      )}`,
    });
  }
}

export function ledgerParties(workspace: LotteryWorkspace, sellerSide: boolean) {
  return workspace.parties.filter((party) =>
    sellerSide
      ? party.partyType === "SELLER"
      : party.partyType === "STOCKIST" ||
        party.partyType === "SERVICE_STOCKIST",
  );
}

function sellerPartyLedgerEvents(
  workspace: LotteryWorkspace,
  partyId: string,
  to: string,
  includeDrafts: boolean,
) {
  const events: PartyLedgerEvent[] = [];
  const sales = includeDrafts ? [...workspace.sales, ...workspace.draftSales] : workspace.sales;
  for (const sale of sales) {
    if (sale.partyId !== partyId || !throughDate(sale.occurredAt, to)) continue;
    events.push({
      id: `sale-${sale.id}`,
      date: sale.occurredAt,
      business: BigInt(sale.netPayablePaise),
      money: 0n,
      detail: `${sale.status==="DRAFT"?"Draft · ":""}${sale.netTickets} tickets · Gross ${formatPaise(
        sale.grossSalesPaise,
      )} · Commission ${formatPaise(sale.commissionPaise)} · TDS ${formatPaise(
        sale.tdsPaise,
      )}`,
    });
  }
  appendReceiptEvents(events, workspace, partyId, to);
  return events;
}

function stockistPartyLedgerEvents(
  workspace: LotteryWorkspace,
  partyId: string,
  to: string,
) {
  const events: PartyLedgerEvent[] = [];
  for (const entry of workspace.stockistEntries) {
    if (entry.partyId !== partyId || !throughDate(entry.occurredAt, to)) continue;
    events.push({
      id: `purchase-${entry.id}`,
      date: entry.occurredAt,
      business: BigInt(entry.netPayablePaise),
      money: 0n,
      detail: `${entry.netPurchaseQuantity} tickets · Gross ${formatPaise(
        entry.grossPurchasePaise,
      )} · Commission ${formatPaise(entry.commissionPaise)} · TDS ${formatPaise(
        entry.tdsPaise,
      )}`,
    });
  }
  for (const payment of workspace.payments) {
    if (
      payment.partyId !== partyId ||
      payment.direction !== "PAYMENT" ||
      !throughDate(payment.occurredAt, to)
    ) {
      continue;
    }
    events.push({
      id: `payment-${payment.id}`,
      date: payment.occurredAt,
      business: 0n,
      money: BigInt(payment.totalAmountPaise),
      detail: `Paid ${formatPaise(payment.totalAmountPaise)} · ${splitText(
        payment.methodSplit,
      )}`,
    });
  }
  return events;
}

function customerPartyLedgerEvents(
  workspace: LotteryWorkspace,
  partyId: string,
  to: string,
) {
  const events: PartyLedgerEvent[] = [];
  for (const bill of workspace.customerBills) {
    if (bill.partyId !== partyId || !throughDate(bill.occurredAt, to)) continue;
    events.push({
      id: `customer-${bill.id}`,
      date: bill.occurredAt,
      business: BigInt(bill.amountPaise),
      money: 0n,
      detail: `${bill.quantity} tickets · Rate ${formatPaise(bill.unitRatePaise)}`,
    });
  }
  appendReceiptEvents(events, workspace, partyId, to);
  return events;
}

function partyLedgerEvents(
  workspace: LotteryWorkspace,
  party: LotteryParty,
  to: string,
  includeDrafts: boolean,
) {
  switch (party.partyType) {
    case "SELLER":
      return sellerPartyLedgerEvents(workspace, party.id, to, includeDrafts);
    case "STOCKIST":
    case "SERVICE_STOCKIST":
      return stockistPartyLedgerEvents(workspace, party.id, to);
    default:
      return customerPartyLedgerEvents(workspace, party.id, to);
  }
}

export function partyLedgerTimeline(workspace: LotteryWorkspace, party: LotteryParty, to: string, includeDrafts = true) {
  const events = partyLedgerEvents(workspace, party, to, includeDrafts);
  const opening = lotteryOpening(party, to);
  if (opening !== 0n && party.openingBalanceDate) {
    events.push({ id: `opening-${party.id}`, date: party.openingBalanceDate, business: opening, money: 0n, detail: "Opening balance" });
  }
  return events.sort(party.partyType === "SELLER"
    ? compareSellerLedgerEvents
    : (left, right) => left.date.localeCompare(right.date));
}

function compareSellerLedgerEvents(left: PartyLedgerEvent, right: PartyLedgerEvent) {
  const dayOrder = dateKey(left.date).localeCompare(dateKey(right.date));
  if (dayOrder) return dayOrder;
  const openingOrder = Number(right.id.startsWith("opening-")) - Number(left.id.startsWith("opening-"));
  return openingOrder || left.date.localeCompare(right.date) || left.id.localeCompare(right.id);
}

export function makePartyLedgerTransactions(
  workspace: LotteryWorkspace,
  party: LotteryParty,
  from: string,
  to: string,
  includeSellerDrafts = false,
): { summary: Array<[string, string]>; transactions: LedgerTxn[] } {
  const allEvents = partyLedgerTimeline(workspace, party, to, includeSellerDrafts);
  let balance = 0n;
  const transactions: LedgerTxn[] = [];
  for (const event of allEvents) {
    balance += event.business - event.money;
    if (!inDateRange(event.date, from, to)) continue;
    transactions.push({
      id: event.id,
      occurredAt: event.date,
      business: formatPaise(event.business),
      money: formatPaise(event.money),
      balance: formatPaise(balance),
      detail: event.detail,
    });
  }
  const periodEvents = allEvents.filter((event) =>
    inDateRange(event.date, from, to),
  );
  const business = periodEvents.reduce(
    (total, event) => total + (event.id.startsWith("opening-")?0n:event.business),
    0n,
  );
  const money = periodEvents.reduce((total, event) => total + event.money, 0n);
  const paidLabel =
    party.partyType === "STOCKIST" || party.partyType === "SERVICE_STOCKIST"
      ? "Paid"
      : "Received";
  return {
    summary: [
      ["Net Business", formatPaise(business)],
      [paidLabel, formatPaise(money)],
      ["Balance", formatPaise(balance)],
    ],
    transactions,
  };
}

export function splitText(split: Record<string, string>) {
  return PARTY_PAYMENT_METHODS.filter(([method]) => BigInt(split[method] || "0") > 0n)
    .map(([method, label]) => `${label} ${formatPaise(split[method] || "0")}`)
    .join(" + ");
}

export function buildPartyLedgerBooks(
  workspace: LotteryWorkspace,
  type: Extract<LedgerBookType, "seller" | "stockist" | "customer">,
  from: string,
  to: string,
  includeSellerDrafts: boolean,
): LedgerBook[] {
  const parties = workspace.parties.filter((party) =>
    type === "seller"
      ? party.partyType === "SELLER"
      : type === "stockist"
        ? party.partyType === "STOCKIST" ||
          party.partyType === "SERVICE_STOCKIST"
        : party.partyType === "CUSTOMER",
  );
  return parties.map((party) => {
    const ledger = makePartyLedgerTransactions(workspace, party, from, to, includeSellerDrafts);
    return {
      id: party.id,
      category: type,
      subtype: type,
      accountId: party.id,
      accountKind: "party",
      name: party.name,
      typeLabel: type==="seller"&&includeSellerDrafts?"Seller working ledger (includes drafts)":ledgerBookLabel(type),
      summary: ledger.summary,
      transactions: ledger.transactions,
    };
  });
}
