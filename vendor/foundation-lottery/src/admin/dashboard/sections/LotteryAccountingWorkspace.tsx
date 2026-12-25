import { OwnerDayCorrection } from '../../../../../../src/lottery/OwnerDayCorrection';
import { OwnerLotteryStatement } from '../../../../../../src/lottery/OwnerLotteryStatement';
import { expenseProfileLabel, lotteryPriorityBalances, type PriorityRow } from "../../../../../../src/lottery/priority-balances";
import {recoverSellerEntry, readSellerRecoveryWorkspace, acknowledgeExactNativeLegacySeller, usesPhoneSellerRecovery} from '../../../../../../src/lottery/seller-recovery';
import {LotterySyncDetails} from "../../../../../../src/lottery/LotterySyncDetails";
import {useMasterPartyLink} from '../../../../../../src/customer-view/useMasterPartyLink';
import {MasterPartyLink} from '../../../../../../src/customer-view/MasterPartyLink';
import {projectedLotteryExpenseBills} from "../../models/lotteryAccountingExpenseBalance";
import { ScheduleFields, WorkSwitch } from "../../../../../../src/expense-profiles/ScheduleFields";
import { changeWork, type ExpenseSchedule } from "../../../../../../src/expense-profiles/schedule";
import {BankFolder} from "../../../../../../src/lottery/BankFolder";
import {LotteryPreferences} from "../../../../../../src/lottery/LotteryPreferences";
import {CommissionStatement} from '../../../../../../src/lottery/CommissionStatement';
import type {CommissionSide} from '../../../../../../src/lottery/commission-statement';
import {lotteryDashboardBounds,type LotteryDashboardPeriod} from '../../../../../../src/lottery/dashboard-period';
import {lotteryLabel} from '../../../../../../src/lottery/copy';
import {useLotteryLanguage} from '../../../../../../src/lottery/language';
import {inLanguage} from '../../../../../../src/localize';
import {workspaceDiagnosticFrom, type WorkspaceDiagnostic} from '../../../../../../src/lottery/workspace-diagnostic';
import {LotteryWorkspaceHistory} from '../../../../../../src/lottery/LotteryWorkspaceHistory';
import {LotteryCashDetails} from '../../../../../../src/lottery/LotteryCashDetails';
import {useTutorial} from '../../../../../../src/tutorial';
import {lotteryOpening} from '../../../../../../src/lottery/opening-balance';
import {PartyOpeningFields,LotteryContact,partyOpeningForm,openingPayload} from '../../../../../../src/lottery/PartyOpeningFields';
import { navigationBoolean, navigationChoice, navigationDate, navigationDateString, navigationKey, navigationString, useNavigationState } from "../../navigation/useNavigationState";
import { lotteryBusinessMetrics } from "../../models/lotteryAccountingBusinessMetrics";
import { accountingBusinessDate, accountingToday } from "../../models/lotteryAccountingBusinessDate";
import { lotteryExpenseOutstanding } from "../../models/lotteryAccountingExpenseBalance";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, LoaderCircle, RefreshCw } from "lucide-react";
import { DailySellerEntry, clearPendingRow, sellerRecoveryFallbackToken, resolveSellerRecoveryFallback } from "./DailySellerEntry";
import { DailyStockistEntry } from "./DailyStockistEntry";
import {
  LedgerTransactionDetail,
  type LedgerTransactionContext,
} from "./LedgerTransactionDetail";
import { LotteryEntryToolbar } from "./LotteryEntryToolbar";
import { WorkspaceSectionTabs } from "./WorkspaceSectionTabs";
import {
  lotteryAccountingClient,
  type LotteryAccountingClient,
  type LotteryRecordedPayment,
} from "../../models/lotteryAccountingClient";
import {
  accountingLocalPartitionKey,
  accountingSellerWorkingKey,
  getLotteryAccountingLocalStore,
  type AccountingLocalScope,
  type AccountingLocalSyncState,
  type AccountingSellerWorkingRecord,
  type AccountingSellerWorkingRow,
  type LotteryAccountingLocalStore,
} from "../../models/lotteryAccountingLocalStore";
import {
  projectSellerWorkingRecords,
  sellerWorkingRecordConfirmed,
  sellerWorkingRecordMatchesPosted,
  sellerWorkingRecordVoided,
} from "../../models/lotteryAccountingLocalProjection";
import {
  formatPaise,
  rupeesToPaise,
} from "../../models/lotteryAccountingMoney";
import type {
  LotteryExpenseCategory,
  LotteryExpenseProfile,
  LotteryParty,
  LotteryPartyType,
  LotteryPayment,
  LotteryWorkspace,
} from "../../models/lotteryAccountingTypes";

type LotteryAccountingWorkspaceTab =
  | "dashboard"
  | "daily"
  | "payment"
  | "ledger"
  | "ai"
  | "masters";
type WorkspaceTab = LotteryAccountingWorkspaceTab;

type LotteryAccountingWorkspaceNavigationRequest = Readonly<{
  id: number;
  tab: LotteryAccountingWorkspaceTab;
  ledgerView?: "party";
}>;

type SellerWorkingRowsLoad = {
  records: AccountingSellerWorkingRecord[];
  failed: boolean;
};

async function loadSellerWorkingRows(
  localStore: LotteryAccountingLocalStore | null,
  scope: AccountingLocalScope,
): Promise<SellerWorkingRowsLoad> {
  if (!localStore) return { records: [], failed: false };
  try {
    return {
      records: await localStore.listSellerRows(scope),
      failed: false,
    };
  } catch {
    return { records: [], failed: true };
  }
}

function clearConfirmedSellerWorkingRows(
  localStore: LotteryAccountingLocalStore | null,
  scope: AccountingLocalScope,
  currentWorkspace: LotteryWorkspace,
  records: AccountingSellerWorkingRecord[],
  onRemoveFailure: () => void,
  clearConfirmed = true,
) {
  if (!localStore) return;
  for (const record of records) {
    if (!(clearConfirmed && sellerWorkingRecordConfirmed(currentWorkspace, record)) && !sellerWorkingRecordVoided(currentWorkspace, record)) continue;
    void localStore
      .removeSellerRow(scope, record.partyId, record.occurredAt)
      .catch(onRemoveFailure);
  }
}
type DailyMode = "SELLER" | "STOCKIST" | "CASH_CUSTOMER" | "EXPENSE";
type PartyMasterType = Extract<LotteryPartyType, "SELLER" | "STOCKIST" | "CUSTOMER">;
type PaymentKind = "SELLER" | "STOCKIST" | "CUSTOMER" | "EXPENSE";
type MoneyMethod = "cashPaise" | "bankPaise" | "upiPaise" | "chequePaise" | "pwtPaise";
type LedgerPeriod = "today" | "7d" | "10d" | "month" | "year" | "custom";
type DashboardPeriod = LotteryDashboardPeriod;
type SellerFlush = () => Promise<boolean>;
type SellerPersistenceTracker = <T,>(action: () => Promise<T>) => Promise<T>;
type SellerLocalStateChange = (
  occurredAt: string,
  row: AccountingSellerWorkingRow,
  syncState: AccountingLocalSyncState,
) => void;
type LedgerBookType =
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

const validWorkspaceTab = navigationChoice<WorkspaceTab>(["dashboard", "daily", "payment", "ledger", "ai", "masters"]);
const validLedgerBook = navigationChoice<LedgerBookType>(["seller", "customer", "stockist", "sale", "purchase", "return", "commission", "tds", "expense", "payment", "money", "pwt", "stock"]);
const validLedgerPeriod = navigationChoice<LedgerPeriod>(["today", "7d", "10d", "month", "year", "custom"]);
const validLedgerView = navigationChoice<"list" | "table">(["list", "table"]);

const WORKSPACE_TABS: Array<[WorkspaceTab, string]> = [
  ["dashboard", "Dashboard"],
  ["daily", "Daily entry"],
  ["payment", "Payment"],
  ["ledger", "Ledger"],
  ["ai", "AI"],
  ["masters", "Masters"],
];

const PARTY_PAYMENT_METHODS: Array<[MoneyMethod, string]> = [
  ["cashPaise", "Cash"],
  ["bankPaise", "Bank"],
  ["upiPaise", "UPI"],
  ["chequePaise", "Cheque"],
  ["pwtPaise", "PWD"],
];

const DASHBOARD_PERIODS: Array<[DashboardPeriod, string]> = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["week", "This week"],
  ["month", "Month"],
  ["custom", "Custom"],
];

const CONTROL =
  "w-full rounded-xl border border-emerald-100 bg-white px-3 py-2.5 text-xs text-slate-800 outline-hidden placeholder:text-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100";
const LIGHT_CARD =
  "rounded-[22px] border border-emerald-100/90 bg-linear-to-br from-white via-emerald-50/20 to-orange-50/35 p-4 shadow-[0_10px_28px_rgba(15,68,50,0.055)]";
const SOFT_BUTTON =
  "rounded-xl border border-emerald-100 bg-white px-3 py-2 text-[10px] font-bold text-slate-600";
const ACTIVE_BUTTON =
  "rounded-xl border border-emerald-200 bg-linear-to-r from-emerald-100 to-orange-100 px-3 py-2 text-[10px] font-black text-emerald-900";
const EDIT_PARTY_STORAGE_KEY = "orbis-accounting-edit-party";
const EDIT_EXPENSE_STORAGE_KEY = "orbis-accounting-edit-expense";
const ALL_ACCOUNTS = "__ALL__";

function emptyPaymentAmounts(): Record<MoneyMethod, string> {
  return { cashPaise: "", bankPaise: "", upiPaise: "", chequePaise: "", pwtPaise: "" };
}

const businessDateToday = accountingToday;
const dateKey = accountingBusinessDate;

