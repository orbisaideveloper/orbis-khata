import { type LotteryWorkspace } from "../../models/lotteryAccountingTypes";
import { type LedgerBook, type LedgerBookType, inDateRange, throughDate, simpleDerivedBook, sumBigInt, type LedgerTxn, type MoneyMethod, PARTY_PAYMENT_METHODS } from "./ledgerTypes";
import { expenseProfileLabel } from "../../../../../../src/lottery/priority-balances";
import { formatPaise } from "../../models/lotteryAccountingMoney";
import { splitText } from "./ledgerEvents";


export function moneyMethodBalances(workspace: LotteryWorkspace, through?: string) {
  const result: Record<MoneyMethod, bigint> = {
    cashPaise: 0n,
    bankPaise: 0n,
    upiPaise: 0n,
    chequePaise: 0n,
    pwtPaise: 0n,
  };
  for (const payment of workspace.payments) {
    if (through && !throughDate(payment.occurredAt, through)) continue;
    const sign = payment.direction === "RECEIPT" ? 1n : -1n;
    for (const [method] of PARTY_PAYMENT_METHODS) {
      result[method] += sign * BigInt(payment.methodSplit[method] || "0");
    }
  }
  for (const payment of workspace.expensePayments) {
    if (through && !throughDate(payment.occurredAt, through)) continue;
    result.cashPaise -= BigInt(payment.cashPaise);
    result.bankPaise -= BigInt(payment.bankPaise);
  }
  return result;
}

export function buildPaymentLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "payment";
  if (subtype === "expense") {
    return workspace.expenseProfiles.map((profile) => {
      const rows = workspace.expensePayments.filter(
        (payment) =>
          payment.profileId === profile.id &&
          inDateRange(payment.occurredAt, from, to),
      );
      return simpleDerivedBook({
        id: `expense-payment-${profile.id}`,
        type,
        subtype,
        accountId: profile.id,
        accountKind: "expense",
        name: expenseProfileLabel(profile, workspace.expenseCategories),
        typeLabel: "Expense Payment",
        rows: rows.map((payment) => ({
          id: payment.id,
          occurredAt: payment.occurredAt,
          business: formatPaise(payment.totalAmountPaise),
          money: `Cash ${formatPaise(payment.cashPaise)}`,
          balance: `Bank ${formatPaise(payment.bankPaise)}`,
          detail: payment.reference,
        })),
        summary: [
          ["Entries", rows.length.toString()],
          ["Paid", formatPaise(sumBigInt(rows.map((p) => p.totalAmountPaise)))],
          ["Methods", "Cash + Bank"],
        ],
      });
    });
  }
  const partyType =
    subtype === "seller"
      ? "SELLER"
      : subtype === "customer"
        ? "CUSTOMER"
        : "STOCKIST";
  return workspace.parties
    .filter((party) =>
      subtype === "stockist"
        ? party.partyType === "STOCKIST" ||
          party.partyType === "SERVICE_STOCKIST"
        : party.partyType === partyType,
    )
    .map((party) => {
      const direction = subtype === "stockist" ? "PAYMENT" : "RECEIPT";
      const rows = workspace.payments.filter(
        (payment) =>
          payment.partyId === party.id &&
          payment.direction === direction &&
          inDateRange(payment.occurredAt, from, to),
      );
      return simpleDerivedBook({
        id: `payment-${subtype}-${party.id}`,
        type,
        subtype,
        accountId: party.id,
        accountKind: "party",
        name: party.name,
        typeLabel: subtype === "stockist" ? "Stockist Payment" : "Receipt",
        rows: rows.map((payment) => ({
          id: payment.id,
          occurredAt: payment.occurredAt,
          business: formatPaise(payment.totalAmountPaise),
          money: splitText(payment.methodSplit),
          balance: "—",
          detail: payment.reference,
        })),
        summary: [
          ["Entries", rows.length.toString()],
          [
            direction === "RECEIPT" ? "Received" : "Paid",
            formatPaise(sumBigInt(rows.map((p) => p.totalAmountPaise))),
          ],
          ["Methods", "Cash/Bank/UPI/PWT"],
        ],
      });
    });
}

function partyMoneyLedgerRow(
  payment: LotteryWorkspace["payments"][number],
  amount: bigint,
  incoming: boolean,
): LedgerTxn {
  return {
    id: payment.id,
    occurredAt: payment.occurredAt,
    business: incoming ? formatPaise(amount) : "—",
    money: incoming ? "—" : formatPaise(amount),
    balance: incoming ? "Money In" : "Money Out",
    detail: `${payment.partyName} · ${payment.reference}`,
  };
}

function appendPartyMoneyLedgerRows(
  rows: LedgerTxn[],
  workspace: LotteryWorkspace,
  method: MoneyMethod,
  from: string,
  to: string,
) {
  let moneyIn = 0n;
  let moneyOut = 0n;
  for (const payment of workspace.payments) {
    if (!inDateRange(payment.occurredAt, from, to)) continue;
    const amount = BigInt(payment.methodSplit[method] || "0");
    if (amount === 0n) continue;
    const incoming = payment.direction === "RECEIPT";
    if (incoming) moneyIn += amount;
    else moneyOut += amount;
    rows.push(partyMoneyLedgerRow(payment, amount, incoming));
  }
  return { moneyIn, moneyOut };
}

function expensePaymentAmountForMethod(
  payment: LotteryWorkspace["expensePayments"][number],
  method: MoneyMethod,
) {
  if (method === "cashPaise") return BigInt(payment.cashPaise);
  if (method === "bankPaise") return BigInt(payment.bankPaise);
  return 0n;
}

function appendExpenseMoneyLedgerRows(
  rows: LedgerTxn[],
  workspace: LotteryWorkspace,
  method: MoneyMethod,
  from: string,
  to: string,
) {
  if (method !== "cashPaise" && method !== "bankPaise") return 0n;
  let moneyOut = 0n;
  for (const payment of workspace.expensePayments) {
    if (!inDateRange(payment.occurredAt, from, to)) continue;
    const amount = expensePaymentAmountForMethod(payment, method);
    if (amount === 0n) continue;
    moneyOut += amount;
    rows.push({
      id: `expense-${payment.id}`,
      occurredAt: payment.occurredAt,
      business: "—",
      money: formatPaise(amount),
      balance: "Money Out",
      detail: `${payment.profileName} · ${payment.reference}`,
    });
  }
  return moneyOut;
}

export function buildMoneyLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "money";
  const method = subtype as MoneyMethod;
  const rows: LedgerTxn[] = [];
  const partyTotals = appendPartyMoneyLedgerRows(rows, workspace, method, from, to);
  const expenseMoneyOut = appendExpenseMoneyLedgerRows(
    rows,
    workspace,
    method,
    from,
    to,
  );
  const moneyOut = partyTotals.moneyOut + expenseMoneyOut;
  return [
    simpleDerivedBook({
      id: `money-${method}`,
      type,
      subtype,
      accountId: null,
      accountKind: null,
      name:
        PARTY_PAYMENT_METHODS.find(([key]) => key === method)?.[1] || "Money",
      typeLabel: "Cash Flow Ledger",
      rows,
      summary: [
        ["Money In", formatPaise(partyTotals.moneyIn)],
        ["Money Out", formatPaise(moneyOut)],
        ["Net Flow", formatPaise(partyTotals.moneyIn - moneyOut)],
      ],
    }),
  ];
}
