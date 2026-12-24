import type { ExpenseSchedule } from "../../../../../src/expense-profiles/schedule.ts";
export type LotteryPartyType =
  "STOCKIST" | "SERVICE_STOCKIST" | "SELLER" | "CUSTOMER";

type LotteryPaymentDirection = "RECEIPT" | "PAYMENT" | "EXPENSE";

type LotteryStockMovementType =
  "RECEIPT" | "DISPATCH" | "RETURN" | "STOCKIST_RETURN" | "ADJUSTMENT";

export interface LotteryOrganization {
  tdsBaseRateBps?:number;
  tdsRules?:{from:string;rateBps:number}[];
  paymentOptions?:{upi:boolean;cheque:boolean;bankChannels:string[]};
  id: string;
  name: string;
  tdsRateBps: number;
  userLedgerStorage: "CLOUD" | "DEVICE";
  status: string;
  createdAt: string;
}

export interface LotteryParty {
  openingBalancePaise?: string;
  openingBalanceDate?: string;
  id: string;
  organizationId: string;
  partyType: LotteryPartyType;
  name: string;
  email: string | null;
  phone: string | null;
  uniqueCode: string;
  ticketRatePaise: string;
  status: string;
}

interface LotteryPeriod {
  id: string;
  organizationId: string;
  label: string;
  startsAt: string;
  endsAt: string;
  status: string;
}

interface LotteryStockMovement {
  id: string;
  partyId: string | null;
  sourceReceiptId?: string | null;
  returnSession?: "MORNING" | "DAY" | "EVENING" | null;
  partyName: string | null;
  movementType: LotteryStockMovementType;
  quantity: string;
  unitRatePaise: string;
  grossPurchasePaise: string;
  commissionPaise: string;
  tdsRateBps: number;
  tdsPaise: string;
  netPayablePaise: string;
  reference: string;
  occurredAt: string;
}

interface LotterySaleFields {
  updatedAt?: string;
  createdAt?: string;
  id: string;
  partyId: string;
  partyName: string;
  periodId: string | null;
  periodLabel: string | null;
  reference: string;
  syncVersion?: number;
  dispatchQuantity: number;
  morningReturnQuantity: number;
  dayReturnQuantity: number;
  eveningReturnQuantity: number;
  returnQuantity: number;
  netTickets: number;
  ticketRatePaise: string;
  grossSalesPaise: string;
  commissionRateBps: number;
  commissionPaise: string;
  tdsRateBps: number;
  tdsPaise: string;
  netPayablePaise: string;
  occurredAt: string;
}

export interface LotterySale extends LotterySaleFields {
  settledPaise: string;
  outstandingPaise: string;
  status: "POSTED";
}

export interface LotteryDraftSale extends LotterySaleFields {
  status: "DRAFT";
  correctionOfSaleId: string | null;
}

/**
 * The Daily Seller screen needs only this stable server identity after an
 * autosave. Keeping the small response shape here prevents a background save
 * from having to reload and replace the whole workspace while the Admin is
 * still typing.
 */
export type LotteryDailySellerDraftIdentity = Pick<
  LotteryDraftSale,
  "id" | "reference" | "status"
> & {
  syncVersion?: number;
};

export interface LotteryDailyStockistEntryIdentity {
  partyId: string;
  occurredAt: string;
}

interface LotteryStockistEntry extends LotteryDailyStockistEntryIdentity {
  updatedAt?: string;
  createdAt?: string;
  correctionVersion?: number;
  id: string;
  partyName: string;
  reference: string;
  purchaseQuantity: string;
  morningReturnQuantity: string;
  dayReturnQuantity: string;
  eveningReturnQuantity: string;
  totalReturnQuantity: string;
  netPurchaseQuantity: string;
  unitRatePaise: string;
  grossPurchasePaise: string;
  commissionPaise: string;
  tdsRateBps: number;
  tdsPaise: string;
  netPayablePaise: string;
  source: "DAILY" | "LEGACY";
}

export interface LotteryPayment {
  updatedAt?: string;
  createdAt?: string;
  correctionVersion?: number;
  bankChannel?:string;
  id: string;
  partyId: string;
  partyName: string;
  periodId: string | null;
  periodLabel: string | null;
  direction: LotteryPaymentDirection;
  totalAmountPaise: string;
  methodSplit: Record<string, string>;
  reference: string;
  settledPaise: string;
  availablePaise: string;
  occurredAt: string;
}

interface LotterySettlement {
  id: string;
  saleId: string;
  paymentId: string;
  amountPaise: string;
  createdAt: string;
  saleReference: string;
  paymentReference: string;
}