function addDays(day: string, days: number) {
  const value = new Date(`${day}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function monthStart(day: string) {
  return `${day.slice(0, 7)}-01`;
}

function yearStart(day: string) {
  return `${day.slice(0, 4)}-01-01`;
}

function periodBounds(
  period: LedgerPeriod,
  customFrom: string,
  customTo: string,
) {
  const today = businessDateToday();
  if (period === "today") return { from: today, to: today };
  if (period === "7d") return { from: addDays(today, -6), to: today };
  if (period === "10d") return { from: addDays(today, -9), to: today };
  if (period === "month") return { from: monthStart(today), to: today };
  if (period === "year") return { from: yearStart(today), to: today };
  const from = customFrom || today;
  const to = customTo && customTo >= from ? customTo : from;
  return { from, to };
}

function inDateRange(value: string, from: string, to: string) {
  const day = dateKey(value);
  return Boolean(day && day >= from && day <= to);
}

function throughDate(value: string, to: string) {
  const day = dateKey(value);
  return Boolean(day && day <= to);
}

function sumBigInt(values: Iterable<string | number | bigint>) {
  let total = 0n;
  for (const value of values) total += BigInt(value);
  return total;
}

type SellerQuantityField = "dispatchQuantity" | "returnQuantity";

function sumPartySaleQuantity(
  sales: ReadonlyArray<{
    partyId: string;
    dispatchQuantity: number;
    returnQuantity: number;
  }>,
  partyId: string,
  field: SellerQuantityField,
) {
  return sales
    .filter((sale) => sale.partyId === partyId)
    .reduce((total, sale) => total + BigInt(sale[field]), 0n);
}

function LedgerTransactionHeader({
  includeAccount = false,
  category,
  subtype,
}: {
  includeAccount?: boolean;
  category?: LedgerBookType;
  subtype?: string;
}) {
  const [business, money, balance] = ledgerAmountHeaders(category, subtype);
  return (
    <thead className="bg-emerald-50/60 text-[7px] uppercase text-slate-500">
      <tr>
        {includeAccount && <th className="px-2 py-2">Account</th>}
        <th className="px-2 py-2">Date</th>
        <th className="px-2 py-2">{business}</th>
        <th className="px-2 py-2">{money}</th>
        <th className="px-2 py-2">{balance}</th>
        <th className="px-2 py-2">Details</th>
      </tr>
    </thead>
  );
}

function ledgerAmountHeaders(category?: LedgerBookType, subtype?: string) {
  if (category === "sale" && subtype === "seller") return ["Gross", "Net bill", "Tickets"];
  if (category === "seller") return ["Net bill", "Received", "Balance"];
  return ["Business / Bill", "Paid / Received / TDS", "Balance / Net"];
}

function paiseInput(value: bigint) {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, "0")}`;
}

function parseAmount(value: string) {
  const paise = rupeesToPaise(value);
  return paise ? BigInt(paise) : null;
}

function displayDate(value: string) {
  const key = dateKey(value);
  if (!key) return value;
  const parsed = new Date(`${key}T00:00:00.000Z`);
  return parsed.toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function moneyMethodBalances(workspace: LotteryWorkspace, through?: string) {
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

function partyPaymentTotal(
  workspace: LotteryWorkspace,
  partyId: string,
  direction: "RECEIPT" | "PAYMENT",
  through: string,
) {
  return workspace.payments
    .filter(
      (payment) =>
        payment.partyId === partyId &&
        payment.direction === direction &&
        throughDate(payment.occurredAt, through),
    )
    .reduce((total, payment) => total + BigInt(payment.totalAmountPaise), 0n);
}

function findLotteryParty(workspace: LotteryWorkspace, partyId: string) {
  return workspace.parties.find(party => party.id === partyId) ??
    workspace.archivedParties?.find(party => party.id === partyId);
}

function sellerOutstanding(workspace: LotteryWorkspace, partyId: string, through: string) {
  const due = [...workspace.sales, ...workspace.draftSales]
    .filter((sale) => sale.partyId === partyId && throughDate(sale.occurredAt, through))
    .reduce((total, sale) => total + BigInt(sale.netPayablePaise), 0n);
  return lotteryOpening(findLotteryParty(workspace, partyId),through) + due - partyPaymentTotal(workspace, partyId, "RECEIPT", through);
}

function stockistOutstanding(
  workspace: LotteryWorkspace,
  partyId: string,
  through: string,
) {
  const due = workspace.stockistEntries
    .filter((entry) => entry.partyId === partyId && throughDate(entry.occurredAt, through))
    .reduce((total, entry) => total + BigInt(entry.netPayablePaise), 0n);
  return lotteryOpening(findLotteryParty(workspace, partyId),through) + due - partyPaymentTotal(workspace, partyId, "PAYMENT", through);
}

function customerOutstanding(
  workspace: LotteryWorkspace,
  partyId: string,
  through: string,
) {
  const due = workspace.customerBills
    .filter((bill) => bill.partyId === partyId && throughDate(bill.occurredAt, through))
    .reduce((total, bill) => total + BigInt(bill.amountPaise), 0n);
  return lotteryOpening(findLotteryParty(workspace, partyId),through) + due - partyPaymentTotal(workspace, partyId, "RECEIPT", through);
}

const expenseOutstanding = lotteryExpenseOutstanding;

const periodBusinessMetrics = lotteryBusinessMetrics;

function Metric({
  label,
  value,
  tone = "green",
  children,
  onClick,
  selected,
}: Readonly<{
  label: string;
  value: string;
  tone?: "green" | "orange" | "blue" | "violet";
  children?: React.ReactNode;
  onClick?: () => void;
  selected?: boolean;
}>) {
  const language=useLotteryLanguage();
  const toneClass = {
    green: "from-emerald-50 to-emerald-100/45 border-emerald-100",
    orange: "from-orange-50 to-amber-100/45 border-orange-100",
    blue: "from-blue-50 to-sky-100/45 border-blue-100",
    violet: "from-violet-50 to-purple-100/45 border-violet-100",
  }[tone];
  const content = (
    <>
      <p className="text-[8px] font-black uppercase tracking-[0.08em] text-slate-500">
        {lotteryLabel(language,label)}
      </p>
      <p className="mt-1 text-lg font-black tracking-tight text-slate-950">{lotteryLabel(language,value)}</p>
      {children}
    </>
  );
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={selected}
      data-lottery-active={selected || undefined}
      data-tone={tone} className={`lottery-metric min-w-0 rounded-2xl border bg-linear-to-br p-3 text-left shadow-[inset_0_1px_0_rgba(255,255,255,.9)] ${toneClass}`}
    >
      {content}
    </button>
  ) : (
    <div
      data-tone={tone} className={`lottery-metric min-w-0 rounded-2xl border bg-linear-to-br p-3 ${toneClass}`}
    >
      {content}
    </div>
  );
}

function InlineNotice({
  tone = "green",
  children,
}: Readonly<{ tone?: "green" | "orange"; children: React.ReactNode }>) {
  return (
    <div
      className={`rounded-xl border p-3 text-[9px] leading-relaxed ${
        tone === "green"
          ? "border-emerald-100 bg-emerald-50/60 text-emerald-900"
          : "border-orange-100 bg-orange-50/70 text-orange-900"
      }`}
    >
      {children}
    </div>
  );
}

function SectionCard({
  title,
  hint,
  children,
}: Readonly<{
  title: string;
  hint?: string;
  children: React.ReactNode;
 }>) {
  return (
    <section className={LIGHT_CARD}>
      <h4 className="text-sm font-black text-slate-950">{title}</h4>
      {useTutorial() && hint && <p className="mt-1 text-[9px] leading-relaxed text-slate-500">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Button({
  active = false,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      data-lottery-active={active || undefined}
      className={`${active ? ACTIVE_BUTTON : SOFT_BUTTON} ${props.className || ""}`}
    >
      {children}
    </button>
  );
}

type SimpleEntryProps = Readonly<{
  workspace: LotteryWorkspace;
  organizationId: string;
  busy: boolean;
  onSave: (payload: Record<string, unknown>) => Promise<boolean>;
}>;

function EntryDateField({
  value,
  onChange,
}: Readonly<{ value: string; onChange: (value: string) => void }>) {
  return (
    <label>
      <span className="text-[8px] font-bold text-slate-500">Date</span>
      <input
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={CONTROL}
      />
    </label>
  );
}

function ExpenseCategorySelect({
  categories,
  value,
  onChange,
  ariaLabel,
}: Readonly<{
  categories: LotteryExpenseCategory[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
}>) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={CONTROL}
    >
      {categories.map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ))}
    </select>
  );
}

interface LotteryAccountingWorkspaceProps {
  api?: LotteryAccountingClient;
  dashboardGreeting?: React.ReactNode;
  allowDeviceFinalize?: boolean;
  navigationRequest?: LotteryAccountingWorkspaceNavigationRequest | null;
  localScope?: Omit<AccountingLocalScope, "organizationId">;
  localStore?: LotteryAccountingLocalStore | null;
}

function workspaceReadCode(cause: unknown): string {
  const code = cause instanceof Error && "code" in cause ? cause.code : cause instanceof Error ? cause.message : null;
  return typeof code === "string" && /^(?:(?:LOTTERY|KHATA_DATA|ANDROID_LOCAL)_[A-Z0-9_]{1,65}|AUTH_REQUIRED|ORGANIZATION_NOT_FOUND)$/u.test(code)
    ? code : "LOTTERY_UNAVAILABLE";
}

export function LotteryAccountingWorkspace({
  api = lotteryAccountingClient,
  dashboardGreeting,
  allowDeviceFinalize,
  navigationRequest = null,
  localScope = { ownerKind: "ADMIN_REAL", ownerId: "admin-current" },
  localStore = getLotteryAccountingLocalStore(),
}: Readonly<LotteryAccountingWorkspaceProps>) {
  const finalizesSeller = localScope.ownerKind === "PUBLIC_USER" && Boolean(api.finalizeDailySellerEntry);
  const language = useLotteryLanguage();
  const recoveringRef = useRef(false);
  const [recoveryEpoch, setRecoveryEpoch] = useState(0);
  const [preferences,setPreferences]=useState<'tds'|'payments'|'inactive-parties'|null>(null);
  useEffect(()=>{const open=(event:Event)=>{const value=(event as CustomEvent).detail;if(value==='tds'||value==='payments'||value==='inactive-parties')setPreferences(value);};window.addEventListener('lottery-settings',open);return()=>window.removeEventListener('lottery-settings',open);},[]);
  const [organizations, setOrganizations] = useState<
    LotteryWorkspace["organization"][]
  >([]);
  const ownerScope = navigationKey("accounting", localScope.ownerKind, localScope.ownerId);
  const [organizationId, setOrganizationId] = useNavigationState(ownerScope + ":organization", "", navigationString);
  const navigationScope = navigationKey("accounting", localScope.ownerKind, localScope.ownerId, organizationId);
  const recoveryScopeRef = useRef(navigationScope);
  recoveryScopeRef.current = navigationScope;
  const [loadedWorkspace, setWorkspace] = useState<LotteryWorkspace | null>(null);
  const workspace = loadedWorkspace?.organization.id === organizationId ? loadedWorkspace : null;
  const [sellerWorkingRecords, setSellerWorkingRecords] = useState<
    AccountingSellerWorkingRecord[]
  >([]);
  const [localStoreWarning, setLocalStoreWarning] = useState<string | null>(null);
  const [tab, setTab] = useNavigationState<WorkspaceTab>(navigationScope + ":tab", "dashboard", validWorkspaceTab);
  const dashboardToday = businessDateToday();
  const [dashboardPeriod, setDashboardPeriod] =
    useState<DashboardPeriod>("today");
  const [dashboardFrom, setDashboardFrom] = useState(dashboardToday);
  const [dashboardTo, setDashboardTo] = useState(dashboardToday);
  const [dailyMode, setDailyMode] = useState<DailyMode>("SELLER");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{scope: string; code: string; diagnostic?: WorkspaceDiagnostic} | null>(null);
  const workspaceFailure = loadError?.scope === navigationScope ? loadError : null;
  const workspaceError = workspaceFailure?.code;
  const refreshRequestRef = useRef(0);
  useEffect(() => () => { refreshRequestRef.current += 1; }, []);
  const dailySellerFlushRef = useRef<SellerFlush | null>(null);
  const sellerWorkspaceStaleRef = useRef(false);
  const sellerPersistenceTailRef = useRef<Promise<void>>(Promise.resolve());
  const [ledgerLaunch, setLedgerLaunch] = useState<LedgerLaunch | null>(null);
  const [stockistEditRequest,setStockistEditRequest]=useState<{partyId:string;occurredAt:string;token:number}|null>(null);
  const [sellerEditRequest, setSellerEditRequest] = useState<{
    partyId: string;
    occurredAt: string;
    token: number;
    saleId?: string;
  } | null>(null);

  useEffect(() => {
    if (!navigationRequest) return;
    setTab(navigationRequest.tab);
  }, [navigationRequest]);

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const next = await api.listOrganizations();
      setOrganizations(next);
      setOrganizationId((current) =>
        next.some((item) => item.id === current) ? current : next[0]?.id || "",
      );
    } catch (cause) {
      setListError(workspaceReadCode(cause));
    } finally {
      setLoading(false);
    }
  }, [api, setOrganizationId]);

  const refreshWorkspace = useCallback(
    async (nextId = organizationId) => {
      const requestScope = navigationKey("accounting", localScope.ownerKind, localScope.ownerId, nextId);
      if (nextId && recoveryScopeRef.current !== requestScope) return false;
      const requestId = ++refreshRequestRef.current;
      const currentRequest = () => requestId === refreshRequestRef.current && recoveryScopeRef.current === requestScope;
      if (!nextId) {
        setWorkspace(null);
        setSellerWorkingRecords([]);
        setLocalStoreWarning(null);
        setRefreshing(false);
        return true;
      }
      setRefreshing(true);
      const scope: AccountingLocalScope = {
        ...localScope,
        organizationId: nextId,
      };
      try {
        const [nextWorkspace, localRows] = await Promise.all([
          api.loadWorkspace(nextId),
          loadSellerWorkingRows(localStore, scope),
        ]);
        if (currentRequest()) {
          if (nextWorkspace.organization.id !== nextId) throw new Error("LOTTERY_WORKSPACE_SCOPE_MISMATCH");
          const devicePrimary =
            nextWorkspace.organization.userLedgerStorage === "DEVICE";
          const activeLocalRows = localRows.records.filter((record) => !sellerWorkingRecordVoided(nextWorkspace, record));
          const acknowledged = new Set<string>();
          if (allowDeviceFinalize && usesPhoneSellerRecovery() && localStore) {
            for (const record of activeLocalRows) {
              try {
                if (await acknowledgeExactNativeLegacySeller({scope, store:localStore, active:currentRequest,
                  read:()=>readSellerRecoveryWorkspace(scope.ownerId,{organizationId:nextId,partyId:record.partyId,
                    occurredAt:record.occurredAt,...(record.row.saleId?{saleId:record.row.saleId}:{})})},
                  record,nextWorkspace)) {
                  acknowledged.add(record.key);
                  const fallback=sellerRecoveryFallbackToken(nextId,record.partyId,record.occurredAt);
                  if(fallback===JSON.stringify(record.row))resolveSellerRecoveryFallback(nextId,record.partyId,record.occurredAt,fallback);
                }
              } catch { /* Unconfirmed or changed copies remain available for review. */ }
            }
          }
          if (!currentRequest()) return false;
          const remainingLocalRows=activeLocalRows.filter(record=>!acknowledged.has(record.key));
          const retainedRecords = devicePrimary
            ? remainingLocalRows.filter(record => !sellerWorkingRecordMatchesPosted(nextWorkspace, record))
            : remainingLocalRows.filter(
                (record) =>
                  !sellerWorkingRecordConfirmed(nextWorkspace, record),
              );
          setWorkspace(nextWorkspace);
          setLoadError(null);
          setSellerWorkingRecords(retainedRecords);
          setLocalStoreWarning(
            localRows.failed
              ? "Device accounting storage could not be read. Cloud data remains available."
              : null,
          );
          {
            clearConfirmedSellerWorkingRows(
              localStore,
              scope,
              nextWorkspace,
              localRows.records,
              () => {
                if (currentRequest()) {
                  setLocalStoreWarning(
                    "A synced local recovery record could not be cleared yet.",
                  );
                }
              },
              !devicePrimary,
            );
          }
        }
        return currentRequest();
      } catch (cause) {
        if (currentRequest()) setLoadError({scope: requestScope, code: workspaceReadCode(cause), diagnostic: workspaceDiagnosticFrom(cause)});
        return false;
      } finally {
        if (requestId === refreshRequestRef.current) setRefreshing(false);
      }
    },
    [
      api,
      allowDeviceFinalize,
      localScope.ownerId,
      localScope.ownerKind,
      localStore,
      organizationId,
    ],
  );

  const trackSellerPersistence = useCallback<SellerPersistenceTracker>(
    (action) => {
      const result = action().then((value) => {
        sellerWorkspaceStaleRef.current = true;
        return value;
      });
      const settled = result.then(
        () => undefined,
        () => undefined,
      );
      sellerPersistenceTailRef.current = Promise.all([
        sellerPersistenceTailRef.current,
        settled,
      ]).then(() => undefined);
      return result;
    },
    [],
  );

  const registerDailySellerFlush = useCallback((flush: SellerFlush | null) => {
    dailySellerFlushRef.current = flush;
  }, []);

  const reconcileSellerPersistence = useCallback(async () => {
    await sellerPersistenceTailRef.current;
    const flushed = dailySellerFlushRef.current
      ? await dailySellerFlushRef.current()
      : true;
    await sellerPersistenceTailRef.current;
    if (!flushed || !sellerWorkspaceStaleRef.current) return;
    const refreshed = await refreshWorkspace();
    if (refreshed) sellerWorkspaceStaleRef.current = false;
  }, [refreshWorkspace]);

  const selectWorkspaceTab = useCallback(
    (nextTab: WorkspaceTab) => {
      if (nextTab === tab) return;
      const leavingDaily = tab === "daily" && nextTab !== "daily";
      setTab(nextTab);
      if (leavingDaily) void reconcileSellerPersistence();
    },
    [reconcileSellerPersistence, tab],
  );

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    // Resolve the restored organization against the current owner's list first.
    // Otherwise loading completion starts a second, competing workspace request.
    if (loading) return;
    if (organizationId) void refreshWorkspace(organizationId);
    else setTab("masters");
  }, [organizationId, loading, refreshWorkspace]);

  useEffect(() => {
    const pullCompleted = () => { void loadOrganizations(); void refreshWorkspace(); };
    window.addEventListener("khata-lottery-synced", pullCompleted);
    return () => window.removeEventListener("khata-lottery-synced", pullCompleted);
  }, [loadOrganizations, refreshWorkspace]);

  const run: AccountingRun = async (
    key,
    action,
    success,
    options = {},
  ) => {
    setWorking(key);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      if (options.refresh === "background") {
        void refreshWorkspace();
      } else if (options.refresh !== "none") {
        await refreshWorkspace();
      }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Accounting update failed.");
      return false;
    } finally {
      setWorking(null);
    }
  };

  const applyRecordedPayment = useCallback(
    (payment: LotteryRecordedPayment) => {
      setWorkspace((current) => {
        if (!current || current.organization.id !== organizationId) return current;
        const partyName =
          current.parties.find((party) => party.id === payment.partyId)?.name ||
          "Unknown party";
        const periodLabel = payment.periodId
          ? current.periods.find((period) => period.id === payment.periodId)?.label ||
            null
          : null;
        const enriched: LotteryPayment = {
          ...payment,
          partyName,
          periodLabel,
          settledPaise: "0",
          availablePaise: payment.totalAmountPaise,
        };
        return {
          ...current,
          payments: [
            enriched,
            ...current.payments.filter((item) => item.id !== enriched.id),
          ].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)),
        };
      });
    },
    [organizationId],
  );

  const updateSellerWorkingRecord = useCallback<SellerLocalStateChange>(
    (occurredAt, row, syncState) => {
      if (!organizationId) return;
      const scope: AccountingLocalScope = { ...localScope, organizationId };
      const key = accountingSellerWorkingKey(scope, row.partyId, occurredAt);
      const nextRecord: AccountingSellerWorkingRecord = {
        key,
        partitionKey: accountingLocalPartitionKey(scope),
        entityType: "SELLER_DAILY",
        partyId: row.partyId,
        occurredAt,
        row: { ...row },
        syncState,
        updatedAt: Date.now(),
      };
      setSellerWorkingRecords((current) => [
        ...current.filter((record) => record.key !== key),
        nextRecord,
      ]);
    },
    [localScope.ownerId, localScope.ownerKind, organizationId],
  );

  const removeSellerWorkingRecord = useCallback(
    (partyId: string, occurredAt: string) => {
      if (!organizationId) return;
      const scope: AccountingLocalScope = { ...localScope, organizationId };
      const key = accountingSellerWorkingKey(scope, partyId, occurredAt);
      setSellerWorkingRecords((current) =>
        current.filter((record) => record.key !== key),
      );
    },
    [localScope.ownerId, localScope.ownerKind, organizationId],
  );

  const localSyncLabel = useMemo(() => {
    if (localStoreWarning) return "Storage warning";
    const devicePrimary =
      workspace?.organization.userLedgerStorage === "DEVICE";
    if (sellerWorkingRecords.some((record) => record.syncState === "ERROR")) {
      return devicePrimary ? "Device storage error" : "Sync error";
    }
    if (devicePrimary) {
      return sellerWorkingRecords.length ? "Saved on device" : "Device storage";
    }
    if (sellerWorkingRecords.some((record) => record.syncState === "SYNCING")) {
      return "Syncing";
    }
    const pendingCount = sellerWorkingRecords.filter(
      (record) => record.syncState === "PENDING",
    ).length;
    if (pendingCount) return `Pending sync (${pendingCount})`;
    return "Synced";
  }, [localStoreWarning, sellerWorkingRecords, workspace]);

  const createOrganization = async (name: string) => {
    setWorking("organization");
    try {
      const created = await api.createOrganization({ name });
      const next = await api.listOrganizations();
      setOrganizations(next);
      setOrganizationId(created.id);
      setNotice("Accounting workspace created.");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Workspace could not be created.");
      return false;
    } finally {
      setWorking(null);
    }
  };

  if (loading || (organizationId && !loadedWorkspace && !workspaceError && !listError)) {
    return (
      <SectionCard title="Lottery Accounting">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading accounting…
        </p>
      </SectionCard>
    );
  }

  return (
    <section className="space-y-3" aria-label="Lottery Accounting data workspace">
      <header className="lottery-company-bar rounded-[24px] border border-emerald-100 bg-linear-to-br from-emerald-50 via-white to-orange-50 p-4 shadow-[0_12px_34px_rgba(20,85,61,.07)]">
        <div className="flex gap-2">
          <select
            aria-label="Accounting organization"
            value={organizationId}
            onChange={(event) => {
              const nextOrganizationId = event.target.value;
              setOrganizationId(nextOrganizationId);
              if (!nextOrganizationId) void refreshWorkspace("");
            }}
            className={`${CONTROL} flex-1`}
          >
            <option value="" disabled={Boolean(listError || workspaceError)}>Create organization</option>
            {organizations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          {workspace && !workspaceError && !listError && <LotterySyncDetails key={navigationScope} label={localSyncLabel} records={sellerWorkingRecords} workspace={workspace} warning={localStoreWarning}
            deviceLocal={Boolean(allowDeviceFinalize && workspace.organization.userLedgerStorage === "DEVICE")}
            onRecover={localScope.ownerKind === "PUBLIC_USER" && workspace?.organization.userLedgerStorage === "CLOUD" && localStore?.resolveSellerRecovery ? async (record, mode, reviewed) => {
              if (recoveringRef.current) throw new Error("RECOVERY_BUSY");
              recoveringRef.current = true;
              try {
              const expectedScope = navigationScope;
              const store = localStore;
              if (!store) throw new Error("RECOVERY_UNAVAILABLE");
              await sellerPersistenceTailRef.current;
              if (dailySellerFlushRef.current && !await dailySellerFlushRef.current()) throw new Error("RECOVERY_BUSY");
              const fallback = sellerRecoveryFallbackToken(organizationId, record.partyId, record.occurredAt);
              const result = await trackSellerPersistence(() => recoverSellerEntry({
                scope: { ...localScope, organizationId }, store, api,
                read: () => readSellerRecoveryWorkspace(localScope.ownerId, {organizationId, partyId: record.partyId, occurredAt: record.occurredAt, ...(record.row.saleId ? {saleId: record.row.saleId} : {})}),
                active: () => recoveryScopeRef.current === expectedScope,
                beforeResolve: () => resolveSellerRecoveryFallback(organizationId, record.partyId, record.occurredAt, fallback),
              }, record, mode, reviewed));
              if (recoveryScopeRef.current !== expectedScope) throw new Error("RECOVERY_SCOPE_INVALID");
              removeSellerWorkingRecord(record.partyId, record.occurredAt);
              if (await refreshWorkspace()) setRecoveryEpoch(value => value + 1);
              return result;
              } finally { recoveringRef.current = false; }
            } : undefined}
            onInspect={record => readSellerRecoveryWorkspace(localScope.ownerId, {organizationId, partyId: record.partyId, occurredAt: record.occurredAt, ...(record.row.saleId ? {saleId: record.row.saleId} : {})})}
            readFailure={async record => {
              const scope = { ...localScope, organizationId };
              if (allowDeviceFinalize && workspace.organization.userLedgerStorage === "DEVICE") {
                const working = (await localStore?.loadSellerRows(scope, record.occurredAt))?.find(row => row.key === record.key);
                return working?.syncState === "ERROR" ? working.failureCode : undefined;
              }
              return (await localStore?.getSellerSyncOperation?.(scope, record.occurredAt, record.partyId))?.lastError;
            }}
            onReview={async record => {
              if (recoveringRef.current) return false;
              if (dailySellerFlushRef.current && !await dailySellerFlushRef.current()) return false;
              setSellerEditRequest({ partyId: record.partyId, occurredAt: record.occurredAt, token: Date.now() });
              setDailyMode("SELLER");
              selectWorkspaceTab("daily");
              return true;
            }}/>}
          <button
            type="button"
            aria-label="Refresh accounting workspace"
            disabled={!organizationId || refreshing}
            onClick={() => void refreshWorkspace()}
            className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-100 bg-white text-emerald-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {notice && <InlineNotice>{notice}</InlineNotice>}
      {error && <InlineNotice tone="orange">{error}</InlineNotice>}

      <WorkspaceSectionTabs
        ariaLabel="Accounting workspace sections"
        tabs={WORKSPACE_TABS}
        activeTab={tab}
        onSelect={(nextTab) => void selectWorkspaceTab(nextTab)}
      />

      {listError || workspaceError ? (
        <SectionCard title={inLanguage(language, "লটারির হিসাব খোলা যায়নি", "लॉटरी का हिसाब नहीं खुल सका", "Could not load Lottery Accounting")}>
          <p role="alert" className="text-sm text-slate-700">
            {inLanguage(language, "আবার চেষ্টা করুন।", "फिर से कोशिश करें।", "Please try again.")}
            {" "}<code>{listError ?? workspaceError}</code>
          </p>
          {!listError && workspaceFailure?.diagnostic && (
            <details>
              <summary>{inLanguage(language, "সমস্যার তথ্য", "समस्या की जानकारी", "Diagnostic details")}</summary>
              <pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(workspaceFailure.diagnostic, null, 2)}</pre>
            </details>
          )}
          <button type="button" className={CONTROL} disabled={refreshing}
            onClick={() => void (listError ? loadOrganizations() : refreshWorkspace())}>
            {inLanguage(language, "আবার চেষ্টা করুন", "फिर से कोशिश करें", "Retry")}
          </button>
        </SectionCard>
      ) : organizationId && !workspace ? (
        <p role="status">{inLanguage(language, "হিসাব লোড হচ্ছে…", "हिसाब लोड हो रहा है…", "Loading accounting…")}</p>
      ) : !workspace ? (
        <MastersPanel key={organizationId}
          workspace={null}
          organizationId=""
          api={api}
          working={working}
          createOrganization={createOrganization}
          run={run}
        />
      ) : (
        <>
          {preferences === "inactive-parties" && <InactiveLotteryParties key={navigationScope}
            workspace={workspace} api={api} run={run} busy={Boolean(working)} close={() => setPreferences(null)} />}
          {preferences && preferences !== "inactive-parties" && <LotteryPreferences key={organizationId+preferences} workspace={workspace} section={preferences} onSaved={refreshWorkspace} onClose={()=>setPreferences(null)}/>}
          <div hidden={Boolean(preferences)}>
          {tab === "dashboard" && (
            <>
              {dashboardGreeting}
              <DashboardPanel
                key={navigationScope}
                workspace={finalizesSeller ? workspace : projectSellerWorkingRecords(workspace, sellerWorkingRecords)}
                period={dashboardPeriod}
                setPeriod={setDashboardPeriod}
                from={dashboardFrom}
                setFrom={setDashboardFrom}
                to={dashboardTo}
                setTo={setDashboardTo}
                openCommissionEntry={(side,partyId,occurredAt)=>{
                  const request={partyId,occurredAt,token:Date.now()};
                  if(side==='seller')setSellerEditRequest(request);else setStockistEditRequest(request);
                  setDailyMode(side==='seller'?'SELLER':'STOCKIST');setTab('daily');
                }}
                openLedger={(launch) => {
                  setLedgerLaunch(launch || null);
                  setTab("ledger");
                }}
              />
            </>
          )}
          {tab === "daily" && (
            <DailyPanel recoveryEpoch={recoveryEpoch}
              finalizesSeller={finalizesSeller}
              allowDeviceFinalize={allowDeviceFinalize}
              workspace={workspace}
              organizationId={organizationId}
              api={api}
              mode={dailyMode}
              setMode={setDailyMode}
              run={run}
              refreshWorkspace={refreshWorkspace}
              trackSellerPersistence={trackSellerPersistence}
              registerSellerFlush={registerDailySellerFlush}
              sellerEditRequest={sellerEditRequest}
              stockistEditRequest={stockistEditRequest}
              localScope={localScope}
              localStore={localStore}
              onLocalRowStateChange={updateSellerWorkingRecord}
              onLocalRowRemoved={removeSellerWorkingRecord}
            />
          )}
          {tab === "payment" && (
            <PaymentPanel
              workspace={finalizesSeller ? workspace : projectSellerWorkingRecords(workspace, sellerWorkingRecords)}
              organizationId={organizationId}
              api={api}
              working={working}
              run={run}
              onPaymentRecorded={applyRecordedPayment}
            />
          )}
          {tab === "ledger" && (
            <LedgerPanel
              navigationScope={navigationScope}
              workspace={finalizesSeller ? workspace : projectSellerWorkingRecords(workspace, sellerWorkingRecords)}
              organizationId={organizationId}
              api={api}
              refreshWorkspace={refreshWorkspace}
              deleteLocalSeller={async (partyId, occurredAt) => {
                if (!localStore) throw new Error("Durable device storage is unavailable.");
                await localStore.removeSellerRow({ ...localScope, organizationId }, partyId, occurredAt);
                clearPendingRow(organizationId, partyId, occurredAt);
                setSellerWorkingRecords((records) => records.filter((record) => record.partyId !== partyId ||
                  accountingBusinessDate(record.occurredAt) !== accountingBusinessDate(occurredAt)));
              }}
              finalizesSeller={finalizesSeller}
              openSellerCorrection={(partyId, occurredAt, saleId) => {
                setSellerEditRequest({ partyId, occurredAt, saleId, token: Date.now() });
                setDailyMode("SELLER");
                setTab("daily");
              }}
              launch={ledgerLaunch}
              navigationRequest={
                navigationRequest?.tab === "ledger" ? navigationRequest : null
              }
              onLaunchApplied={() => setLedgerLaunch(null)}
              editParty={(party) => {
                setTab("masters");
                sessionStorage.setItem(EDIT_PARTY_STORAGE_KEY, party.id);
              }}
              editExpense={(profile) => {
                setTab("masters");
                sessionStorage.setItem(EDIT_EXPENSE_STORAGE_KEY, profile.id);
              }}
            />
          )}
          {tab === "ledger" && workspace.historyView === 'compact-v1' &&
            <LotteryWorkspaceHistory key={navigationScope} organizationId={organizationId} />}
          {tab === "ai" && <AiPanel workspace={workspace} />}
          {tab === "masters" && (
            <MastersPanel key={organizationId}
              workspace={workspace}
              organizationId={organizationId}
              api={api}
              working={working}
              actor={localScope.ownerKind === "PUBLIC_USER" ? localScope.ownerId : undefined}
              createOrganization={createOrganization}
              run={run}
            />
          )}
          </div>
        </>
      )}
    </section>
  );
}

