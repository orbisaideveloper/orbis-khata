import { accountingBusinessDate } from "../../models/lotteryAccountingBusinessDate";

export type MoneyMethod = "cashPaise" | "bankPaise" | "upiPaise" | "chequePaise" | "pwtPaise";
export type LedgerBookType =
  | "seller"
  | "customer"
  | "stockist"
  | "sale"
  | "purchase"
  | "return"
  | "commission"
  | "tds"
  | "expense"
  | "payment"
  | "money"
  | "pwt"
  | "stock";

export const PARTY_PAYMENT_METHODS: Array<[MoneyMethod, string]> = [
  ["cashPaise", "Cash"],
  ["bankPaise", "Bank"],
  ["upiPaise", "UPI"],
  ["chequePaise", "Cheque"],
  ["pwtPaise", "PWD"],
];
export const dateKey = accountingBusinessDate;

export function inDateRange(value: string, from: string, to: string) {
  const day = dateKey(value);
  return Boolean(day && day >= from && day <= to);
}

export function throughDate(value: string, to: string) {
  const day = dateKey(value);
  return Boolean(day && day <= to);
}

export function sumBigInt(values: Iterable<string | number | bigint>) {
  let total = 0n;
  for (const value of values) total += BigInt(value);
  return total;
}

export type LedgerTxn = {
  id: string;
  occurredAt: string;
  business: string;
  money: string;
  balance: string;
  detail: string;
};

export type LedgerBook = {
  id: string;
  category: LedgerBookType;
  subtype: string;
  accountId: string | null;
  accountKind: "party" | "expense" | null;
  name: string;
  typeLabel: string;
  summary: Array<[string, string]>;
  transactions: LedgerTxn[];
};

export const LEDGER_BOOK_LABELS: Array<[LedgerBookType, string]> = [
  ["seller", "Seller Ledger"],
  ["customer", "Customer Ledger"],
  ["stockist", "Stockist Ledger"],
  ["sale", "Sales Ledger"],
  ["purchase", "Purchase Ledger"],
  ["return", "Return Ledger"],
  ["commission", "Commission Ledger"],
  ["tds", "TDS Ledger"],
  ["expense", "Expenses Ledger"],
  ["payment", "Payment Ledger"],
  ["money", "Cash Flow Ledger"],
  ["pwt", "PWT / Prize Ledger"],
  ["stock", "Stock Ledger"],
];

export function ledgerBookLabel(value: LedgerBookType) {
  return LEDGER_BOOK_LABELS.find(([key]) => key === value)?.[1] || "Ledger";
}

export function simpleDerivedBook({
  id,
  type,
  subtype,
  accountId,
  accountKind,
  name,
  typeLabel,
  rows,
  summary,
}: {
  id: string;
  type: LedgerBookType;
  subtype: string;
  accountId: string | null;
  accountKind: "party" | "expense" | null;
  name: string;
  typeLabel: string;
  rows: LedgerTxn[];
  summary: Array<[string, string]>;
}): LedgerBook {
  return {
    id,
    category: type,
    subtype,
    accountId,
    accountKind,
    name,
    typeLabel,
    summary,
    transactions: rows,
  };
}
