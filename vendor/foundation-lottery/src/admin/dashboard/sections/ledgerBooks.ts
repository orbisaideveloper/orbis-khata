import { type LotteryWorkspace } from "../../models/lotteryAccountingTypes";
import { type LedgerBook, type LedgerBookType, inDateRange, sumBigInt, simpleDerivedBook, dateKey } from "./ledgerTypes";
import { formatPaise } from "../../models/lotteryAccountingMoney";
import { buildPartyLedgerBooks } from "./ledgerEvents";
import { buildSaleLedgerBooks, buildPurchaseLedgerBooks, buildReturnLedgerBooks, buildCommissionOrTdsLedgerBooks, buildExpenseLedgerBooks } from "./ledgerTrade";
import { buildPaymentLedgerBooks, buildMoneyLedgerBooks } from "./ledgerMoney";


function buildPwtLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "pwt";
  const incoming = subtype === "received";
  const rows = workspace.payments.filter(
    (payment) =>
      inDateRange(payment.occurredAt, from, to) &&
      BigInt(payment.methodSplit.pwtPaise || "0") > 0n &&
      (incoming
        ? payment.direction === "RECEIPT"
        : payment.direction !== "RECEIPT"),
  );
  const total = sumBigInt(rows.map((p) => p.methodSplit.pwtPaise || "0"));
  return [
    simpleDerivedBook({
      id: `pwt-${subtype}`,
      type,
      subtype,
      accountId: null,
      accountKind: null,
      name: incoming ? "PWT Received" : "PWT Redeemed",
      typeLabel: "PWT / Prize Ledger",
      rows: rows.map((payment) => ({
        id: payment.id,
        occurredAt: payment.occurredAt,
        business: formatPaise(payment.methodSplit.pwtPaise || "0"),
        money: "—",
        balance: incoming ? "Received" : "Redeemed",
        detail: `${payment.partyName} · ${payment.reference}`,
      })),
      summary: [
        ["Entries", rows.length.toString()],
        [incoming ? "Received" : "Redeemed", formatPaise(total)],
        ["PWD", formatPaise(total)],
      ],
    }),
  ];
}

function buildStockLedgerBooks(
  workspace: LotteryWorkspace,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "stock";
  const days = new Set<string>();
  for (const sale of [...workspace.sales, ...workspace.draftSales])
    if (inDateRange(sale.occurredAt, from, to)) days.add(dateKey(sale.occurredAt));
  for (const entry of workspace.stockistEntries)
    if (inDateRange(entry.occurredAt, from, to)) days.add(dateKey(entry.occurredAt));
  for (const bill of workspace.customerBills)
    if (inDateRange(bill.occurredAt, from, to)) days.add(dateKey(bill.occurredAt));
  const transactions = [...days]
    .sort()
    .map((day) => {
      const purchase = workspace.stockistEntries
        .filter((entry) => dateKey(entry.occurredAt) === day)
        .reduce((total, entry) => total + BigInt(entry.netPurchaseQuantity), 0n);
      const sellerSale = [...workspace.sales, ...workspace.draftSales]
        .filter((sale) => dateKey(sale.occurredAt) === day)
        .reduce((total, sale) => total + BigInt(sale.netTickets), 0n);
      const customerSale = workspace.customerBills
        .filter((bill) => dateKey(bill.occurredAt) === day)
        .reduce((total, bill) => total + BigInt(bill.quantity), 0n);
      return {
        id: day,
        occurredAt: `${day}T00:00:00.000Z`,
        business: `${purchase} purchase`,
        money: `${sellerSale + customerSale} sold`,
        balance: `${purchase - sellerSale - customerSale} diff`,
        detail: "Stock is checked per business date.",
      };
    });
  const purchase = workspace.stockistEntries
    .filter((entry) => inDateRange(entry.occurredAt, from, to))
    .reduce((total, entry) => total + BigInt(entry.netPurchaseQuantity), 0n);
  const sale =
    [...workspace.sales, ...workspace.draftSales]
      .filter((entry) => inDateRange(entry.occurredAt, from, to))
      .reduce((total, entry) => total + BigInt(entry.netTickets), 0n) +
    workspace.customerBills
      .filter((entry) => inDateRange(entry.occurredAt, from, to))
      .reduce((total, entry) => total + BigInt(entry.quantity), 0n);
  return [
    simpleDerivedBook({
      id: "stock-summary",
      type,
      subtype: "stock",
      accountId: null,
      accountKind: null,
      name: "Lottery Stock",
      typeLabel: "Stock Ledger",
      rows: transactions,
      summary: [
        ["Net Purchase", purchase.toString()],
        ["Net Sale", sale.toString()],
        ["Difference", (purchase - sale).toString()],
      ],
    }),
  ];
}

export function buildLedgerBooks(
  workspace: LotteryWorkspace,
  type: LedgerBookType,
  subtype: string,
  from: string,
  to: string,
  includeSellerDrafts = false,
): LedgerBook[] {
  switch (type) {
    case "seller":
    case "stockist":
    case "customer":
      return buildPartyLedgerBooks(workspace, type, from, to, includeSellerDrafts);
    case "sale":
      return buildSaleLedgerBooks(workspace, subtype, from, to);
    case "purchase":
      return buildPurchaseLedgerBooks(workspace, subtype, from, to);
    case "return":
      return buildReturnLedgerBooks(workspace, subtype, from, to);
    case "commission":
    case "tds":
      return buildCommissionOrTdsLedgerBooks(workspace, type, subtype, from, to);
    case "expense":
      return buildExpenseLedgerBooks(workspace, subtype, from, to);
    case "payment":
      return buildPaymentLedgerBooks(workspace, subtype, from, to);
    case "money":
      return buildMoneyLedgerBooks(workspace, subtype, from, to);
    case "pwt":
      return buildPwtLedgerBooks(workspace, subtype, from, to);
    default:
      return buildStockLedgerBooks(workspace, from, to);
  }
}