function DashboardPanel({
  workspace,
  period,
  setPeriod,
  from,
  setFrom,
  to,
  setTo,
  openLedger,
  openCommissionEntry,
}: Readonly<{
  workspace: LotteryWorkspace;
  period: DashboardPeriod;
  setPeriod: (period: DashboardPeriod) => void;
  from: string;
  setFrom: (value: string) => void;
  to: string;
  setTo: (value: string) => void;
  openLedger: (launch?: LedgerLaunch) => void;
  openCommissionEntry:(side:CommissionSide,partyId:string,day:string)=>void;
}>) {
  const language=useLotteryLanguage();
  const tutorial=useTutorial();
  const today = businessDateToday();
  const [expanded, setExpanded] = useState<
    "profit" | "receivable" | "payable" | "commission" | "money" | null
  >(null);
  const [quantityDetail, setQuantityDetail] = useState<
    "dispatch" | "return" | null
  >(null);

  const bounds=useMemo(()=>lotteryDashboardBounds(period,today,from,to),[period,today,from,to]);

  const {
    sales,
    purchases,
    sellerGross,
    customerGross,
    stockistGross,
    sellerCommission,
    stockistCommission,
    commissionDifference,
    expenses,
    profit,
  } = periodBusinessMetrics(workspace, bounds.from, bounds.to);

  const [receivableParty, setReceivableParty] = useState<{
    party: LotteryParty; through: string; trigger: HTMLButtonElement;
  } | null>(null);
  const openReceivableParty = (row: PriorityRow, trigger: HTMLButtonElement) => {
    const party = workspace.parties.find((item) => item.id === row.id &&
      item.partyType === (row.type === "Seller" ? "SELLER" : "CUSTOMER"));
    if (party) setReceivableParty({ party, through: bounds.to, trigger });
  };

  const {receivables, payables} = lotteryPriorityBalances(workspace, bounds.to);
  const inactiveIds = new Set(workspace.archivedParties?.map(party => party.id));
  const activePriority = (rows: PriorityRow[]) => rows.filter(row => !inactiveIds.has(row.id));
  const receivable = receivables.reduce(
    (total, item) => total + item.amountPaise,
    0n,
  );
  const payable = payables.reduce(
    (total, item) => total + item.amountPaise,
    0n,
  );

  const balances = moneyMethodBalances(workspace, bounds.to);
  // Total usable balances include PWD; its separate ledger retains the token balance.
  const totalMoney = balances.cashPaise+balances.bankPaise+balances.upiPaise+balances.chequePaise+balances.pwtPaise;

  const purchased = purchases.reduce(
    (total, entry) => total + BigInt(entry.netPurchaseQuantity),
    0n,
  );
  const sellerSold = sales.reduce(
    (total, sale) => total + BigInt(sale.netTickets),
    0n,
  );
  const customerSold = workspace.customerBills
    .filter((bill) => inDateRange(bill.occurredAt, bounds.from, bounds.to))
    .reduce((total, bill) => total + BigInt(bill.quantity), 0n);
  const sellerDispatch = sales.reduce(
    (total, sale) => total + BigInt(sale.dispatchQuantity),
    0n,
  );
  const sellerReturn = sales.reduce(
    (total, sale) => total + BigInt(sale.returnQuantity),
    0n,
  );
  const totalDispatch = sellerDispatch + customerSold;
  const dispatchRows = [
    ...workspace.parties
      .filter((party) => party.partyType === "SELLER")
      .map((party) => ({
        id: `dispatch-seller-${party.id}`,
        name: party.name,
        type: "Seller" as const,
        quantity: sumPartySaleQuantity(
          sales,
          party.id,
          "dispatchQuantity",
        ),
      })),
    ...workspace.parties
      .filter((party) => party.partyType === "CUSTOMER")
      .map((party) => ({
        id: `dispatch-customer-${party.id}`,
        name: party.name,
        type: "Customer" as const,
        quantity: workspace.customerBills
          .filter(
            (bill) =>
              bill.partyId === party.id &&
              inDateRange(bill.occurredAt, bounds.from, bounds.to),
          )
          .reduce((total, bill) => total + BigInt(bill.quantity), 0n),
      })),
  ].filter((row) => row.quantity > 0n);
  const returnRows = workspace.parties
    .filter((party) => party.partyType === "SELLER")
    .map((party) => ({
      id: `return-seller-${party.id}`,
      name: party.name,
      type: "Seller" as const,
      quantity: sumPartySaleQuantity(
        sales,
        party.id,
        "returnQuantity",
      ),
    }))
    .filter((row) => row.quantity > 0n);
  const stockDifference = purchased - sellerSold - customerSold;

  if(expanded==='commission')return <CommissionStatement workspace={workspace} from={bounds.from} to={bounds.to} onClose={()=>setExpanded(null)} onOpen={openCommissionEntry}/>;
  if(expanded==='money')return <LotteryCashDetails workspace={workspace} from={bounds.from} to={bounds.to} onClose={()=>setExpanded(null)}/>;

  return (
    <div className="space-y-3">
      <section className="lottery-period-bar" aria-label="Dashboard period">
        <div className="lottery-dashboard-periods flex gap-2 overflow-x-auto pb-1">
          {DASHBOARD_PERIODS.map(([value, label]) => (
            <Button
              key={value}
              active={period === value}
              onClick={() => setPeriod(value)}
            >
              {lotteryLabel(language,label)}
            </Button>
          ))}
        </div>
        {period === "custom" && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label>
              <span className="text-[8px] font-bold text-slate-500">From</span>
              <input
                aria-label="Dashboard from date"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className={CONTROL}
              />
            </label>
            <label>
              <span className="text-[8px] font-bold text-slate-500">To</span>
              <input
                aria-label="Dashboard to date"
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className={CONTROL}
              />
            </label>
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Metric
          label="Net Profit"
          value={formatPaise(profit)}
          onClick={() =>
            setExpanded((current) => (current === "profit" ? null : "profit"))
          }
        />
        <Metric
          label="Receivable"
          selected={expanded === "receivable"}
          value={formatPaise(receivable)}
          tone="blue"
          onClick={() =>
            setExpanded((current) =>
              current === "receivable" ? null : "receivable",
            )
          }
        >
          <PriorityMini rows={activePriority(receivables)} />
        </Metric>
        <Metric
          label="Payable"
          selected={expanded === "payable"}
          value={formatPaise(payable)}
          tone="orange"
          onClick={() =>
            setExpanded((current) => (current === "payable" ? null : "payable"))
          }
        >
          <PriorityMini rows={activePriority(payables)} />
        </Metric>
        <Metric
          label="Commission"
          value={commissionDifference === 0n ? "CLEAR" : "MISMATCH"}
          tone="violet"
          onClick={() =>
            setExpanded((current) =>
              current === "commission" ? null : "commission",
            )
          }
        >
          <p className="mt-1 text-[7px] font-bold text-slate-500">
            {lotteryLabel(language,'Difference')} {formatPaise(commissionDifference < 0n ? -commissionDifference : commissionDifference)}
          </p>
        </Metric>
        <Metric
          label="Expenses"
          value={formatPaise(expenses)}
          tone="orange"
          onClick={() =>
            openLedger({
              bookType: "expense",
              subtype: workspace.expenseCategories[0]?.id || "",
              accountId: ALL_ACCOUNTS,
              from: bounds.from,
              to: bounds.to,
            })
          }
        />
        <Metric label={inLanguage(language,'ক্যাশ','रकम','Cash')} value={formatPaise(totalMoney)} onClick={()=>setExpanded('money')}/>
      </div>

      {expanded === "receivable" && (
        <SectionCard title={`${lotteryLabel(language,'Receivable')} · ${displayDate(bounds.to)}`} >
          <PriorityList rows={activePriority(receivables)} onSelect={openReceivableParty} />
          {receivableParty && (
            <ReceivablePartyPreview workspace={workspace} party={receivableParty.party}
              through={receivableParty.through}
              close={() => { setReceivableParty(null); receivableParty.trigger.focus(); }} />
          )}
        </SectionCard>
      )}
      {expanded === "payable" && (
        <SectionCard title={`${lotteryLabel(language,'Payable')} · ${displayDate(bounds.to)}`} >
          <PriorityList rows={activePriority(payables)} />
        </SectionCard>
      )}
      {expanded === "profit" && (
        <SectionCard title={lotteryLabel(language,'Profit & Loss quick details')}>
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Seller Gross" value={formatPaise(sellerGross)} />
            <Metric label="Customer Gross" value={formatPaise(customerGross)} />
            <Metric label="Stockist Gross" value={formatPaise(stockistGross)} tone="orange" />
            <Metric label="Expenses" value={formatPaise(expenses)} tone="violet" />
            <Metric label={lotteryLabel(language, "Stockist Commission")} value={formatPaise(stockistCommission)} />
            <Metric label={lotteryLabel(language, "Seller Commission")} value={formatPaise(sellerCommission)} />
            <Metric label="Net Profit" value={formatPaise(profit)} />
          </div>
        </SectionCard>
      )}


      {tutorial&&<SectionCard title={lotteryLabel(language,'Profit & Loss')}>
        <p className="text-[10px] leading-relaxed text-slate-600">
          <strong>{formatPaise(sellerGross)}</strong> seller gross +{" "}
          <strong>{formatPaise(customerGross)}</strong> customer gross −{" "}
          <strong>{formatPaise(stockistGross)}</strong> stockist gross +{" "}
          <strong>{formatPaise(stockistCommission)}</strong> stockist commission −{" "}
          <strong>{formatPaise(sellerCommission)}</strong> seller commission −{" "}
          <strong>{formatPaise(expenses)}</strong> expenses ={" "}
          <strong>{formatPaise(profit)}</strong>.
        </p>
        <p className="mt-2 text-[8px] text-slate-500">
          TDS stays separate from profit. Only actual expense payments reduce profit; scheduled dues remain in the account balance.
        </p>
      </SectionCard>}

      <SectionCard
        title={lotteryLabel(language,'Stock truth')}
        hint="Tap a card for this selected period."
      >
        <div className="grid grid-cols-2 gap-2">
          <Metric
            label="Net Purchase"
            value={purchased.toString()}
            onClick={() =>
              openLedger({
                bookType: "purchase",
                subtype: "stockist",
                accountId: ALL_ACCOUNTS,
                from: bounds.from,
                to: bounds.to,
              })
            }
          />
          <Metric
            label="Dispatch"
            value={totalDispatch.toString()}
            tone="blue"
            onClick={() =>
              setQuantityDetail((current) =>
                current === "dispatch" ? null : "dispatch",
              )
            }
          />
          <Metric
            label="Unsold / Return"
            value={sellerReturn.toString()}
            tone="orange"
            onClick={() =>
              setQuantityDetail((current) =>
                current === "return" ? null : "return",
              )
            }
          />
          <Metric
            label="Difference"
            value={stockDifference.toString()}
            tone={stockDifference === 0n ? "green" : "orange"}
            onClick={() =>
              openLedger({
                bookType: "stock",
                subtype: "stock",
                from: bounds.from,
                to: bounds.to,
              })
            }
          />
        </div>
      </SectionCard>

      {quantityDetail === "dispatch" && (
        <DashboardQuantityBreakdown
          title={`Dispatch details · ${displayDate(bounds.from)} → ${displayDate(bounds.to)}`}
          rows={dispatchRows}
          emptyText="No dispatch in this selected period."
        />
      )}
      {quantityDetail === "return" && (
        <DashboardQuantityBreakdown
          title={`Unsold / Return totals · ${displayDate(bounds.from)} → ${displayDate(bounds.to)}`}
          rows={returnRows}
          emptyText="No seller return in this selected period."
        />
      )}

      <SectionCard
        title={lotteryLabel(language,'ORBIS AI business check')}
        hint="Module-only accounting analysis. It uses these same numbers."
      >
        <div className="grid grid-cols-2 gap-2">
          <AiCard
            title="Profit"
            text={`${lotteryLabel(language,profit >= 0n ? "Profit" : "Loss")} ${formatPaise(
              profit >= 0n ? profit : -profit,
            )}`}
          />
          <AiCard
            title="Dues"
            text={`${formatPaise(receivable)} ${lotteryLabel(language,'Receivable')} · ${formatPaise(payable)} ${lotteryLabel(language,'Payable')}`}
          />
          <AiCard
            title="Commission"
            text={commissionDifference === 0n ? "Clear" : "Mismatch needs attention"}
          />
          <AiCard
            title="Stock"
            text={stockDifference === 0n ? "Selected period closes" : "Stock difference needs review"}
          />
        </div>
        <button
          type="button"
          onClick={() => openLedger()}
          className="mt-3 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-[10px] font-black text-emerald-800"
        >
          {lotteryLabel(language,'Open Ledger')}
        </button>
      </SectionCard>
    </div>
  );
}

function PriorityMini({ rows }: Readonly<{ rows: PriorityRow[] }>) {
  const language=useLotteryLanguage();
  if (!rows.length)
    return <p className="mt-2 text-[7px] font-bold text-emerald-700">{lotteryLabel(language,'No pending account')}</p>;
  return (
    <div className="mt-2 space-y-1">
      {rows.slice(0, 2).map((row) => (
        <div
          key={`${row.type}-${row.id}`}
          className="flex items-center justify-between gap-2 rounded-lg border border-white bg-white/75 px-2 py-1"
        >
          <span className="truncate text-[7px] text-slate-600">
            {lotteryLabel(language,row.type)} · {row.name}
          </span>
          <strong className="shrink-0 text-[8px]">{formatPaise(row.amountPaise)}</strong>
        </div>
      ))}
    </div>
  );
}

type DashboardQuantityRow = {
  id: string;
  name: string;
  type: "Seller" | "Customer";
  quantity: bigint;
};

function DashboardQuantityBreakdown({
  title,
  rows,
  emptyText,
}: Readonly<{
  title: string;
  rows: DashboardQuantityRow[];
  emptyText: string;
}>) {
  return (
    <SectionCard title={title}>
      {rows.length ? (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-emerald-100 bg-white">
          {rows.map((row) => (
            <div
              key={row.id}
              className="flex min-h-[54px] items-center justify-between gap-3 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-[10px] font-black text-slate-900">
                  {row.name}
                </p>
                <p className="text-[7px] font-bold uppercase text-slate-400">
                  {row.type}
                </p>
              </div>
              <p className="shrink-0 text-sm font-black text-emerald-800">
                {row.quantity.toString()}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <InlineNotice>{emptyText}</InlineNotice>
      )}
    </SectionCard>
  );
}

function PriorityList({ rows, onSelect }: Readonly<{
  rows: PriorityRow[];
  onSelect?: (row: PriorityRow, trigger: HTMLButtonElement) => void;
}>) {
  if (!rows.length) return <InlineNotice>No pending account.</InlineNotice>;
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-white">
      {rows.map((row) => (
        <PriorityListRow key={`${row.type}-${row.id}`} row={row} onSelect={onSelect} />
      ))}
    </div>
  );
}

function PriorityListRow({ row, onSelect }: Readonly<{
  row: PriorityRow;
  onSelect?: (row: PriorityRow, trigger: HTMLButtonElement) => void;
}>) {
  const classes = "flex items-center justify-between gap-3 px-3 py-2.5";
  const selectable = onSelect !== undefined && (row.type === "Seller" || row.type === "Customer");
  const body = <>
    <div className="min-w-0">
      <p className="truncate text-[10px] font-black text-slate-900">{row.name}</p>
      <p className="text-[7px] uppercase text-slate-500">{row.type}</p>
    </div>
    <strong className="shrink-0 text-[10px]">{formatPaise(row.amountPaise)}</strong>
  </>;
  if (!selectable) return <div className={classes}>{body}</div>;
  return <button type="button" aria-haspopup="dialog" className={`${classes} lottery-receivable-row`}
    onClick={(event) => onSelect(row, event.currentTarget)}>{body}<ChevronRight size={16} aria-hidden="true" /></button>;
}

function partyStatusText(language: ReturnType<typeof useLotteryLanguage>, active: boolean) {
  return active
    ? inLanguage(language, "আবার সক্রিয় করুন", "फिर सक्रिय करें", "Reactivate")
    : inLanguage(language, "নিষ্ক্রিয় করুন", "निष्क्रिय करें", "Deactivate");
}

async function changePartyStatus(
  api: LotteryAccountingClient, run: AccountingRun, party: LotteryParty,
  active: boolean, language: ReturnType<typeof useLotteryLanguage>,
) {
  const setActive = api.setPartyActive;
  if (!setActive) return false;
  const label = partyStatusText(language, active);
  const retained = inLanguage(language, "পুরোনো হিসাব থাকবে।", "पुराना हिसाब सुरक्षित रहेगा।", "Past statements will be retained.");
  if (!window.confirm(`${party.name}: ${label}? ${retained}`)) return false;
  const saved = active
    ? inLanguage(language, "পার্টি আবার সক্রিয় হয়েছে।", "पार्टी फिर सक्रिय है।", "Party reactivated.")
    : inLanguage(language, "পার্টি নিষ্ক্রিয় হয়েছে।", "पार्टी निष्क्रिय है।", "Party deactivated.");
  return run("party-status", () => setActive({ organizationId:party.organizationId, partyId:party.id, active }), saved);
}

function InactiveLotteryParties({ workspace, api, run, busy, close }: Readonly<{
  workspace: LotteryWorkspace; api: LotteryAccountingClient; run: AccountingRun; busy: boolean; close: () => void;
}>) {
  const language = useLotteryLanguage();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const archived = workspace.archivedParties;
  const title = inLanguage(language, "নিষ্ক্রিয় পার্টি", "निष्क्रिय पार्टियाँ", "Inactive parties");
  const search = inLanguage(language, "নাম দিয়ে খুঁজুন", "नाम से खोजें", "Search by name");
  const visible = archived?.filter(item => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) ?? [];
  const current = visible.find(item => item.id === selected) ?? (visible.length === 1 ? visible[0] : undefined);
  const statementParty = archived?.find(item => item.id === opened);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="lottery-party-preview lottery-inactive-dialog" aria-labelledby={titleId}
    onClose={event => { if (event.currentTarget === event.target) close(); }}>
    <h2 id={titleId}>{title}</h2>
    <div className="lottery-inactive-actions">
      <Button onClick={() => dialog.current?.close()}>{inLanguage(language, "ফিরুন", "वापस जाएँ", "Back")}</Button>
      <Button disabled={!current || busy || !api.setPartyActive} onClick={() => {
        if (current) void changePartyStatus(api, run, current, true, language);
      }}>{partyStatusText(language, true)}</Button>
      <Button disabled={!current || busy} onClick={() => setOpened(current?.id ?? null)}>
        {inLanguage(language, "স্টেটমেন্ট দেখুন", "स्टेटमेंट देखें", "View statement")}
      </Button>
    </div>
    {archived === undefined ? <p>{inLanguage(language, "এই সংস্করণে নিষ্ক্রিয় পার্টির তালিকা পাওয়া যাচ্ছে না।",
      "इस संस्करण में निष्क्रिय पार्टियों की सूची उपलब्ध नहीं है।", "Inactive parties are unavailable on this version.")}</p> : <>
      <label className="lottery-inactive-search">{search}<input type="search" className={CONTROL}
        value={query} onChange={event => { setQuery(event.target.value); setSelected(null); }} /></label>
      {!visible.length && <p>{inLanguage(language, "কোনো পার্টি পাওয়া যায়নি।", "कोई पार्टी नहीं मिली।", "No parties found.")}</p>}
      <ul className="lottery-inactive-list">
        {visible.map(item => <li key={item.id}>
          <Button active={current?.id === item.id} aria-pressed={current?.id === item.id} onClick={() => setSelected(item.id)}>{item.name}</Button>
        </li>)}
      </ul>
      <p>{title}: {new Intl.NumberFormat({ bn:"bn-IN", hi:"hi-IN", en:"en-IN" }[language]).format(archived.length)}</p>
    </>}
    {statementParty && <ReceivablePartyPreview workspace={workspace} party={statementParty}
      through={businessDateToday()} close={() => setOpened(null)} archived />}
  </dialog>;
}

function archivedPeriodLabel(from: string, to: string, language: ReturnType<typeof useLotteryLanguage>) {
  const format = new Intl.DateTimeFormat({bn:"bn-IN",hi:"hi-IN",en:"en-GB"}[language], {
    year:"numeric",month:"short",day:"numeric",timeZone:"UTC",
  });
  const date = (key:string) => format.format(new Date(key + "T00:00:00Z"));
  const range = from === to ? date(from) : `${date(from)} – ${date(to)}`;
  return `${inLanguage(language, "হিসাব আছে", "अभिलेख उपलब्ध", "Records available")}: ${range}`;
}

function ReceivablePartyPreview({ workspace, party, through, close, archived = false }: Readonly<{
  workspace: LotteryWorkspace;
  party: LotteryParty;
  through: string;
  close: () => void;
  archived?: boolean;
}>) {
  const language = useLotteryLanguage();
  const [days, setDays] = useState<7 | 15 | "all">(archived ? "all" : 7);
  const [day, setDay] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const source = useRef<HTMLButtonElement | null>(null);
  const titleId = React.useId();
  const timeline = useMemo(() => archived
    ? partyLedgerTimeline({ ...workspace, draftSales: [] }, party, "9999-12-31")
    : partyLedgerTimeline(workspace, party, through), [workspace, party, through, archived]);
  const first = timeline[0]?.date;
  const last = timeline.at(-1)?.date;
  const end = archived && last ? dateKey(last) : through;
  const from = days === "all" ? (first ? dateKey(first) : end) : addDays(end, 1 - days);
  const statement = useMemo(() => partyStatementDays(timeline, from, end), [timeline, from, end]);
  const dateLabel = archived
    ? first ? archivedPeriodLabel(from, end, language) : inLanguage(language, "কোনো পুরোনো হিসাব নেই।", "कोई पुराना हिसाब नहीं है।", "No saved history.")
    : `${displayDate(from)} – ${displayDate(end)}`;
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (day) back.current?.focus();
    else source.current?.focus();
  }, [day]);
  return (
    <dialog ref={dialog} className="lottery-party-preview" aria-labelledby={titleId} onClose={close}>
      <header>
        <div><h2 id={titleId}>{party.name}</h2><p>{day ? displayDate(day) : dateLabel}</p></div>
        <button type="button" aria-label={inLanguage(language, "বন্ধ করুন", "बंद करें", "Close")} onClick={() => dialog.current?.close()}>×</button>
      </header>
      <section hidden={Boolean(day)}>
        {!archived && <div className="lottery-party-preview-controls">
          <Button active={days === 7} aria-pressed={days === 7} onClick={() => setDays(7)}>{inLanguage(language, "৭ দিন", "७ दिन", "7 days")}</Button>
          <Button active={days === 15} aria-pressed={days === 15} onClick={() => setDays(15)}>{inLanguage(language, "১৫ দিন", "१५ दिन", "15 days")}</Button>
          <Button active={days === "all"} aria-pressed={days === "all"} onClick={() => setDays("all")}>{inLanguage(language, "পুরো লেজার", "पूरा लेजर", "Full ledger")}</Button>
        </div>}
        <ReceivableStatementTable key={days} statement={statement} visibleRows={days === 7 ? 7 : 10} openDay={archived ? undefined : (date, button) => { source.current = button; setDay(date); }} />
      </section>
      {day && (
        <section className="lottery-party-preview-rows" aria-label={inLanguage(language, "দিনের বিবরণ", "दिन का विवरण", "Day details")}>
          <button type="button" ref={back} className={SOFT_BUTTON} onClick={() => setDay(null)}>
            {inLanguage(language, "স্টেটমেন্টে ফিরুন", "स्टेटमेंट पर लौटें", "Back to statement")}
          </button>
          <ReceivableDayDetails workspace={workspace} partyId={party.id} day={day} summary={statement.days.find((row) => row.date === day)} />
        </section>
      )}
    </dialog>
  );
}

type StatementDay = { date: string; billed: bigint; paid: bigint; balance: bigint };

function partyStatementDays(events: readonly PartyLedgerEvent[], from: string, to: string) {
  const days = new Map<string, StatementDay>();
  let balance = 0n;
  let billed = 0n;
  let paid = 0n;
  for (const event of events) {
    const date = dateKey(event.date);
    if (!date || date > to) continue;
    balance += event.business - event.money;
    if (date < from) continue;
    const charged = event.id.startsWith("opening-") ? 0n : event.business;
    const row = days.get(date) ?? { date, billed: 0n, paid: 0n, balance };
    row.billed += charged;
    row.paid += event.money;
    row.balance = balance;
    days.set(date, row);
    billed += charged;
    paid += event.money;
  }
  return { days: [...days.values()], billed, paid, balance };
}

function ReceivableStatementTable({ statement, visibleRows, openDay }: Readonly<{
  statement: ReturnType<typeof partyStatementDays>;
  visibleRows: 7 | 10;
  openDay?: (day: string, button: HTMLButtonElement) => void;
}>) {
  const language = useLotteryLanguage();
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = scroll.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, []);
  return <div className="lottery-party-table" data-visible-rows={visibleRows} ref={scroll}>
    <table>
      <thead><tr>{[lotteryLabel(language, "Date"), inLanguage(language, "বিল", "बिल", "Bill"), lotteryLabel(language, "Payment"), inLanguage(language, "ব্যালেন্স", "बकाया", "Balance")].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>
        {statement.days.map((row) => <tr key={row.date}>
          <th scope="row">{openDay ? <button type="button" onClick={(event) => openDay(row.date, event.currentTarget)}>{displayDate(row.date)}</button> : displayDate(row.date)}</th>
          <td>{formatPaise(row.billed)}</td><td>{formatPaise(row.paid)}</td><td>{formatPaise(row.balance)}</td>
        </tr>)}
        {statement.days.length === 0 && <tr><td colSpan={4}>{inLanguage(language, "এই সময়ে কোনো লেনদেন নেই।", "इस अवधि में कोई लेन-देन नहीं।", "No transactions in this period.")}</td></tr>}
      </tbody>
      <tfoot><tr><th scope="row">{lotteryLabel(language, "Total")}</th>
        <td>{formatPaise(statement.billed)}</td><td>{formatPaise(statement.paid)}</td><td>{formatPaise(statement.balance)}</td>
      </tr></tfoot>
    </table>
  </div>;
}

function ReceivableDayDetails({ workspace, partyId, day, summary }: Readonly<{
  workspace: LotteryWorkspace; partyId: string; day: string; summary?: StatementDay;
}>) {
  const language = useLotteryLanguage();
  const selected = (row: { partyId: string; occurredAt: string }) =>
    row.partyId === partyId && dateKey(row.occurredAt) === day;
  const sales = [...workspace.sales, ...workspace.draftSales].filter(selected);
  const bills = workspace.customerBills.filter(selected);
  const payments = workspace.payments.filter((payment) => payment.direction === "RECEIPT" && selected(payment))
    .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
  const difference = (summary?.billed ?? 0n) - (summary?.paid ?? 0n);
  const status = difference > 0n ? inLanguage(language, "আজ কম পেয়েছি", "आज कम मिला", "Underpaid that day")
    : difference < 0n ? inLanguage(language, "আজ বেশি পেয়েছি", "आज ज़्यादा मिला", "Overpaid that day")
    : inLanguage(language, "আজকের পার্থক্য", "आज का अंतर", "Day difference");
  const todayBill = inLanguage(language, "আজকের বিল", "आज का बिल", "Today’s bill");

  return <div className="seller-receipt lottery-day-receipt">
    {sales.map((sale, index) => <ReceivableDetailCard key={sale.id}
      title={sales.length > 1 ? `${inLanguage(language, "বিল", "बिल", "Bill")} ${index + 1} · ${formatPaise(sale.netPayablePaise)}` : undefined}
      rows={[
        [inLanguage(language, "দেওয়া টিকিট", "भेजे गए टिकट", "Dispatched tickets"), String(sale.dispatchQuantity)],
        [inLanguage(language, "ফেরত টিকিট", "वापस टिकट", "Returned tickets"), String(sale.returnQuantity)],
        [inLanguage(language, "নেট টিকিট", "नेट टिकट", "Net tickets"), String(sale.netTickets)],
        [inLanguage(language, "টিকিটের মোট মূল্য", "टिकट का कुल मूल्य", "Gross amount"), formatPaise(sale.grossSalesPaise)],
        [lotteryLabel(language, "Commission"), formatPaise(sale.commissionPaise)],
        ["TDS", formatPaise(sale.tdsPaise)],
        [inLanguage(language, "নেট কমিশন", "नेट कमीशन", "Net commission"), formatPaise(BigInt(sale.commissionPaise) - BigInt(sale.tdsPaise))],
      ]} />)}
    {bills.map((bill, index) => <ReceivableDetailCard key={bill.id}
      title={bills.length > 1 ? `${inLanguage(language, "বিল", "बिल", "Bill")} ${index + 1} · ${formatPaise(bill.amountPaise)}` : undefined}
      rows={[[inLanguage(language, "টিকিট", "टिकट", "Tickets"), bill.quantity], [inLanguage(language, "দর", "दर", "Rate"), formatPaise(bill.unitRatePaise)]]} />)}
    <dl className="lottery-day-bill-total"><div><dt>{todayBill}</dt><dd>{formatPaise(summary?.billed ?? 0n)}</dd></div></dl>
    {payments.length > 1 && <div className="lottery-day-payment-heading">{inLanguage(language, "পেমেন্ট", "भुगतान", "Payments")} ({payments.length})</div>}
    {payments.map((payment, index) => <ReceivableDetailCard key={payment.id}
      title={payments.length > 1
        ? `${inLanguage(language, "পেমেন্ট", "भुगतान", "Payment")} ${index + 1}`
        : inLanguage(language, "পেমেন্ট", "भुगतान", "Payment")} total={formatPaise(payment.totalAmountPaise)}
      rows={receiptMethodsForDay(payment.methodSplit, language)} />)}
    <div className="receipt-balance"><span>{inLanguage(language, "আজ মোট পেয়েছি", "आज कुल मिला", "Total received that day")}</span>
      <strong>{formatPaise(summary?.paid ?? 0n)}</strong></div>
    <div className="receipt-balance"><span>{status}</span><strong>{formatPaise(difference < 0n ? -difference : difference)}</strong></div>
  </div>;
}

function receiptMethodsForDay(split: Readonly<Record<string, string>>, language: ReturnType<typeof useLotteryLanguage>) {
  const methods: ReadonlyArray<readonly [MoneyMethod, string]> = [
    ["cashPaise", inLanguage(language, "ক্যাশ", "नकद", "Cash")],
    ["bankPaise", inLanguage(language, "ব্যাংক", "बैंक", "Bank")],
    ["pwtPaise", "PWD"], ["upiPaise", "UPI"], ["chequePaise", inLanguage(language, "চেক", "चेक", "Cheque")],
  ];
  return methods.filter(([field]) => BigInt(split[field] || "0") > 0n)
    .map(([field, label]): [string, string] => [label, formatPaise(split[field])]);
}

function ReceivableDetailCard({ title, total, rows }: Readonly<{
  title?: string; total?: string; rows: ReadonlyArray<readonly [string, string]>;
}>) {
  return <article className="lottery-day-receipt-group">
    {title && <div className="lottery-day-receipt-title"><b>{title}</b>{total && <strong>{total}</strong>}</div>}
    <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </article>;
}

function AiCard({ title, text }: Readonly<{ title: string; text: string }>) {
  const language=useLotteryLanguage();
  return (
    <div className="rounded-xl border border-violet-100 bg-linear-to-br from-violet-50 to-white p-3">
      <p className="text-[8px] font-black uppercase text-violet-700">{lotteryLabel(language,title)}</p>
      <p className="mt-1 text-[9px] font-bold text-slate-700">{lotteryLabel(language,text)}</p>
    </div>
  );
}

function DailyPanel({
  recoveryEpoch,
  workspace,
  organizationId,
  api,
  mode,
  setMode,
  run,
  refreshWorkspace,
  trackSellerPersistence,
  finalizesSeller,
  allowDeviceFinalize,
  registerSellerFlush,
  sellerEditRequest,
  stockistEditRequest,
  localScope,
  localStore,
  onLocalRowStateChange,
  onLocalRowRemoved,
}: Readonly<{
  recoveryEpoch: number;
  workspace: LotteryWorkspace;
  organizationId: string;
  api: LotteryAccountingClient;
  mode: DailyMode;
  setMode: (mode: DailyMode) => void;
  run: (
    key: string,
    action: () => Promise<unknown>,
    success: string,
  ) => Promise<boolean>;
  refreshWorkspace: () => Promise<boolean>;
  trackSellerPersistence: SellerPersistenceTracker;
  finalizesSeller: boolean;
  allowDeviceFinalize?: boolean;
  registerSellerFlush: (flush: SellerFlush | null) => void;
  stockistEditRequest: {partyId:string;occurredAt:string;token:number}|null;
  sellerEditRequest: { partyId: string; occurredAt: string; token: number; saleId?: string } | null;
  localScope: Omit<AccountingLocalScope, "organizationId">;
  localStore: LotteryAccountingLocalStore | null;
  onLocalRowStateChange: SellerLocalStateChange;
  onLocalRowRemoved: (partyId: string, occurredAt: string) => void;
}>) {
  const language = useLotteryLanguage();
  const stockClosing = workspace.summary?.stock?.closing;
  const negativeStock = typeof stockClosing === "string" && /^-[1-9]\d*$/u.test(stockClosing);
  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto rounded-2xl border border-emerald-100 bg-white p-2">
        {(
          [
            ["SELLER", "Seller Sale"],
            ["STOCKIST", "Stockist Purchase"],
            ["CASH_CUSTOMER", "Cash Customer"],
            ["EXPENSE", "Expense Bill"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            active={mode === value}
            className="shrink-0"
            onClick={() => setMode(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      {negativeStock && (mode === "SELLER" || mode === "STOCKIST" || mode === "CASH_CUSTOMER") && (
        <p aria-live="polite" className="rounded-xl border border-orange-100 bg-orange-50 p-3 text-xs text-orange-800">
          {inLanguage(language,
            `বর্তমান নথিভুক্ত স্টক ${stockClosing} টিকিট। এন্ট্রি সেভ করা যাবে। স্টকিস্টের ক্রয় ও রিটার্ন মিলিয়ে নিন।`,
            `वर्तमान दर्ज स्टॉक ${stockClosing} टिकट है। प्रविष्टि सहेज सकते हैं। स्टॉकिस्ट की खरीद और वापसी मिलाएँ।`,
            `Current recorded stock: ${stockClosing} tickets. Entries can still be saved. Reconcile stockist purchases and returns.`)}
        </p>
      )}

      {mode === "SELLER" && (
        <DailySellerEntry
          recoveryEpoch={recoveryEpoch}
          organizationId={organizationId}
          workspace={workspace}
          editRequest={sellerEditRequest}
          allowDeviceFinalize={allowDeviceFinalize}
          onFinalize={finalizesSeller && api.finalizeDailySellerEntry ? async (payload, deferWorkspaceRefresh) => {
            const finalize = api.finalizeDailySellerEntry;
            if (!finalize) throw new Error("Seller final Save is unavailable.");
            const saved = await trackSellerPersistence(() => finalize(payload));
            if (!deferWorkspaceRefresh) await refreshWorkspace();
            return saved;
          } : undefined}
          onSaveBillAndReceipt={finalizesSeller && workspace.serviceCapabilities?.sellerAtomicSaveV1 === true && api.saveDailySellerWithReceipt ? async (payload, deferWorkspaceRefresh) => {
            const save = api.saveDailySellerWithReceipt;
            if (!save) throw new Error("SELLER_COMBINED_NOT_AVAILABLE");
            const saved = await trackSellerPersistence(() => save(payload));
            if (!deferWorkspaceRefresh) await refreshWorkspace();
            return saved;
          } : undefined}
          localScope={localScope}
          localStore={localStore}
          onLocalRowStateChange={onLocalRowStateChange}
          onLocalRowRemoved={onLocalRowRemoved}
          onSaveDraft={(payload) =>
            trackSellerPersistence(() => api.saveDailySellerDraft(payload))
          }
          onUpdateDraft={(saleId, payload) =>
            trackSellerPersistence(() =>
              api.updateDailySellerDraft(saleId, payload),
            )
          }
          onVoidSeller={api.previewAccountingVoid && api.voidAccountingTransaction ? async (saleId) => {
            const previewVoid = api.previewAccountingVoid;
            const saveVoid = api.voidAccountingTransaction;
            if (!previewVoid || !saveVoid) return false;
            const preview = await previewVoid("SELLER_SALE", saleId, { organizationId });
            await saveVoid("SELLER_SALE", saleId, {
              organizationId, previewToken: preview.previewToken,
              operationId: globalThis.crypto?.randomUUID?.() || `void-${Date.now()}-${saleId}`,
            });
            await refreshWorkspace();
            return true;
          } : undefined}
          onDeleteDraft={async (saleId) => {
            await api.deleteDailySellerDraft(saleId, { organizationId });
            await refreshWorkspace();
            return true;
          }}
          onCorrectPosted={(saleId) =>
            trackSellerPersistence(() =>
              api.correctPostedSale(saleId, { organizationId }),
            )
          }
          onUpdateTdsRate={async (tdsRateBps) => {
            await api.updateOrganizationTdsRate({ organizationId, tdsRateBps });
            await refreshWorkspace();
            return true;
          }}
          onSavePayment={async (payload, deferWorkspaceRefresh)=>{await api.recordPayment(payload);if (!deferWorkspaceRefresh) await refreshWorkspace();}}
          onRefreshAfterTable={refreshWorkspace}
          onRegisterFlush={registerSellerFlush}
        />
      )}
      {mode === "STOCKIST" && (
        <DailyStockistEntry
          organizationId={organizationId}
          workspace={workspace}
          editRequest={stockistEditRequest}
          onSave={async (payload, deferWorkspaceRefresh) => {
            const result = await api.saveDailyStockistEntry(payload);
            if (!deferWorkspaceRefresh) await refreshWorkspace();
            return result;
          }}
          onRefreshAfterTable={refreshWorkspace}
        />
      )}
      {mode === "CASH_CUSTOMER" && (
        <CashCustomerEntry
          workspace={workspace}
          organizationId={organizationId}
          busy={false}
          onSave={(payload) =>
            run(
              "customer-bill",
              () => api.recordCustomerBill(payload),
              "Customer sale saved.",
            )
          }
        />
      )}
      {mode === "EXPENSE" && (
        <ExpenseBillEntry
          workspace={workspace}
          organizationId={organizationId}
          busy={false}
          onSave={(payload) =>
            run(
              "expense-bill",
              () => api.recordExpenseBill(payload),
              "Expense bill saved. It is now available in Payment and Ledger.",
            )
          }
        />
      )}
    </div>
  );
}

function CashCustomerEntry({
  workspace,
  organizationId,
  busy,
  onSave,
}: SimpleEntryProps) {
  const customers = workspace.parties.filter((party) => party.partyType === "CUSTOMER");
  const cashCustomer =
    customers.find((party) => party.name.toLowerCase() === "cash customer") ||
    customers[0];
  const [partyId, setPartyId] = useState(cashCustomer?.id || "");
  const [date, setDate] = useState(businessDateToday());
  const [quantity, setQuantity] = useState("");
  const [rate, setRate] = useState("");
  const [received, setReceived] = useState("");
  const [error, setError] = useState<string | null>(null);
  const quantityValue = BigInt(quantity || "0");
  const ratePaise = parseAmount(rate) || 0n;
  const bill = quantityValue * ratePaise;
  const receivedPaise = parseAmount(received) || 0n;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!partyId || quantityValue <= 0n || ratePaise <= 0n) {
      setError("Choose a customer and enter quantity and rate.");
      return;
    }
    if (receivedPaise > bill) {
      setError("Received amount cannot be more than the bill.");
      return;
    }
    setError(null);
    if (
      await onSave({
        organizationId,
        partyId,
        occurredAt: date,
        quantity: quantityValue.toString(),
        unitRatePaise: ratePaise.toString(),
        receivedPaise: receivedPaise.toString(),
      })
    ) {
      setQuantity("");
      setReceived("");
    }
  };

  return (
    <section aria-label="Cash Customer Sale" className={LIGHT_CARD}>
      <LotteryEntryToolbar date={date} dateLabel="Entry date" onDate={setDate} view="grid" />
      {!customers.length ? (
        <InlineNotice tone="orange">Add a Customer in Masters first.</InlineNotice>
      ) : (
        <form className="mt-3 space-y-3" onSubmit={(event) => void submit(event)}>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="text-[8px] font-bold text-slate-500">Customer</span>
              <select
                aria-label="Cash Customer"
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className={CONTROL}
              >
                {customers.map((party) => (
                  <option key={party.id} value={party.id}>
                    {party.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-[8px] font-bold text-slate-500">Quantity</span>
              <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={CONTROL} />
            </label>
            <label>
              <span className="text-[8px] font-bold text-slate-500">Rate ₹</span>
              <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className={CONTROL} />
            </label>
            <label className="col-span-2">
              <span className="text-[8px] font-bold text-slate-500">Amount received ₹</span>
              <input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} className={CONTROL} />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Metric label="Bill" value={formatPaise(bill)} />
            <Metric label="Received" value={formatPaise(receivedPaise)} tone="blue" />
            <Metric label="Balance" value={formatPaise(bill - receivedPaise)} tone="orange" />
          </div>
          {error && <InlineNotice tone="orange">{error}</InlineNotice>}
          <button disabled={busy} className={ACTIVE_BUTTON} type="submit">
            Save Cash Customer Sale
          </button>
        </form>
      )}
    </section>
  );
}

function ExpenseBillEntry({
  workspace,
  organizationId,
  busy,
  onSave,
}: SimpleEntryProps) {
  const [categoryId, setCategoryId] = useState(workspace.expenseCategories[0]?.id || "");
  const profiles = workspace.expenseProfiles.filter(
    (profile) => !profile.schedule && profile.categoryId === categoryId,
  );
  const [profileId, setProfileId] = useState(profiles[0]?.id || "");
  const [date, setDate] = useState(businessDateToday());
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");

  useEffect(() => {
    const next = workspace.expenseProfiles.find(
      (profile) => !profile.schedule && profile.categoryId === categoryId,
    );
    setProfileId((current) =>
      workspace.expenseProfiles.some(
        (profile) => !profile.schedule && profile.id === current && profile.categoryId === categoryId,
      )
        ? current
        : next?.id || "",
    );
  }, [categoryId, workspace.expenseProfiles]);

  useEffect(() => {
    const profile = workspace.expenseProfiles.find((item) => item.id === profileId);
    if (profile && profile.usualAmountPaise !== "0") {
      setAmount(paiseInput(BigInt(profile.usualAmountPaise)));
    }
  }, [profileId, workspace.expenseProfiles]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amountPaise = parseAmount(amount);
    if (!profileId || !amountPaise || amountPaise <= 0n) return;
    if (
      await onSave({
        organizationId,
        profileId,
        occurredAt: date,
        amountPaise: amountPaise.toString(),
        reference: reference.trim() || undefined,
      })
    ) {
      setReference("");
    }
  };

  return (
    <SectionCard
      title="Expense Bill Entry"
      hint="One-time profiles need a bill here first. Monthly profiles create their regular due automatically; use this entry only for an extra one-time charge."
    >
      {!workspace.expenseCategories.length ? (
        <InlineNotice tone="orange">
          Add an Expense Category and Expense Profile in Masters first.
        </InlineNotice>
      ) : (
        <form className="space-y-3" onSubmit={(event) => void submit(event)}>
          <div className="grid grid-cols-2 gap-2">
            <EntryDateField value={date} onChange={setDate} />
            <div>
              <span className="text-[8px] font-bold text-slate-500">Expense category</span>
              <ExpenseCategorySelect
                ariaLabel="Expense category"
                categories={workspace.expenseCategories}
                value={categoryId}
                onChange={setCategoryId}
              />
            </div>
            <label className="col-span-2">
              <span className="text-[8px] font-bold text-slate-500">Profile / Name</span>
              <select
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
                className={CONTROL}
              >
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-[8px] font-bold text-slate-500">Bill amount ₹</span>
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={CONTROL} />
            </label>
            <label>
              <span className="text-[8px] font-bold text-slate-500">Reference</span>
              <input value={reference} onChange={(e) => setReference(e.target.value)} className={CONTROL} />
            </label>
          </div>
          <button disabled={busy} className={ACTIVE_BUTTON} type="submit">
            Save Expense Bill
          </button>
        </form>
      )}
    </SectionCard>
  );
}

type AccountingRunOptions = Readonly<{
  refresh?: "blocking" | "background" | "none";
}>;

type AccountingRun = (
  key: string,
  action: () => Promise<unknown>,
  success: string,
  options?: AccountingRunOptions,
) => Promise<boolean>;

function paymentAccounts(
  workspace: LotteryWorkspace,
  kind: PaymentKind,
  expenseCategoryId: string,
) {
  if (kind === "EXPENSE") {
    return workspace.expenseProfiles
      .filter((profile) => profile.categoryId === expenseCategoryId)
      .map((profile) => ({
        id: profile.id,
        name: expenseProfileLabel(profile, workspace.expenseCategories),
      }));
  }
  if (kind === "STOCKIST") {
    return workspace.parties
      .filter(
        (party) =>
          party.partyType === "STOCKIST" ||
          party.partyType === "SERVICE_STOCKIST",
      )
      .map((party) => ({ id: party.id, name: party.name }));
  }
  const partyType = kind === "SELLER" ? "SELLER" : "CUSTOMER";
  return workspace.parties
    .filter((party) => party.partyType === partyType)
    .map((party) => ({ id: party.id, name: party.name }));
}

function paymentOutstanding(
  workspace: LotteryWorkspace,
  kind: PaymentKind,
  accountId: string,
  date: string,
) {
  switch (kind) {
    case "SELLER":
      return sellerOutstanding(workspace, accountId, date);
    case "CUSTOMER":
      return customerOutstanding(workspace, accountId, date);
    case "STOCKIST":
      return stockistOutstanding(workspace, accountId, date);
    default:
      return expenseOutstanding(workspace, accountId, date);
  }
}

function paymentMethods(kind: PaymentKind,organization:LotteryWorkspace['organization']) {
 const enabled=new Set(['cashPaise','bankPaise',...(kind==='EXPENSE'?[]:['pwtPaise',...(organization.paymentOptions?.upi?['upiPaise']:[]),...(organization.paymentOptions?.cheque?['chequePaise']:[])])]);
 return PARTY_PAYMENT_METHODS.filter(([method])=>enabled.has(method)).map(([method,label]):[MoneyMethod,string]=>[method,method==='pwtPaise'?'PWD':label]);
}

function paymentDirection(kind: PaymentKind) {
  return kind === "SELLER" || kind === "CUSTOMER" ? "RECEIPT" : "PAYMENT";
}

function expensePaymentContext(
  workspace: LotteryWorkspace,
  kind: PaymentKind,
  accountId: string,
  date: string,
) {
  if (kind !== "EXPENSE") {
    return {
      profile: null,
      latestPayment: null,
      currentBillAmount: "0",
    };
  }
  const profile =
    workspace.expenseProfiles.find((item) => item.id === accountId) || null;
  const latestBill = workspace.expenseBills
    .filter(
      (bill) => bill.profileId === accountId && throughDate(bill.occurredAt, date),
    )
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))[0];
  const latestPayment = workspace.expensePayments
    .filter(
      (payment) =>
        payment.profileId === accountId && throughDate(payment.occurredAt, date),
    )
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))[0];
  const currentBill =
    profile?.scheduleType === "MONTHLY"
      ? workspace.expenseBills.find(
          (bill) =>
            bill.profileId === accountId && bill.billingMonth === date.slice(0, 7),
        ) || null
      : latestBill;
  return {
    profile,
    latestPayment,
    currentBillAmount:
      currentBill?.amountPaise ||
      (profile?.schedule ? (projectedLotteryExpenseBills(workspace,date).filter(b=>b.profileId===accountId).at(-1)?.amountPaise??"0") : profile?.scheduleType === "MONTHLY" ? profile.usualAmountPaise : "0"),
  };
}

async function saveUniversalPayment({
  kind,
  accountId,
  date,
  entered,
  outstanding,
  parsed,
  organizationId,
  api,
  run,
  setError,
  resetAmounts,
  onPaymentRecorded,
  bankChannel,
}: Readonly<{
  bankChannel?:string;
  kind: PaymentKind;
  accountId: string;
  date: string;
  entered: bigint;
  outstanding: bigint;
  parsed: Record<MoneyMethod, bigint>;
  organizationId: string;
  api: LotteryAccountingClient;
  run: AccountingRun;
  setError: (value: string | null) => void;
  resetAmounts: () => void;
  onPaymentRecorded: (payment: LotteryRecordedPayment) => void;
}>) {
  if (!accountId || entered <= 0n) {
    setError("Choose an account and enter an amount.");
    return;
  }
  const direction = paymentDirection(kind);
  if (
    direction === "PAYMENT" &&
    outstanding >= 0n &&
    entered > outstanding
  ) {
    setError("Entered amount is greater than the current outstanding.");
    return;
  }
  setError(null);
  if (kind === "EXPENSE") {
    const ok = await run(
      "expense-payment",
      () =>
        api.recordExpensePayment({
          organizationId,
          profileId: accountId,
          occurredAt: date,
          totalAmountPaise: entered.toString(),
          cashPaise: parsed.cashPaise.toString(),
          bankPaise: parsed.bankPaise.toString(),
        }),
      "Expense payment saved.",
    );
    if (ok) resetAmounts();
    return;
  }
  const methodSplit = {
    cashPaise: parsed.cashPaise.toString(),
    bankPaise: parsed.bankPaise.toString(),
    upiPaise: parsed.upiPaise.toString(),
    chequePaise: parsed.chequePaise.toString(),
    pwtPaise: parsed.pwtPaise.toString(),
  };
  const ok = await run(
    "payment",
    async () => {
      const saved = await api.recordPayment({
        organizationId,
        partyId: accountId,
        periodId: null,
        direction,
        occurredAt: date,
        totalAmountPaise: entered.toString(),
        methodSplit,
        bankChannel,
      });
      onPaymentRecorded(saved);
    },
    direction === "RECEIPT" ? "Receipt saved." : "Payment saved.",
    { refresh: "background" },
  );
  if (ok) resetAmounts();
}

function PaymentOutstandingSummary({
  kind,
  direction,
  outstanding,
  date,
  profile,
  latestPayment,
  currentBillAmount,
}: Readonly<{
  kind: PaymentKind;
  direction: "RECEIPT" | "PAYMENT";
  outstanding: bigint;
  date: string;
  profile: LotteryExpenseProfile | null;
  latestPayment: LotteryWorkspace["expensePayments"][number] | null | undefined;
  currentBillAmount: string;
}>) {
  if (kind !== "EXPENSE") {
    return (
      <Metric
        label={direction === "RECEIPT" ? "Amount to receive" : "Amount to pay"}
        value={formatPaise(outstanding)}
      />
    );
  }
  const monthly = profile?.scheduleType === "MONTHLY";
  return (
    <div className="grid grid-cols-3 gap-2">
      <Metric
        label="Last Paid"
        value={formatPaise(latestPayment?.totalAmountPaise || "0")}
      >
        <p className="mt-1 text-[7px] text-slate-500">
          {latestPayment ? displayDate(latestPayment.occurredAt) : "No payment yet"}
        </p>
      </Metric>
      <Metric label="Current Bill" value={formatPaise(currentBillAmount)} tone="blue">
        <p className="mt-1 text-[7px] text-slate-500">
          {monthly ? `Monthly · ${date.slice(0, 7)}` : "Latest one-time bill"}
        </p>
      </Metric>
      <Metric label="Pending" value={formatPaise(outstanding)} tone="orange">
        <p className="mt-1 text-[7px] text-slate-500">
          {monthly ? "Carries forward until fully paid" : "Bill minus payments"}
        </p>
      </Metric>
    </div>
  );
}

function PaymentPanel({
  workspace,
  organizationId,
  api,
  working,
  run,
  onPaymentRecorded,
}: Readonly<{
  workspace: LotteryWorkspace;
  organizationId: string;
  api: LotteryAccountingClient;
  working: string | null;
  run: AccountingRun;
  onPaymentRecorded: (payment: LotteryRecordedPayment) => void;
}>) {
  const language = useLotteryLanguage();
  const [bankChannel,setBankChannel]=useState("");
  const [kind, setKind] = useState<PaymentKind>("SELLER");
  const [expenseCategoryId, setExpenseCategoryId] = useState(
    workspace.expenseCategories[0]?.id || "",
  );
  const accounts = useMemo(
    () => paymentAccounts(workspace, kind, expenseCategoryId),
    [expenseCategoryId, kind, workspace],
  );
  const [accountId, setAccountId] = useState(accounts[0]?.id || "");
  const [date, setDate] = useState(businessDateToday());
  const [amounts, setAmounts] = useState<Record<MoneyMethod, string>>(
    emptyPaymentAmounts,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAccountId((current) =>
      accounts.some((item) => item.id === current) ? current : accounts[0]?.id || "",
    );
  }, [accounts]);

  // Refreshing balances must not erase an unfinished payment for the same account.
  useEffect(() => {
    setAmounts(emptyPaymentAmounts());
  }, [accountId, kind, expenseCategoryId]);

  const outstanding = paymentOutstanding(workspace, kind, accountId, date);
  const methods = paymentMethods(kind,workspace.organization);
  const parsed = Object.fromEntries(
    PARTY_PAYMENT_METHODS.map(([method]) => [
      method,
      methods.some(([key])=>key===method)?parseAmount(amounts[method]) || 0n:0n,
    ]),
  ) as Record<MoneyMethod, bigint>;
  const entered = methods.reduce((total, [method]) => total + parsed[method], 0n);
  const after = outstanding - entered;
  const direction = paymentDirection(kind);
  const balances = moneyMethodBalances(workspace, date);
  const expenseContext = expensePaymentContext(workspace, kind, accountId, date);
  const resetAmounts = () => setAmounts(emptyPaymentAmounts());

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void saveUniversalPayment({
      kind,
      accountId,
      date,
      entered,
      outstanding,
      parsed,
      organizationId,
      api,
      run,
      setError,
      resetAmounts,
      onPaymentRecorded,
      bankChannel,
    });
  };

  return (
    <SectionCard
      title="Universal Payment"
      hint="Seller / Customer = Receive. Stockist / Expense = Pay. No settlement screen is required here."
    >
      <form className="space-y-3" onSubmit={submit}>
        <div className="grid grid-cols-1 gap-2">
          <label>
            <span className="text-[8px] font-bold uppercase text-slate-500">
              Account type
            </span>
            <select
              aria-label="Payment account type"
              value={kind}
              onChange={(event) => setKind(event.target.value as PaymentKind)}
              className={CONTROL}
            >
              <option value="SELLER">Seller</option>
              <option value="STOCKIST">Stockist</option>
              <option value="CUSTOMER">Customer</option>
              <option value="EXPENSE">Expenses</option>
            </select>
          </label>
          {kind === "EXPENSE" && (
            <div>
              <span className="text-[8px] font-bold uppercase text-slate-500">
                Expense subcategory
              </span>
              <ExpenseCategorySelect
                ariaLabel="Expense subcategory"
                categories={workspace.expenseCategories}
                value={expenseCategoryId}
                onChange={setExpenseCategoryId}
              />
            </div>
          )}
          <label>
            <span className="text-[8px] font-bold uppercase text-slate-500">
              {kind === "EXPENSE" ? "Expense / Payee" : `${kind.toLowerCase()} name`}
            </span>
            <select
              aria-label="Payment party"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              className={CONTROL}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <PaymentOutstandingSummary
          kind={kind}
          direction={direction}
          outstanding={outstanding}
          date={date}
          profile={expenseContext.profile}
          latestPayment={expenseContext.latestPayment}
          currentBillAmount={expenseContext.currentBillAmount}
        />

        <div
          className="lottery-payment-methods"
          data-standard-split={methods.map(([method]) => method).join(" ") === "cashPaise bankPaise pwtPaise"}
        >
          {methods.map(([method, label]) => (
            <label key={method}>
              <span className="text-[8px] font-bold uppercase text-slate-500">
                {label} ₹
              </span>
              <input
                id={`lottery-pay-${method}`}
                aria-label={`Payment ${label}`}
                inputMode="decimal"
                value={amounts[method]}
                onChange={(event) =>
                  setAmounts((current) => ({
                    ...current,
                    [method]: event.target.value,
                  }))
                }
                className={CONTROL}
              />
              {direction === "PAYMENT" && kind !== "EXPENSE" && (
                <span className="mt-1 block text-[7px] text-slate-400">
                  Available {formatPaise(balances[method])}
                </span>
              )}
            </label>
          ))}
          <div className="lottery-payment-entered">
            <span id="lottery-payment-total-label" className="font-bold">{lotteryLabel(language, "Total amount")}</span>
            <output aria-labelledby="lottery-payment-total-label" htmlFor={methods.map(([method]) => `lottery-pay-${method}`).join(" ")}>{formatPaise(entered)}</output>
          </div>
        </div>

        {kind!=="EXPENSE"&&<BankFolder organization={workspace.organization} value={bankChannel} onChange={setBankChannel}/>}
        <div className="grid grid-cols-2 gap-2 lottery-payment-balances">
          <Metric label="Before" value={formatPaise(outstanding)} />
          <Metric
            label="After"
            value={after < 0n ? `${formatPaise(-after)} credit` : formatPaise(after)}
            tone={after < 0n ? "blue" : "orange"}
          />
        </div>
        {error && <InlineNotice tone="orange">{error}</InlineNotice>}
        <div className="lottery-payment-actions">
          <label>
            <span>{lotteryLabel(language, "Date")}</span>
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className={CONTROL}
            />
          </label>
          <button
            type="submit"
            disabled={working === "payment" || working === "expense-payment"}
            className={ACTIVE_BUTTON}
          >
            {direction === "RECEIPT" ? "Receive" : "Pay"} {formatPaise(entered)}
          </button>
        </div>
      </form>
    </SectionCard>
  );
}

type LedgerTxn = {
  id: string;
  occurredAt: string;
  business: string;
  money: string;
  balance: string;
  detail: string;
};

type LedgerBook = {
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

function ledgerTransactionContext(
  book: LedgerBook,
  transaction: LedgerTxn,
): LedgerTransactionContext {
  return {
    ...transaction,
    book: {
      id: book.id,
      category: book.category,
      subtype: book.subtype,
      name: book.name,
      typeLabel: book.typeLabel,
    },
  };
}

function LedgerClickableTransactionRow({
  book,
  transaction,
  includeAccount = false,
  onOpen,
  onOpenDate,
}: Readonly<{
  book: LedgerBook;
  transaction: LedgerTxn;
  includeAccount?: boolean;
  onOpen: (context: LedgerTransactionContext) => void;
  onOpenDate?: (date:string)=>void;
}>) {
  const open = () => onOpenDate?onOpenDate(dateKey(transaction.occurredAt)):onOpen(ledgerTransactionContext(book, transaction));
  return (
    <tr
      tabIndex={0}
      aria-label={`Open transaction ${transaction.id}`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          open();
        }
      }}
      className="cursor-pointer border-t border-slate-100 outline-hidden hover:bg-emerald-50/40 focus:bg-emerald-50/60"
    >
      {includeAccount && <td className="px-2 py-2 font-black">{book.name}</td>}
      <td className="px-2 py-2">{onOpenDate?
        <button type="button" className="font-bold underline" onClick={event=>{event.stopPropagation();onOpenDate(dateKey(transaction.occurredAt));}}>{displayDate(transaction.occurredAt)}</button>
        :displayDate(transaction.occurredAt)}</td>
      <td className="px-2 py-2">{transaction.business}</td>
      <td className="px-2 py-2">{transaction.money}</td>
      <td className="px-2 py-2 font-black">{transaction.balance}</td>
      <td className="max-w-[240px] whitespace-normal px-2 py-2 text-[8px] text-slate-500">
        {transaction.detail}
      </td>
    </tr>
  );
}