interface LotteryLedgerEntry {
  id: string;
  sourceType: string;
  sourceId: string;
  lineNumber: number;
  accountCode: string;
  side: "DEBIT" | "CREDIT";
  amountPaise: string;
  occurredAt: string;
}

interface LotteryAuditEvent {
  id: string;
  eventType: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

export interface LotteryTdsReconciliation {
  generatedPayablePaise: string;
  recordedCreditPaise: string;
  legacyUnclassifiedPaise: string;
  /** Comparison only; payable and credit remain separate accounts. */
  comparisonDifferencePaise: string;
  settlementStatus: "NOT_RECORDED";
}

interface VerifiedLotterySummary {
  verified: boolean;
  moneyUnit: "PAISE";
  salesCount: number;
  paymentCount: number;
  grossSalesPaise: string;
  commissionPaise: string;
  tdsPaise: string;
  netPayablePaise: string;
  collectedPaise: string;
  outgoingPaise: string;
  expensePaise: string;
  outstandingPaise: string;
  operatingResultPaise: string;
  netCashFlowPaise: string;
  accruedExpensePaise?: string;
  paidExpensePaise?: string;
  grossCustomerSalesPaise?: string;
  grossPurchasePaise?: string;
  stockistCommissionPaise?: string;
  pwtBalancePaise?: string;
  methodBalances?: Record<string, string>;
  tdsReconciliation?: LotteryTdsReconciliation;
  stock: {
    received: string;
    dispatched: string;
    returned: string;
    stockistReturned: string;
    adjustment: string;
    closing: string;
  };
  anomalies: string[];
}

interface LotteryInsight {
  skill: string;
  status: string;
  amountPaise?: string;
  commissionPaise?: string;
  tdsPaise?: string;
  findings?: string[];
  sourceFields: string[];
}


export interface LotteryExpenseCategory {
  id: string;
  organizationId: string;
  name: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface LotteryExpenseProfile {
  schedule?: ExpenseSchedule;
  openingBalancePaise?: string;
  openingBalanceDate?: string;
  id: string;
  organizationId: string;
  categoryId: string;
  name: string;
  usualAmountPaise: string;
  scheduleType?: "ONE_TIME" | "MONTHLY";
  recurringStartsAt?: string | null;
  note: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

interface LotteryExpenseBill {
  id: string;
  organizationId: string;
  profileId: string;
  profileName: string;
  categoryId: string;
  categoryName: string;
  amountPaise: string;
  reference: string;
  billingMonth?: string | null;
  occurredAt: string;
  createdAt: string;
}

interface LotteryExpensePayment {
  id: string;
  organizationId: string;
  profileId: string;
  profileName: string;
  categoryId: string;
  categoryName: string;
  totalAmountPaise: string;
  cashPaise: string;
  bankPaise: string;
  reference: string;
  occurredAt: string;
  createdAt: string;
}

interface LotteryCustomerBill {
  id: string;
  organizationId: string;
  partyId: string;
  partyName: string;
  quantity: string;
  unitRatePaise: string;
  amountPaise: string;
  reference: string;
  occurredAt: string;
  createdAt: string;
}

export interface LotteryWorkspace {
  historyView?: 'compact-v1';
  serviceCapabilities?: { sellerAtomicSaveV1?: true; partyDayCorrectionV1?: true };
  organization: LotteryOrganization;
  parties: LotteryParty[];
  archivedParties?: LotteryParty[];
  periods: LotteryPeriod[];
  stockMovements: LotteryStockMovement[];
  stockistEntries: LotteryStockistEntry[];
  sales: LotterySale[];
  draftSales: LotteryDraftSale[];
  payments: LotteryPayment[];
  settlements: LotterySettlement[];
  ledgerEntries: LotteryLedgerEntry[];
  auditEvents: LotteryAuditEvent[];
  expenseCategories: LotteryExpenseCategory[];
  expenseProfiles: LotteryExpenseProfile[];
  expenseBills: LotteryExpenseBill[];
  expensePayments: LotteryExpensePayment[];
  customerBills: LotteryCustomerBill[];
  voidedExpenseMonths?: Array<{ profileId: string; billingMonth: string }>;
  voidedTransactions?: Array<{
    entityType: string; entityId: string; createdAt: string;
    previousSnapshot: Record<string, unknown>;
  }>;
  summary: VerifiedLotterySummary;
  insights: LotteryInsight[];
}

export interface LotterySalePreview {
  calculated: {
    netTickets: string;
    grossSalesPaise: string;
    commissionPaise: string;
    tdsPaise: string;
    netPayablePaise: string;
  };
  ledger: Array<{
    lineNumber: number;
    accountCode: string;
    side: "DEBIT" | "CREDIT";
    amountPaise: string;
  }>;
}