type LedgerLaunch = {
  bookType: LedgerBookType;
  subtype: string;
  accountId?: string;
  from: string;
  to: string;
};

type LedgerDateGroup<T> = {
  date: string;
  rows: T[];
};

function groupLedgerRowsByDate<T>(
  rows: ReadonlyArray<T>,
  occurredAt: (row: T) => string,
): LedgerDateGroup<T>[] {
  const sorted = [...rows].sort((left, right) =>
    occurredAt(left).localeCompare(occurredAt(right)),
  );
  const groups: LedgerDateGroup<T>[] = [];
  for (const row of sorted) {
    const date = dateKey(occurredAt(row)) || occurredAt(row);
    const current = groups[groups.length - 1];
    if (current?.date === date) {
      current.rows.push(row);
    } else {
      groups.push({ date, rows: [row] });
    }
  }
  return groups;
}

function LedgerDateGroupedBody<T>({
  groups,
  colSpan,
  renderRows,
}: Readonly<{
  groups: LedgerDateGroup<T>[];
  colSpan: number;
  renderRows: (group: LedgerDateGroup<T>) => React.ReactNode;
  onOpenDate?: (date: string) => void;
}>) {
  return (
    <tbody>
      {groups.length ? (
        groups.map((group) => (
          <React.Fragment key={group.date}>
            {renderRows(group)}
          </React.Fragment>
        ))
      ) : (
        <tr>
          <td
            colSpan={colSpan}
            className="px-3 py-4 text-center text-slate-500"
          >
            No transaction in this period.
          </td>
        </tr>
      )}
    </tbody>
  );
}

function flattenLedgerTransactionRows(books: LedgerBook[]) {
  return books.flatMap((book) =>
    book.transactions.map((transaction) => ({ book, transaction })),
  );
}

function LedgerCombinedStatement({
  books,
  bounds,
  onBack,
  onOpenDate,
  onOpenTransaction,
}: Readonly<{
  books: LedgerBook[];
  bounds: { from: string; to: string };
  onBack: () => void;
  onOpenDate: (date: string) => void;
  onOpenTransaction: (context: LedgerTransactionContext) => void;
}>) {
  const rows = flattenLedgerTransactionRows(books);
  const dateGroups = groupLedgerRowsByDate(
    rows,
    (row) => row.transaction.occurredAt,
  );

  return (
    <SectionCard
      title={`All accounts · ${books.length}`}
      hint={`${displayDate(bounds.from)} → ${displayDate(bounds.to)} · existing per-account ledger rows combined`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <Button onClick={onBack}>Back</Button>
        <span className="text-[8px] font-bold text-slate-500">
          {rows.length} transactions
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-100">
        <table className="min-w-[760px] border-collapse text-left text-[9px]">
          <LedgerTransactionHeader includeAccount category={books[0]?.category} subtype={books[0]?.subtype} />
          <LedgerDateGroupedBody
            groups={dateGroups}
            colSpan={6}
            onOpenDate={onOpenDate}
            renderRows={(group) =>
              group.rows.map(({ book, transaction }) => (
                <LedgerClickableTransactionRow
                  key={`${book.id}-${transaction.id}`}
                  book={book}
                  transaction={transaction}
                  includeAccount
                  onOpen={onOpenTransaction}
                />
              ))
            }
          />
        </table>
      </div>
    </SectionCard>
  );
}

function LedgerDayDetail({
  books,
  date,
  onBack,
  onOpenTransaction,
}: Readonly<{
  books: LedgerBook[];
  date: string;
  onBack: () => void;
  onOpenTransaction: (context: LedgerTransactionContext) => void;
}>) {
  const rows = flattenLedgerTransactionRows(books);

  return (
    <SectionCard
      title={`${displayDate(date)} · Full day`}
      hint={`${rows.length} entries · selected day only`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button onClick={onBack}>Back</Button>
        <span className="text-[8px] font-bold text-slate-500">
          {rows.length} entries
        </span>
      </div>

      <section aria-label="Ledger day totals" className="mb-3 space-y-2">
        {books.map((book) => (
          <div
            key={book.id}
            className="rounded-xl border border-emerald-100 bg-linear-to-br from-white via-emerald-50/45 to-orange-50/45 p-3"
          >
            <p className="text-[9px] font-black text-slate-900">{book.name}</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {book.summary.slice(-3).map(([label, value]) => (
                <div key={label}>
                  <p className="text-[7px] font-black uppercase tracking-[0.08em] text-slate-400">
                    {label}
                  </p>
                  <p className="mt-1 text-[10px] font-black text-slate-900">
                    {value}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>

      <div className="overflow-x-auto rounded-xl border border-slate-100">
        <table className="min-w-[760px] border-collapse text-left text-[9px]">
          <LedgerTransactionHeader includeAccount category={books[0]?.category} subtype={books[0]?.subtype} />
          <tbody>
            {rows.map(({ book, transaction }) => (
              <LedgerClickableTransactionRow
                key={`${book.id}-${transaction.id}`}
                book={book}
                transaction={transaction}
                includeAccount
                onOpen={onOpenTransaction}
              />
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

function resolveLedgerAccountId(current: string, books: LedgerBook[]) {
  if (current === ALL_ACCOUNTS && books.length > 1) return current;
  return books.some((book) => book.id === current)
    ? current
    : books[0]?.id || "";
}

function applyLedgerLaunchState({
  launch,
  bookType,
  setBookType,
  setSubtype,
  setPeriod,
  setFrom,
  setTo,
  setAccountId,
  onLaunchApplied,
}: Readonly<{
  launch: LedgerLaunch | null;
  bookType: LedgerBookType;
  setBookType: (value: LedgerBookType) => void;
  setSubtype: (value: string) => void;
  setPeriod: (value: LedgerPeriod) => void;
  setFrom: (value: string) => void;
  setTo: (value: string) => void;
  setAccountId: (value: string) => void;
  onLaunchApplied: () => void;
}>) {
  if (!launch) return;
  if (bookType !== launch.bookType) {
    setBookType(launch.bookType);
    return;
  }
  setSubtype(launch.subtype);
  setPeriod("custom");
  setFrom(launch.from);
  setTo(launch.to);
  setAccountId(launch.accountId || "");
  onLaunchApplied();
}

function ledgerAccountPath({
  needsAccount,
  allSelected,
  selected,
  bookCount,
}: Readonly<{
  needsAccount: boolean;
  allSelected: boolean;
  selected: LedgerBook | undefined;
  bookCount: number;
}>) {
  if (!needsAccount) return "";
  if (allSelected) return ` › All accounts (${bookCount})`;
  return selected ? ` › ${selected.name}` : "";
}

function editLedgerSelection({
  workspace,
  selected,
  editParty,
  editExpense,
}: Readonly<{
  workspace: LotteryWorkspace;
  selected: LedgerBook;
  editParty: (party: LotteryParty) => void;
  editExpense: (profile: LotteryExpenseProfile) => void;
}>) {
  if (!selected.accountId) return;
  if (selected.accountKind === "party") {
    const party = workspace.parties.find(
      (item) => item.id === selected.accountId,
    );
    if (party) editParty(party);
    return;
  }
  if (selected.accountKind === "expense") {
    const profile = workspace.expenseProfiles.find(
      (item) => item.id === selected.accountId,
    );
    if (profile) editExpense(profile);
  }
}

function LedgerBookPreview({
  visibleBooks,
  allSelected,
  view,
  setView,
  onOpen,
}: Readonly<{
  visibleBooks: LedgerBook[];
  allSelected: boolean;
  view: "list" | "table";
  setView: (value: "list" | "table") => void;
  onOpen: () => void;
}>) {
  const title = allSelected ? "All selected ledgers" : "Selected ledger";

  if (view === "list") {
    return (
      <SectionCard title={title}>
        <div className="mb-2 flex gap-2">
          <Button active onClick={() => setView("list")}>
            Compact List
          </Button>
          <Button onClick={() => setView("table")}>Table View</Button>
        </div>
        <div className="divide-y divide-slate-100 border-y border-slate-100">
          {visibleBooks.map((book) => (
            <button
              key={book.id}
              type="button"
              onClick={onOpen}
              className="grid w-full grid-cols-[minmax(90px,1.3fr)_repeat(3,minmax(55px,.8fr))] items-center gap-1 bg-white px-1 py-2.5 text-left"
            >
              <div className="min-w-0">
                <p className="truncate text-[9px] font-black">{book.name}</p>
                <p className="truncate text-[6px] uppercase text-slate-400">
                  {book.typeLabel}
                </p>
              </div>
              {book.summary.slice(-3).map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <p className="truncate text-[5.5px] font-bold uppercase text-slate-400">
                    {label}
                  </p>
                  <p className="truncate text-[7.5px] font-black">{value}</p>
                </div>
              ))}
            </button>
          ))}
        </div>
      </SectionCard>
    );
  }

  return (
    <SectionCard title={title}>
      <div className="mb-2 flex gap-2">
        <Button onClick={() => setView("list")}>Compact List</Button>
        <Button active onClick={() => setView("table")}>
          Table View
        </Button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-100">
        <table className="min-w-[580px] border-collapse text-left text-[9px]">
          <thead className="bg-emerald-50/60 text-[7px] uppercase text-slate-500">
            <tr>
              <th className="px-2 py-2">Account</th>
              {(visibleBooks[0]?.summary || []).slice(-3).map(([label]) => (
                <th key={label} className="px-2 py-2">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleBooks.map((book) => (
              <tr
                key={book.id}
                role="button"
                tabIndex={0}
                onClick={onOpen}
                className="cursor-pointer border-t border-slate-100"
              >
                <td className="px-2 py-2 font-black">{book.name}</td>
                {book.summary.slice(-3).map(([label, value]) => (
                  <td key={label} className="px-2 py-2">
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

function SellerStatementSelection({workspace,selected,bounds,ownerDayEnabled,onOpenDate,onOpenWorkingDate,onOpenTransaction,onEdit}:Readonly<{
  workspace:LotteryWorkspace;selected:LedgerBook;bounds:{from:string;to:string};ownerDayEnabled:boolean;
  onOpenDate:(date:string)=>void;onOpenWorkingDate:(date:string)=>void;onOpenTransaction:(context:LedgerTransactionContext)=>void;onEdit:()=>void;
}>) {
  const language=useLotteryLanguage();
  const [workingOpen,setWorkingOpen]=useState(false);
  const party=workspace.parties.find(item=>item.id===selected.accountId);
  if(!party)return null;
  const drafts=workspace.draftSales.some(row=>row.partyId===party.id);
  const workingBook=workingOpen?{...selected,...makePartyLedgerTransactions(workspace,party,bounds.from,bounds.to,true),
    typeLabel:"Seller working ledger (includes drafts)"}:null;
  return <div className="space-y-3">
    <OwnerLotteryStatement workspace={workspace} partyId={party.id} from={bounds.from} to={bounds.to}
      onOpenDate={ownerDayEnabled?onOpenDate:undefined} onRecovery={()=>setWorkingOpen(true)}/>
    {!workingOpen&&<Button onClick={onEdit}>{inLanguage(language,"প্রোফাইল এডিট","प्रोफ़ाइल संपादित करें","Edit Profile")}</Button>}
    {(!ownerDayEnabled||drafts||workingOpen)&&<details className="rounded-xl border border-slate-200 px-3 py-2"
      open={workingOpen} onToggle={event=>setWorkingOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer py-2 font-semibold">{inLanguage(language,"সংশোধন / অসম্পূর্ণ এন্ট্রি","सुधार / अधूरी प्रविष्टियाँ","Corrections / Drafts")}</summary>
      {workingBook&&<LedgerStatement book={workingBook} bounds={bounds} onOpenDate={onOpenWorkingDate} onOpenTransaction={onOpenTransaction} onEdit={onEdit}/>}
    </details>}
  </div>;
}

function LedgerSelectionContent({
  workspace,
  visibleBooks,
  selected,
  allSelected,
  statementOpen,
  bounds,
  view,
  setView,
  setStatementOpen,
  editParty,
  editExpense,
  onOpenDate,
  onOpenWorkingDate,
  onOpenTransaction,
  ownerDayEnabled,
}: Readonly<{
  workspace: LotteryWorkspace;
  visibleBooks: LedgerBook[];
  selected: LedgerBook | undefined;
  allSelected: boolean;
  statementOpen: boolean;
  bounds: { from: string; to: string };
  view: "list" | "table";
  setView: (value: "list" | "table") => void;
  setStatementOpen: (value: boolean) => void;
  editParty: (party: LotteryParty) => void;
  editExpense: (profile: LotteryExpenseProfile) => void;
  ownerDayEnabled: boolean;
  onOpenDate: (date: string) => void;
  onOpenWorkingDate:(date:string)=>void;
  onOpenTransaction: (context: LedgerTransactionContext) => void;
}>) {
  if (!visibleBooks.length) {
    return (
      <InlineNotice tone="orange">
        No account exists for this filter.
      </InlineNotice>
    );
  }

  if (!allSelected && selected) {
    if(selected.category==="seller"&&selected.accountId) {
      return <SellerStatementSelection key={workspace.organization.id+":"+selected.accountId+":"+bounds.from+":"+bounds.to}
        workspace={workspace} selected={selected} bounds={bounds} ownerDayEnabled={ownerDayEnabled}
        onOpenDate={onOpenDate} onOpenWorkingDate={onOpenWorkingDate} onOpenTransaction={onOpenTransaction}
        onEdit={()=>editLedgerSelection({workspace,selected,editParty,editExpense})}/>;
    }
    return (
      <LedgerStatement
        book={selected}
        ownerDateEdit={ownerDayEnabled}
        bounds={bounds}
        onOpenDate={onOpenDate}
        onOpenTransaction={onOpenTransaction}
        onEdit={() =>
          editLedgerSelection({
            workspace,
            selected,
            editParty,
            editExpense,
          })
        }
      />
    );
  }

  if (!statementOpen) {
    return (
      <LedgerBookPreview
        visibleBooks={visibleBooks}
        allSelected={allSelected}
        view={view}
        setView={setView}
        onOpen={() => setStatementOpen(true)}
      />
    );
  }

  return (
    <LedgerCombinedStatement
      books={visibleBooks}
      bounds={bounds}
      onBack={() => setStatementOpen(false)}
      onOpenDate={onOpenDate}
      onOpenTransaction={onOpenTransaction}
    />
  );
}

function LedgerPanel({
  navigationScope,
  deleteLocalSeller,
  workspace,
  organizationId,
  api,
  refreshWorkspace,
  openSellerCorrection,
  finalizesSeller,
  launch,
  navigationRequest,
  onLaunchApplied,
  editParty,
  editExpense,
}: Readonly<{
  navigationScope: string;
  workspace: LotteryWorkspace;
  organizationId: string;
  api: LotteryAccountingClient;
  deleteLocalSeller: (partyId: string, occurredAt: string) => Promise<void>;
  refreshWorkspace: () => Promise<boolean>;
  openSellerCorrection: (partyId: string, occurredAt: string, saleId?: string) => void;
  finalizesSeller: boolean;
  launch: LedgerLaunch | null;
  navigationRequest: LotteryAccountingWorkspaceNavigationRequest | null;
  onLaunchApplied: () => void;
  editParty: (party: LotteryParty) => void;
  editExpense: (profile: LotteryExpenseProfile) => void;
}>) {
  const today = businessDateToday();
  const [bookType, setBookType] = useNavigationState<LedgerBookType>(navigationScope + ":book", "seller", validLedgerBook);
  const [subtype, setSubtype] = useNavigationState(navigationScope + ":subtype", "seller", navigationString);
  const [accountId, setAccountId] = useNavigationState(navigationScope + ":account", "", navigationString);
  const [period, setPeriod] = useNavigationState<LedgerPeriod>(navigationScope + ":period", "today", validLedgerPeriod);
  const [from, setFrom] = useNavigationState(navigationScope + ":from", today, navigationDateString);
  const [to, setTo] = useNavigationState(navigationScope + ":to", today, navigationDateString);
  const [view, setView] = useNavigationState<"list" | "table">(navigationScope + ":layout", "list", validLedgerView);
  const [statementOpen, setStatementOpen] = useNavigationState(navigationScope + ":statement", false, navigationBoolean);
  const [selectedDate, setSelectedDate] = useNavigationState<string | null>(navigationScope + ":day", null, navigationDate);
  const [selectedTransaction, setSelectedTransaction] = useState<LedgerTransactionContext | null>(null);
  const [ownerDay,setOwnerDay]=useState<{scope:string;partyId:string;date:string}|null>(null);

  useEffect(() => {
    if (navigationRequest?.ledgerView !== "party") return;
    setBookType("seller");
    setSubtype("seller");
    setAccountId("");
    setPeriod("today");
    setFrom(today);
    setTo(today);
    setStatementOpen(false);
  }, [navigationRequest, today]);

  const bounds = periodBounds(period, from, to);
  const subtypeOptions = useMemo(
    () => ledgerSubtypeOptions(workspace, bookType),
    [bookType, workspace],
  );

  useEffect(() => {
    setSubtype((current) =>
      subtypeOptions.some(([value]) => value === current)
        ? current
        : subtypeOptions[0]?.[0] || "",
    );
  }, [subtypeOptions]);

  useEffect(() => {
    applyLedgerLaunchState({
      launch,
      bookType,
      setBookType,
      setSubtype,
      setPeriod,
      setFrom,
      setTo,
      setAccountId,
      onLaunchApplied,
    });
  }, [bookType, launch, onLaunchApplied]);

  const books = useMemo(
    () => buildLedgerBooks(workspace, bookType, subtype, bounds.from, bounds.to),
    [bookType, bounds.from, bounds.to, subtype, workspace],
  );

  const previousBooks = useRef({ scope: navigationScope, books });
  useEffect(() => {
    setAccountId((current) => resolveLedgerAccountId(current, books));
    if (previousBooks.current.scope === navigationScope && previousBooks.current.books !== books) {
      setStatementOpen(false);
      setSelectedDate(null);
      setSelectedTransaction(null);
    }
    previousBooks.current = { scope: navigationScope, books };
  }, [books, navigationScope, setAccountId, setStatementOpen, setSelectedDate]);

  const needsSubtype = subtypeOptions.length > 1 || bookType === "expense";
  const needsAccount = !new Set<LedgerBookType>(["money", "pwt", "stock"]).has(
    bookType,
  );
  const allSelected =
    needsAccount && books.length > 1 && accountId === ALL_ACCOUNTS;
  const selected = allSelected
    ? undefined
    : books.find((book) => book.id === accountId) || books[0];
  const visibleBooks = allSelected ? books : selected ? [selected] : [];
  const correctionParty=selected?.accountKind==="party"?workspace.parties.find(party=>party.id===selected.accountId):undefined;
  const correctPartyDay=api.correctPartyDay;
  const ownerDayEnabled=finalizesSeller&&workspace.serviceCapabilities?.partyDayCorrectionV1===true&&Boolean(correctPartyDay)
    &&(correctionParty?.partyType==="SELLER"&&bookType==="seller"||(correctionParty?.partyType==="STOCKIST"||correctionParty?.partyType==="SERVICE_STOCKIST")&&bookType==="stockist");
  const openStatementDate=(date:string)=>{
    if(ownerDayEnabled&&correctionParty)setOwnerDay({scope:navigationScope,partyId:correctionParty.id,date});
    else setSelectedDate(date);
  };
  const dayParty=ownerDay?.scope===navigationScope&&ownerDay.partyId===correctionParty?.id?correctionParty:undefined;
  const ownerDayBack=useCallback(()=>setOwnerDay(null),[]);

  const dayBooks = useMemo(() => {
    if (!selectedDate) return [];
    const dailyBooks = buildLedgerBooks(
      workspace,
      bookType,
      subtype,
      selectedDate,
      selectedDate,
      bookType==="seller"&&!allSelected,
    );
    if (allSelected) return dailyBooks;
    return selected
      ? dailyBooks.filter((book) => book.id === selected.id)
      : [];
  }, [allSelected, bookType, selected, selectedDate, subtype, workspace]);

  return (
    <div className="space-y-3">
      <SectionCard
        title="Universal Ledger Hub"
        hint="Ledger Book → Type/Subcategory → Particular Party/Account → Period. The same filtering pattern works for every accounting book."
      >
        <div className="rounded-2xl border border-emerald-100 bg-linear-to-br from-emerald-50/65 via-white to-orange-50/70 p-3">
          <div className="space-y-2">
            <label>
              <span className="text-[8px] font-black uppercase text-slate-500">
                1 · Ledger Book
              </span>
              <select
                aria-label="Ledger Book"
                value={bookType}
                onChange={(event) =>
                  setBookType(event.target.value as LedgerBookType)
                }
                className={CONTROL}
              >
                {LEDGER_BOOK_LABELS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {needsSubtype && (
              <label>
                <span className="text-[8px] font-black uppercase text-slate-500">
                  2 · {bookType === "expense" ? "Expense Category" : "Type"}
                </span>
                <select
                  aria-label="Ledger type"
                  value={subtype}
                  onChange={(event) => setSubtype(event.target.value)}
                  className={CONTROL}
                >
                  {subtypeOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {needsAccount && (
              <label>
                <span className="text-[8px] font-black uppercase text-slate-500">
                  {needsSubtype ? "3" : "2"} · Party / Account
                </span>
                <select
                  aria-label="Ledger Party"
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  className={CONTROL}
                >
                  {books.length > 1 && (
                    <option value={ALL_ACCOUNTS}>All accounts ({books.length})</option>
                  )}
                  {books.map((book) => (
                    <option key={book.id} value={book.id}>
                      {book.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="mt-2 rounded-xl border border-white bg-white/70 px-3 py-2 text-[8px] font-bold text-emerald-800">
            {ledgerBookLabel(bookType)}
            {needsSubtype && subtypeOptions.find(([value]) => value === subtype)
              ? ` › ${subtypeOptions.find(([value]) => value === subtype)?.[1]}`
              : ""}
            {ledgerAccountPath({
              needsAccount,
              allSelected,
              selected,
              bookCount: books.length,
            })}
          </p>

          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {(
              [
                ["today", "Today"],
                ["7d", "7 Days"],
                ["10d", "10 Days"],
                ["month", "Month"],
                ["year", "Year"],
                ["custom", "Custom"],
              ] as const
            ).map(([value, label]) => (
              <Button
                key={value}
                active={period === value}
                className="shrink-0"
                onClick={() => setPeriod(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          {period === "custom" && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                aria-label="Ledger from date"
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className={CONTROL}
              />
              <input
                aria-label="Ledger to date"
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className={CONTROL}
              />
            </div>
          )}
        </div>
      </SectionCard>

      {ownerDay&&dayParty&&correctPartyDay&&ownerDayEnabled&&<OwnerDayCorrection
        key={ownerDay.scope+":"+ownerDay.partyId+":"+ownerDay.date} workspace={workspace} party={dayParty} date={ownerDay.date}
        dayBalancePaise={partyLedgerTimeline(workspace,dayParty,ownerDay.date,false).reduce((sum,event)=>sum+event.business-event.money,0n)}
        save={correctPartyDay} refresh={refreshWorkspace} onBack={ownerDayBack}/>}
      {selectedTransaction ? (
        <LedgerTransactionDetail
          workspace={workspace}
          organizationId={organizationId}
          api={api}
          context={selectedTransaction}
          onBack={() => setSelectedTransaction(null)}
          onRefresh={refreshWorkspace}
          onSellerCorrection={openSellerCorrection}
          finalizesSeller={finalizesSeller}
          onDeleteLocalSeller={deleteLocalSeller}
        />
      ) : selectedDate ? (
        <LedgerDayDetail
          books={dayBooks}
          date={selectedDate}
          onBack={() => setSelectedDate(null)}
          onOpenTransaction={setSelectedTransaction}
        />
      ) : (
        <LedgerSelectionContent
          workspace={workspace}
          visibleBooks={visibleBooks}
          selected={selected}
          allSelected={allSelected}
          statementOpen={statementOpen}
          bounds={bounds}
          view={view}
          setView={setView}
          setStatementOpen={setStatementOpen}
          editParty={editParty}
          editExpense={editExpense}
          onOpenDate={openStatementDate}
          onOpenWorkingDate={setSelectedDate}
          ownerDayEnabled={Boolean(ownerDayEnabled)}
          onOpenTransaction={setSelectedTransaction}
        />
      )}
    </div>
  );
}

const LEDGER_BOOK_LABELS: Array<[LedgerBookType, string]> = [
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

function ledgerBookLabel(value: LedgerBookType) {
  return LEDGER_BOOK_LABELS.find(([key]) => key === value)?.[1] || "Ledger";
}

function ledgerSubtypeOptions(
  workspace: LotteryWorkspace,
  type: LedgerBookType,
): Array<[string, string]> {
  if (type === "sale")
    return [
      ["seller", "Seller Sale"],
      ["customer", "Customer Sale"],
    ];
  if (type === "return")
    return [
      ["seller", "Seller Return"],
      ["stockist", "Stockist Return"],
    ];
  if (type === "commission")
    return [
      ["seller", "Seller Commission"],
      ["stockist", "Stockist Commission"],
    ];
  if (type === "tds")
    return [
      ["seller", "Seller TDS Payable"],
      ["stockist", "Stockist TDS Credit"],
    ];
  if (type === "expense")
    return workspace.expenseCategories.map((category) => [
      category.id,
      category.name,
    ]);
  if (type === "payment")
    return [
      ["seller", "Seller Receipt"],
      ["customer", "Customer Receipt"],
      ["stockist", "Stockist Payment"],
      ["expense", "Expense Payment"],
    ];
  if (type === "money")
    return [
      ["cashPaise", "Cash Book"],
      ["bankPaise", "Bank Book"],
      ["upiPaise", "UPI Book"],
      ["chequePaise", "Cheque Book"],
      ["pwtPaise", "PWT Book"],
    ];
  if (type === "pwt")
    return [
      ["received", "PWT Received"],
      ["redeemed", "PWT Redeemed"],
    ];
  return [[type, ledgerBookLabel(type)]];
}

type PartyLedgerEvent = {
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

function ledgerParties(workspace: LotteryWorkspace, sellerSide: boolean) {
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

function partyLedgerTimeline(workspace: LotteryWorkspace, party: LotteryParty, to: string, includeDrafts = true) {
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

function makePartyLedgerTransactions(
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

function splitText(split: Record<string, string>) {
  return PARTY_PAYMENT_METHODS.filter(([method]) => BigInt(split[method] || "0") > 0n)
    .map(([method, label]) => `${label} ${formatPaise(split[method] || "0")}`)
    .join(" + ");
}

function buildPartyLedgerBooks(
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

function sellerSalesByParty(
  sellers: readonly LotteryParty[],
  sources: readonly (LotteryWorkspace["sales"] | LotteryWorkspace["draftSales"])[],
  from: string,
  to: string,
) {
  const rowsBySeller = new Map<string, Array<LotteryWorkspace["sales"][number] | LotteryWorkspace["draftSales"][number]>>();
  for (const seller of sellers) rowsBySeller.set(seller.id, []);
  if (!rowsBySeller.size) return rowsBySeller;
  // Visit posted and draft sources in caller order; retain source order inside each book.
  for (const source of sources) {
    for (const sale of source) {
      const rows = rowsBySeller.get(sale.partyId);
      if (rows && inDateRange(sale.occurredAt, from, to)) rows.push(sale);
    }
  }
  return rowsBySeller;
}

function buildSaleLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "sale";
  if (subtype === "seller") {
    const sellers = workspace.parties.filter((party) => party.partyType === "SELLER");
    const rowsBySeller = sellerSalesByParty(sellers, [workspace.sales, workspace.draftSales], from, to);
    return sellers
      .map((party) => {
        const rows = rowsBySeller.get(party.id) ?? [];
        return simpleDerivedBook({
          id: `sale-${party.id}`,
          type,
          subtype,
          accountId: party.id,
          accountKind: "party",
          name: party.name,
          typeLabel: "Seller Sales",
          rows: rows.map((sale) => ({
            id: sale.id,
            occurredAt: sale.occurredAt,
            business: formatPaise(sale.grossSalesPaise),
            money: formatPaise(sale.netPayablePaise),
            balance: `${sale.netTickets} tickets`,
            detail: `${sale.status==="DRAFT"?"Draft · ":""}Gross ${formatPaise(sale.grossSalesPaise)} · Commission ${formatPaise(
              sale.commissionPaise,
            )} · TDS ${formatPaise(sale.tdsPaise)}`,
          })),
          summary: [
            ["Tickets", rows.reduce((total, sale) => total + sale.netTickets, 0).toString()],
            ["Gross", formatPaise(sumBigInt(rows.map((sale) => sale.grossSalesPaise)))],
            ["Net bills", formatPaise(sumBigInt(rows.map((sale) => sale.netPayablePaise)))],
          ],
        });
      });
  }
  return workspace.parties
    .filter((party) => party.partyType === "CUSTOMER")
    .map((party) => {
      const rows = workspace.customerBills.filter(
        (bill) =>
          bill.partyId === party.id && inDateRange(bill.occurredAt, from, to),
      );
      return simpleDerivedBook({
        id: `customer-sale-${party.id}`,
        type,
        subtype,
        accountId: party.id,
        accountKind: "party",
        name: party.name,
        typeLabel: "Customer Sales",
        rows: rows.map((bill) => ({
          id: bill.id,
          occurredAt: bill.occurredAt,
          business: formatPaise(bill.amountPaise),
          money: "—",
          balance: `${bill.quantity} tickets`,
          detail: `Rate ${formatPaise(bill.unitRatePaise)} · ${bill.reference}`,
        })),
        summary: [
          ["Tickets", sumBigInt(rows.map((bill) => bill.quantity)).toString()],
          ["Gross", formatPaise(sumBigInt(rows.map((bill) => bill.amountPaise)))],
          ["Entries", rows.length.toString()],
        ],
      });
    });
}

function buildPurchaseLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "purchase";
  return workspace.parties
    .filter(
      (party) =>
        party.partyType === "STOCKIST" ||
        party.partyType === "SERVICE_STOCKIST",
    )
    .map((party) => {
      const rows = workspace.stockistEntries.filter(
        (entry) =>
          entry.partyId === party.id &&
          inDateRange(entry.occurredAt, from, to),
      );
      return simpleDerivedBook({
        id: `purchase-${party.id}`,
        type,
        subtype,
        accountId: party.id,
        accountKind: "party",
        name: party.name,
        typeLabel: "Purchase Ledger",
        rows: rows.map((entry) => ({
          id: entry.id,
          occurredAt: entry.occurredAt,
          business: formatPaise(entry.grossPurchasePaise),
          money: formatPaise(entry.netPayablePaise),
          balance: `${entry.netPurchaseQuantity} tickets`,
          detail: `Gross ${formatPaise(entry.grossPurchasePaise)} · Commission ${formatPaise(
            entry.commissionPaise,
          )} · TDS ${formatPaise(entry.tdsPaise)}`,
        })),
        summary: [
          ["Tickets", sumBigInt(rows.map((entry) => entry.netPurchaseQuantity)).toString()],
          ["Gross", formatPaise(sumBigInt(rows.map((entry) => entry.grossPurchasePaise)))],
          ["Net Payable", formatPaise(sumBigInt(rows.map((entry) => entry.netPayablePaise)))],
        ],
      });
    });
}

function buildReturnLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "return";
  const sellerSide = subtype === "seller";
  const parties = ledgerParties(workspace, sellerSide);
  const sellerRows = sellerSide
    ? sellerSalesByParty(parties, [workspace.sales, workspace.draftSales], from, to)
    : undefined;
  return parties.map((party) => {
    const rows = sellerRows
      ? (sellerRows.get(party.id) ?? [])
          .map((sale) => ({
            id: sale.id,
            occurredAt: sale.occurredAt,
            quantity: String(sale.dispatchQuantity),
            returned: String(sale.returnQuantity),
            net: String(sale.netTickets),
            detail: `Morning ${sale.morningReturnQuantity} · Day ${sale.dayReturnQuantity} · Evening ${sale.eveningReturnQuantity}`,
          }))
      : workspace.stockistEntries
          .filter(
            (entry) =>
              entry.partyId === party.id &&
              inDateRange(entry.occurredAt, from, to),
          )
          .map((entry) => ({
            id: entry.id,
            occurredAt: entry.occurredAt,
            quantity: entry.purchaseQuantity,
            returned: entry.totalReturnQuantity,
            net: entry.netPurchaseQuantity,
            detail: `Morning ${entry.morningReturnQuantity} · Day ${entry.dayReturnQuantity} · Evening ${entry.eveningReturnQuantity}`,
          }));
    return simpleDerivedBook({
      id: `return-${subtype}-${party.id}`,
      type,
      subtype,
      accountId: party.id,
      accountKind: "party",
      name: party.name,
      typeLabel: sellerSide ? "Seller Return" : "Stockist Return",
      rows: rows.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt,
        business: `${row.quantity} issued`,
        money: `${row.returned} return`,
        balance: `${row.net} net`,
        detail: row.detail,
      })),
      summary: [
        ["Issued", sumBigInt(rows.map((row) => row.quantity)).toString()],
        ["Return", sumBigInt(rows.map((row) => row.returned)).toString()],
        ["Net", sumBigInt(rows.map((row) => row.net)).toString()],
      ],
    });
  });
}

function stockistTdsNote(entry: { tdsPaise: string; source?: string }, sellerSide: boolean) {
  if (sellerSide) return "";
  if (entry.source === "DAILY") return " · Recorded credit";
  return " · Legacy tax direction requires review";
}

function tdsLedgerSummary(sellerSide: boolean, tax: bigint, recordedCredit: bigint): LedgerBook["summary"] {
  if (sellerSide) return [
    ["TDS Generated", formatPaise(tax)],
    ["Deposited", "Not recorded"],
    ["Outstanding tax", "Not reconciled"],
  ];
  return [
    ["TDS Recorded Credit", formatPaise(recordedCredit)],
    ["Legacy TDS · review", formatPaise(tax - recordedCredit)],
    ["Claimed", "Not recorded"],
    ["Outstanding tax", "Not reconciled"],
  ];
}

function buildCommissionOrTdsLedgerBooks(
  workspace: LotteryWorkspace,
  type: Extract<LedgerBookType, "commission" | "tds">,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const sellerSide = subtype === "seller";
  const parties = ledgerParties(workspace, sellerSide);
  // Seller TDS only considers posted sales; commission also includes working drafts.
  const sellerRows = sellerSide
    ? sellerSalesByParty(parties, type === "tds" ? [workspace.sales] : [workspace.sales, workspace.draftSales], from, to)
    : undefined;
  return parties.map((party) => {
    const entries = sellerRows
      ? sellerRows.get(party.id) ?? []
      : workspace.stockistEntries.filter(
          (entry) =>
            entry.partyId === party.id &&
            inDateRange(entry.occurredAt, from, to),
        );
    const gross = sumBigInt(entries.map((entry) => entry.commissionPaise));
    const tax = sumBigInt(entries.map((entry) => entry.tdsPaise));
    const recordedCredit = sumBigInt(entries.filter((entry) => "source" in entry && entry.source === "DAILY")
      .map((entry) => entry.tdsPaise));
    return simpleDerivedBook({
      id: `${type}-${subtype}-${party.id}`,
      type,
      subtype,
      accountId: party.id,
      accountKind: "party",
      name: party.name,
      typeLabel:
        type === "commission"
          ? sellerSide
            ? "Seller Commission"
            : "Stockist Commission"
          : sellerSide
            ? "Seller TDS Payable"
            : "Stockist TDS · credit / legacy review",
      rows: entries.map((entry) => ({
        id: entry.id,
        occurredAt: entry.occurredAt,
        business:
          type === "commission"
            ? formatPaise(entry.commissionPaise)
            : formatPaise(entry.tdsPaise),
        money:
          type === "commission" ? formatPaise(entry.tdsPaise) : "—",
        balance:
          type === "commission"
            ? formatPaise(
                BigInt(entry.commissionPaise) - BigInt(entry.tdsPaise),
              )
            : formatPaise(entry.tdsPaise),
        detail: `Gross commission ${formatPaise(
          entry.commissionPaise,
        )} · TDS ${formatPaise(entry.tdsPaise)}${stockistTdsNote(entry, sellerSide)}`,
      })),
      summary:
        type === "commission"
          ? [
              ["Gross Commission", formatPaise(gross)],
              ["TDS", formatPaise(tax)],
              ["Net Commission", formatPaise(gross - tax)],
            ]
          : tdsLedgerSummary(sellerSide, tax, recordedCredit),
    });
  });
}

function buildExpenseLedgerBooks(
  workspace: LotteryWorkspace,
  subtype: string,
  from: string,
  to: string,
): LedgerBook[] {
  const type: LedgerBookType = "expense";
  return workspace.expenseProfiles
    .filter((profile) => profile.categoryId === subtype)
    .map((profile) => {
      const allBills = workspace.expenseBills.filter(
        (bill) => bill.profileId === profile.id && throughDate(bill.occurredAt, to),
      );
      const allPayments = workspace.expensePayments.filter(
        (payment) =>
          payment.profileId === profile.id && throughDate(payment.occurredAt, to),
      );
      const opening = lotteryOpening(profile, to);
      const events = [
        ...(opening !== 0n ? [{ id: `opening-${profile.id}`, occurredAt: profile.openingBalanceDate!, business: opening, money: 0n, detail: "Opening balance" }] : []),
        ...allBills.map((bill) => ({
          id: `bill-${bill.id}`,
          occurredAt: bill.occurredAt,
          business: BigInt(bill.amountPaise),
          money: 0n,
          detail: `Bill ${bill.reference}`,
        })),
        ...allPayments.map((payment) => ({
          id: `pay-${payment.id}`,
          occurredAt: payment.occurredAt,
          business: 0n,
          money: BigInt(payment.totalAmountPaise),
          detail: `Cash ${formatPaise(payment.cashPaise)} · Bank ${formatPaise(
            payment.bankPaise,
          )}`,
        })),
      ].sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
      let balance = 0n;
      const transactions: LedgerTxn[] = [];
      for (const event of events) {
        balance += event.business - event.money;
        if (inDateRange(event.occurredAt, from, to)) {
          transactions.push({
            id: event.id,
            occurredAt: event.occurredAt,
            business: formatPaise(event.business),
            money: formatPaise(event.money),
            balance: formatPaise(balance),
            detail: event.detail,
          });
        }
      }
      const periodBills = allBills.filter((bill) =>
        inDateRange(bill.occurredAt, from, to),
      );
      const periodPayments = allPayments.filter((payment) =>
        inDateRange(payment.occurredAt, from, to),
      );
      return {
        id: profile.id,
        category: type,
        subtype,
        accountId: profile.id,
        accountKind: "expense",
        name: expenseProfileLabel(profile, workspace.expenseCategories),
        typeLabel: "Expense Ledger",
        summary: [
          ["Bills", formatPaise(sumBigInt(periodBills.map((bill) => bill.amountPaise)))],
          ["Paid", formatPaise(sumBigInt(periodPayments.map((p) => p.totalAmountPaise)))],
          ["Balance", formatPaise(balance)],
        ],
        transactions,
      };
    });
}

function buildPaymentLedgerBooks(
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

function buildMoneyLedgerBooks(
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

function simpleDerivedBook({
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

function LedgerStatement({
  book,
  bounds,
  onBack,
  ownerDateEdit=false,
  onEdit,
  onOpenDate,
  onOpenTransaction,
}: Readonly<{
  book: LedgerBook;
  bounds: { from: string; to: string };
  onBack?: () => void;
  ownerDateEdit?:boolean;
  onEdit: () => void;
  onOpenDate: (date: string) => void;
  onOpenTransaction: (context: LedgerTransactionContext) => void;
}>) {
  const editable = Boolean(book.accountKind);
  const dateGroups = groupLedgerRowsByDate(
    book.transactions,
    (row) => row.occurredAt,
  );

  return (
    <SectionCard
      title={book.name}
      hint={`${displayDate(bounds.from)} → ${displayDate(bounds.to)} · ${book.typeLabel}`}
    >
      <div className="mb-2 flex flex-wrap justify-between gap-2">
        {onBack ? <Button onClick={onBack}>Back</Button> : <span />}
        {editable && (
          <Button onClick={onEdit}>
            Edit {book.accountKind === "expense" ? "Expense Profile" : "Profile"}
          </Button>
        )}
      </div>

      <section
        aria-label="Ledger period summary"
        className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3"
      >
        {book.summary.slice(-3).map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-emerald-100 bg-linear-to-br from-white via-emerald-50/45 to-orange-50/45 p-3 shadow-xs"
          >
            <p className="text-[7px] font-black uppercase tracking-[0.08em] text-slate-400">
              {label}
            </p>
            <p className="mt-1 text-[11px] font-black text-slate-900">{value}</p>
          </div>
        ))}
      </section>

      <div className="overflow-x-auto rounded-xl border border-slate-100">
        <table className="min-w-[640px] border-collapse text-left text-[9px]">
          <LedgerTransactionHeader category={book.category} subtype={book.subtype} />
          <LedgerDateGroupedBody
            groups={dateGroups}
            colSpan={5}
            onOpenDate={onOpenDate}
            renderRows={(group) =>
              group.rows.map((row) => (
                <LedgerClickableTransactionRow
                  key={row.id}
                  book={book}
                  transaction={row}
                  onOpen={onOpenTransaction}
                  onOpenDate={ownerDateEdit?onOpenDate:undefined}
                />
              ))
            }
          />
        </table>
      </div>
    </SectionCard>
  );
}

function AiPanel({ workspace }: Readonly<{ workspace: LotteryWorkspace }>) {
  const [period, setPeriod] = useState<LedgerPeriod>("today");
  const today = businessDateToday();
  const bounds = periodBounds(period, today, today);
  const { sellerCommission, stockistCommission, profit } =
    periodBusinessMetrics(workspace, bounds.from, bounds.to);
  const {receivables, payables} = lotteryPriorityBalances(workspace, bounds.to);
  const receivable = receivables.reduce(
    (total, row) => total + row.amountPaise,
    0n,
  );
  const payable = payables.reduce(
    (total, row) => total + row.amountPaise,
    0n,
  );
  const commissionDifference = stockistCommission - sellerCommission;
  let health = 100;
  if (receivable > 0n) health -= 8;
  if (payable > 0n) health -= 8;
  if (commissionDifference !== 0n) health -= 15;
  if (profit < 0n) health -= 25;

  return (
    <SectionCard
      title="ORBIS AI · Accounting Health"
      hint="This AI surface is limited to this module's accounting data. It does not answer general questions."
    >
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["today", "Today"],
            ["7d", "7 Days"],
            ["10d", "10 Days"],
            ["month", "Month"],
            ["year", "Year"],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            active={period === value}
            onClick={() => setPeriod(value)}
            className="shrink-0"
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Metric label="Profit" value={formatPaise(profit)} />
        <Metric label="Receivable" value={formatPaise(receivable)} tone="blue" />
        <Metric label="Payable" value={formatPaise(payable)} tone="orange" />
        <Metric label="Health Score" value={`${Math.max(0, health)}/100`} tone="violet" />
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <AiCard
          title="Profit / Loss"
          text={`Selected period result is ${formatPaise(profit)}.`}
        />
        <AiCard
          title="Commission"
          text={
            commissionDifference === 0n
              ? "Gross Seller and Stockist commission are clear."
              : `Mismatch ${formatPaise(
                  commissionDifference < 0n
                    ? -commissionDifference
                    : commissionDifference,
                )}.`
          }
        />
        <AiCard
          title="Receivable"
          text={
            receivable > 0n
              ? `${formatPaise(receivable)} remains to receive.`
              : "No open receivable."
          }
        />
        <AiCard
          title="Payable"
          text={
            payable > 0n
              ? `${formatPaise(payable)} remains to pay.`
              : "No open payable."
          }
        />
      </div>
      <div className="mt-3">
        <InlineNotice>
          Existing verified backend insights remain available:{" "}
          {workspace.insights.map((item) => `${item.skill}: ${item.status}`).join(" · ") ||
            "No insight rows."}
        </InlineNotice>
      </div>
    </SectionCard>
  );
}

function masterParties(
  workspace: LotteryWorkspace | null,
  type: PartyMasterType | "EXPENSE",
) {
  if (!workspace || type === "EXPENSE") return [];
  if (type === "STOCKIST") {
    return workspace.parties.filter(
      (party) =>
        party.partyType === "STOCKIST" ||
        party.partyType === "SERVICE_STOCKIST",
    );
  }
  return workspace.parties.filter((party) => party.partyType === type);
}

function partyMasterLabel(type: PartyMasterType) {
  switch (type) {
    case "SELLER":
      return "Seller";
    case "STOCKIST":
      return "Stockist";
    default:
      return "Customer";
  }
}

function MastersPanel({
  workspace,
  organizationId,
  api,
  working,
  actor,
  createOrganization,
  run,
}: Readonly<{
  workspace: LotteryWorkspace | null;
  organizationId: string;
  api: LotteryAccountingClient;
  working: string | null;
  actor?: string;
  createOrganization: (name: string) => Promise<boolean>;
  run: (
    key: string,
    action: () => Promise<unknown>,
    success: string,
  ) => Promise<boolean>;
}>) {
  const language = useLotteryLanguage();
  const partyLink=useMasterPartyLink(organizationId, actor && workspace ? {actor,companyName:workspace.organization.name} : undefined);
  const {select:selectPartyLink}=partyLink;
  const [organizationName, setOrganizationName] = useState("");
  const [type, setType] = useState<PartyMasterType | "EXPENSE">("SELLER");
  const [selectedPartyId, setSelectedPartyId] = useState("");
  const [partyEditorOpen, setPartyEditorOpen] = useState(false);
  const [partyName, setPartyName] = useState("");
  const [partyEmail, setPartyEmail] = useState("");
  const [partyPhone, setPartyPhone] = useState("");
  const [partyRate, setPartyRate] = useState("");
  const [partyOpening,setPartyOpening]=useState(()=>partyOpeningForm(undefined,businessDateToday()));
  const [expenseCategoryId, setExpenseCategoryId] = useState(
    workspace?.expenseCategories[0]?.id || "",
  );
  const [categoryEditorOpen, setCategoryEditorOpen] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryEditId, setCategoryEditId] = useState("");
  const [expenseProfileId, setExpenseProfileId] = useState("");
  const [expenseEditorOpen, setExpenseEditorOpen] = useState(false);
  const [expenseName, setExpenseName] = useState("");
  const [expenseOpening, setExpenseOpening] = useState(() => partyOpeningForm(undefined, businessDateToday()));
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseNote, setExpenseNote] = useState("");
  const [scheduleEdited,setScheduleEdited]=useState(false);
  const [expenseSchedule,setExpenseSchedule] = useState<ExpenseSchedule>(()=>({kind:"BILL",mode:"ONCE",start:businessDateToday(),amount:"0",changes:[]}));


  const parties = masterParties(workspace, type);
  const profiles =
    workspace?.expenseProfiles.filter(
      (profile) => profile.categoryId === expenseCategoryId,
    ) || [];
  const selectedPartyTypeLabel = type === "EXPENSE" ? "" : partyMasterLabel(type);

  const populatePartyEditor = useCallback((party: LotteryParty) => {
    setPartyOpening(partyOpeningForm(party,businessDateToday()));
    void selectPartyLink(party.id);
    setSelectedPartyId(party.id);
    setPartyName(party.name);
    setPartyEmail(party.email || "");
    setPartyPhone(party.phone || "");
    setPartyRate(
      BigInt(party.ticketRatePaise) > 0n
        ? paiseInput(BigInt(party.ticketRatePaise))
        : "",
    );
    setPartyEditorOpen(true);
  },[selectPartyLink]);

  const populateExpenseEditor = useCallback((profile: LotteryExpenseProfile) => {
    setScheduleEdited(false);
    setExpenseSchedule(profile.schedule ?? {kind:"BILL",mode:profile.scheduleType==="MONTHLY"?"CALENDAR":"ONCE",start:profile.recurringStartsAt?.slice(0,10)??businessDateToday(),amount:profile.usualAmountPaise,changes:[]});
    setExpenseOpening(partyOpeningForm(profile, businessDateToday()));
    setExpenseProfileId(profile.id);
    setExpenseName(profile.name);
    setExpenseAmount(
      BigInt(profile.usualAmountPaise) > 0n
        ? paiseInput(BigInt(profile.usualAmountPaise))
        : "",
    );
    setExpenseNote(profile.note || "");
    setExpenseEditorOpen(true);
  }, []);

  useEffect(() => {
    if (!workspace) return;
    const partyId = sessionStorage.getItem(EDIT_PARTY_STORAGE_KEY);
    if (partyId) {
      sessionStorage.removeItem(EDIT_PARTY_STORAGE_KEY);
      const party = workspace.parties.find((item) => item.id === partyId);
      if (party && new Set(["SELLER", "STOCKIST", "CUSTOMER"]).has(party.partyType)) {
        setType(party.partyType as PartyMasterType);
        populatePartyEditor(party);
      }
    }
    const expenseId = sessionStorage.getItem(EDIT_EXPENSE_STORAGE_KEY);
    if (expenseId) {
      sessionStorage.removeItem(EDIT_EXPENSE_STORAGE_KEY);
      const profile = workspace.expenseProfiles.find((item) => item.id === expenseId);
      if (profile) {
        setType("EXPENSE");
        setExpenseCategoryId(profile.categoryId);
        populateExpenseEditor(profile);
      }
    }
  }, [populateExpenseEditor, populatePartyEditor, workspace]);

  if (!workspace) {
    return (
      <SectionCard title="Create your first accounting workspace">
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (organizationName.trim())
              void createOrganization(organizationName.trim());
          }}
        >
          <input
            aria-label="Business organization name"
            value={organizationName}
            onChange={(event) => setOrganizationName(event.target.value)}
            className={`${CONTROL} flex-1`}
            placeholder="Business name"
          />
          <button className={ACTIVE_BUTTON} type="submit">
            Create
          </button>
        </form>
      </SectionCard>
    );
  }

  const openNewParty = () => {
    void partyLink.select("");
    setPartyOpening(partyOpeningForm(undefined,businessDateToday()));
    setSelectedPartyId("");
    setPartyName("");
    setPartyEmail("");
    setPartyPhone("");
    setPartyRate("");
    setPartyEditorOpen(true);
  };
  const openParty = populatePartyEditor;
  const saveParty = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const opening=openingPayload(partyOpening);
    if(!opening||!partyLink.valid)return;
    let linkSaved=true;
    const ticketRatePaise =
      type === "CUSTOMER" ? "0" : parseAmount(partyRate)?.toString();
    if (!partyName.trim() || (type !== "CUSTOMER" && !ticketRatePaise)) return;
    if (selectedPartyId) {
      const ok = await run(
        "party-profile",
        async () => {
          await api.updatePartyProfile({
            organizationId,
            partyId: selectedPartyId,
            name: partyName.trim(),
            email: partyEmail.trim() || undefined,
            phone: partyPhone.trim() || undefined,
            ticketRatePaise: ticketRatePaise || "0",
            ...opening,
          });
          linkSaved=await partyLink.save(selectedPartyId, partyName.trim());
        },
        "Party profile updated.",
      );
      if (ok&&linkSaved) setPartyEditorOpen(false);
    } else {
      const ok = await run(
        "party",
        async () => {
          const created=await api.createParty({
            organizationId,
            partyType: type,
            name: partyName.trim(),
            email: partyEmail.trim() || undefined,
            phone: partyPhone.trim() || undefined,
            ticketRatePaise: ticketRatePaise || "0",
            ...opening,
          });
          setSelectedPartyId(created.id);
          linkSaved=await partyLink.save(created.id, partyName.trim());
        },
        "New party added.",
      );
      if (ok&&linkSaved) setPartyEditorOpen(false);
    }
  };

  const saveCategory = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!categoryName.trim()) return;
    const ok = categoryEditId
      ? await run(
          "expense-category",
          () =>
            api.updateExpenseCategory(categoryEditId, {
              organizationId,
              name: categoryName.trim(),
            }),
          "Expense category updated.",
        )
      : await run(
          "expense-category",
          () =>
            api.createExpenseCategory({
              organizationId,
              name: categoryName.trim(),
            }),
          "Expense category added.",
        );
    if (ok) {
      setCategoryEditorOpen(false);
      setCategoryEditId("");
      setCategoryName("");
    }
  };

  const openExpense = populateExpenseEditor;
  const saveExpense = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const opening = openingPayload(expenseOpening);
    if (!expenseCategoryId || !expenseName.trim() || !opening) return;
    const previous = workspace?.expenseProfiles.find(profile => profile.id === expenseProfileId);
    if (previous && (BigInt(previous.openingBalancePaise ?? "0") !== BigInt(opening.openingBalancePaise) || (previous.openingBalanceDate && previous.openingBalanceDate !== opening.openingBalanceDate))) {
      if (!window.confirm(inLanguage(language,"এই অ্যাকাউন্টের আগের ব্যালেন্স বদলাবেন?","इस खाते का पुराना शेष बदलें?","Change this account opening balance?")) || !window.confirm(inLanguage(language,"আগের ব্যালেন্সের সংশোধন নিশ্চিত করুন। পুরোনো বিল ও পেমেন্ট থাকবে।","पुराने शेष में सुधार की पुष्टि करें। पुराने बिल और भुगतान सुरक्षित रहेंगे।","Confirm the opening correction; existing bills and payments will be retained."))) return;
    }
    const payload = {
      organizationId,
      categoryId: expenseCategoryId,
      name: expenseName.trim(),
      usualAmountPaise: (parseAmount(expenseAmount) || 0n).toString(),
      scheduleType: expenseSchedule.mode === "ONCE" ? "ONE_TIME" : "MONTHLY",
      ...((previous && !previous.schedule && !scheduleEdited) || expenseSchedule.kind === "BILL" && expenseSchedule.mode === "ONCE" && !(parseAmount(expenseAmount) ?? 0n) ? {} : {schedule:{...expenseSchedule,amount:(parseAmount(expenseAmount)??0n).toString()}}),
      ...opening,
      note: expenseNote.trim() || undefined,
    };
    const ok = expenseProfileId
      ? await run(
          "expense-profile",
          () => api.updateExpenseProfile(expenseProfileId, payload),
          "Expense profile updated.",
        )
      : await run(
          "expense-profile",
          () => api.createExpenseProfile(payload),
          "Expense profile added.",
        );
    if (ok) {
      setExpenseEditorOpen(false);
      setExpenseProfileId("");
      setExpenseName("");
      setExpenseAmount("");
      setExpenseNote("");
    }
  };

  return (
    <div className="space-y-3">
      <SectionCard
        title="Masters"
        hint="Choose one specification. The list stays simple; tap a name to open its editor."
      >
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ["SELLER", "Seller"],
              ["STOCKIST", "Stockist"],
              ["CUSTOMER", "Customer"],
              ["EXPENSE", "Expenses"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              active={type === value}
              className="shrink-0"
              onClick={() => {
                setType(value);
                setPartyEditorOpen(false);
                setExpenseEditorOpen(false);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </SectionCard>

      {type !== "EXPENSE" ? (
        <SectionCard
          title={`${selectedPartyTypeLabel} Profiles`}
        >
          <div className="mb-2 flex justify-end">
            <Button active disabled={Boolean(working)||partyLink.busy} onClick={openNewParty}>
              + Add {selectedPartyTypeLabel}
            </Button>
          </div>
          {partyEditorOpen && (
            <form
              className="mb-3 rounded-2xl border border-emerald-100 bg-linear-to-br from-emerald-50 to-orange-50 p-3"
              onSubmit={(event) => void saveParty(event)}
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="Party name"
                  value={partyName}
                  onChange={(event) => setPartyName(event.target.value)}
                  className={`${CONTROL} col-span-2`}
                  placeholder="Name"
                />
                {type !== "CUSTOMER" && (
                  <input
                    aria-label="Party fixed rate"
                    value={partyRate}
                    onChange={(event) => setPartyRate(event.target.value)}
                    inputMode="decimal"
                    className={CONTROL}
                    placeholder="Fixed rate ₹"
                  />
                )}
                <input
                  aria-label="Party email"
                  type="email"
                  autoComplete="email"
                  value={partyEmail}
                  onChange={(event) => setPartyEmail(event.target.value)}
                  className={CONTROL}
                  placeholder="Email optional"
                />
                <input
                  aria-label="Party phone"
                  type="tel"
                  autoComplete="tel"
                  value={partyPhone}
                  onChange={(event) => setPartyPhone(event.target.value)}
                  className={CONTROL}
                  placeholder="Phone optional"
                />
              </div>
              <LotteryContact onNumber={setPartyPhone}/>
              <PartyOpeningFields value={partyOpening} onChange={setPartyOpening} stockist={type==='STOCKIST'}/>
              <MasterPartyLink link={partyLink} language={language}/>
              <div className="mt-2 flex gap-2">
                <button className={ACTIVE_BUTTON} type="submit" disabled={Boolean(working)||partyLink.busy||!partyLink.valid}>
                  {selectedPartyId ? "Save Changes" : "Save"}
                </button>
                <Button disabled={Boolean(working)||partyLink.busy} onClick={() => setPartyEditorOpen(false)}>Close</Button>
                {api.setPartyActive && workspace.archivedParties !== undefined && selectedPartyId &&
                  <Button disabled={Boolean(working) || partyLink.busy} onClick={async () => {
                    const selected = workspace.parties.find(party => party.id === selectedPartyId);
                    if (selected && await changePartyStatus(api, run, selected, false, language)) setPartyEditorOpen(false);
                  }}>{partyStatusText(language, false)}</Button>}
              </div>
            </form>
          )}
          <div className="divide-y divide-slate-100 border-y border-slate-100">
            {parties.map((party) => (
              <button
                key={party.id}
                type="button"
                disabled={Boolean(working)||partyLink.busy}
                onClick={() => openParty(party)}
                className="flex w-full items-center justify-between gap-3 bg-white px-2 py-3 text-left"
              >
                <span className="text-[10px] font-black">{party.name}</span>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </button>
            ))}
          </div>
        </SectionCard>
      ) : (
        <SectionCard
          title="Expenses"
          hint="Expenses → Category → Profile/Name. Both Category and Profile can be added or edited."
        >
          <div className="rounded-2xl border border-emerald-100 bg-linear-to-br from-emerald-50/60 to-orange-50/60 p-3">
            <p className="text-[7px] font-black uppercase text-slate-500">Top Type</p>
            <p className="mt-1 text-sm font-black">Expenses</p>
            <div className="mt-2 block">
              <span className="text-[8px] font-bold text-slate-500">Category</span>
              <ExpenseCategorySelect
                ariaLabel="Expense master category"
                categories={workspace.expenseCategories}
                value={expenseCategoryId}
                onChange={(value) => {
                  setExpenseCategoryId(value);
                  setExpenseEditorOpen(false);
                }}
              />
            </div>
            <div className="mt-2 flex gap-2">
              <Button
                active
                onClick={() => {
                  setCategoryEditId("");
                  setCategoryName("");
                  setCategoryEditorOpen(true);
                }}
              >
                + Add Category
              </Button>
              <Button
                onClick={() => {
                  const category = workspace.expenseCategories.find(
                    (item) => item.id === expenseCategoryId,
                  );
                  if (!category) return;
                  setCategoryEditId(category.id);
                  setCategoryName(category.name);
                  setCategoryEditorOpen(true);
                }}
              >
                Edit Category
              </Button>
              <Button onClick={()=>{if(!expenseCategoryId)return;if(window.confirm(inLanguage(language,"ক্যাটাগরি সরাবেন?","श्रेणी हटाएँ?","Remove category?"))&&window.confirm(inLanguage(language,"নিশ্চিত করুন। ব্যবহৃত ক্যাটাগরি সরানো হবে না।","पुष्टि करें। उपयोग की गई श्रेणी नहीं हटेगी।","Confirm. Categories with profiles cannot be removed.")))void run("expense-category-delete",()=>api.deleteExpenseCategory(expenseCategoryId,{organizationId}),"Category removed.");}}>× {inLanguage(language,"সরান","हटाएँ","Remove")}</Button>
            </div>
          </div>

          {categoryEditorOpen && (
            <form
              className="mt-3 rounded-2xl border border-emerald-100 bg-white p-3"
              onSubmit={(event) => void saveCategory(event)}
            >
              <input
                aria-label="Expense category name"
                value={categoryName}
                onChange={(event) => setCategoryName(event.target.value)}
                className={CONTROL}
                placeholder="Category name"
              />
              <div className="mt-2 flex gap-2">
                <button className={ACTIVE_BUTTON} type="submit">
                  Save Category
                </button>
                <Button onClick={() => setCategoryEditorOpen(false)}>Close</Button>
              </div>
            </form>
          )}

          <div className="mt-3 flex justify-end">
            <Button
              active
              onClick={() => {
                setExpenseSchedule({kind:"BILL",mode:"ONCE",start:businessDateToday(),amount:"0",changes:[]});
                setExpenseOpening(partyOpeningForm(undefined, businessDateToday()));
                setExpenseProfileId("");
                setExpenseName("");
                setExpenseAmount("");
                          setExpenseNote("");
                setExpenseEditorOpen(true);
              }}
            >
              + Add Profile
            </Button>
          </div>

          {expenseEditorOpen && (
            <form
              className="mt-2 rounded-2xl border border-emerald-100 bg-linear-to-br from-white to-emerald-50/50 p-3"
              onSubmit={(event) => void saveExpense(event)}
            >
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="Expense profile name"
                  value={expenseName}
                  onChange={(event) => setExpenseName(event.target.value)}
                  className={`${CONTROL} col-span-2`}
                  placeholder="e.g. Raju"
                />
                <input
                  aria-label="Expense usual amount"
                  value={expenseAmount}
                  onChange={(event) => setExpenseAmount(event.target.value)}
                  inputMode="decimal"
                  className={CONTROL}
                  placeholder={
                    expenseSchedule.mode !== "ONCE"
                      ? "Monthly amount ₹"
                      : "Usual/default amount ₹"
                  }
                />
                <input
                  aria-label="Expense profile note"
                  value={expenseNote}
                  onChange={(event) => setExpenseNote(event.target.value)}
                  className={CONTROL}
                  placeholder="Note optional"
                />
              </div>
              <ScheduleFields value={expenseSchedule} onChange={value=>{setScheduleEdited(true);setExpenseSchedule(value);}} language={language}/>
              <PartyOpeningFields value={expenseOpening} onChange={setExpenseOpening} stockist={false} expense />
              {expenseProfileId && workspace.expenseProfiles.find(p=>p.id===expenseProfileId)?.schedule && <WorkSwitch disabled={Boolean(working)} value={expenseSchedule} language={language} onChange={(active,date)=>{void (async()=>{try {const profile=workspace.expenseProfiles.find(p=>p.id===expenseProfileId)!;const next=changeWork(expenseSchedule,date,active);if(!window.confirm(inLanguage(language,"কাজের অবস্থা বদলাবেন?","काम की स्थिति बदलें?","Change work status?"))||!window.confirm(inLanguage(language,"নিশ্চিত করুন। আগের হিসাব থাকবে।","पुष्टि करें। पुराना हिसाब रहेगा।","Confirm. Previous accounts will be retained.")))return;const ok=await run("expense-work-status",()=>api.updateExpenseProfile(profile.id,{organizationId,categoryId:profile.categoryId,name:profile.name,usualAmountPaise:profile.usualAmountPaise,scheduleType:profile.scheduleType,schedule:next}),"Saved.");if(ok)setExpenseSchedule(next);} catch {window.alert(inLanguage(language,"তারিখ ও আগের বন্ধ–চালু পরীক্ষা করুন।","तारीख और पिछली स्थिति जाँचें।","Check the date and previous work status."));}})();}}/>}
              <div className="mt-2 flex gap-2">
                <button className={ACTIVE_BUTTON} type="submit">
                  Save Profile
                </button>
                <Button onClick={() => setExpenseEditorOpen(false)}>Close</Button>
              </div>
            </form>
          )}

          <div className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
            {profiles.map((profile) => (
              <button
                key={profile.id}
                type="button"
                onClick={() => openExpense(profile)}
                className="flex w-full items-center justify-between bg-white px-2 py-3 text-left"
              >
                <span className="text-[10px] font-black">{profile.name}</span>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </button>
            ))}
          </div>
        </SectionCard>
      )}


    </div>
  );
}

