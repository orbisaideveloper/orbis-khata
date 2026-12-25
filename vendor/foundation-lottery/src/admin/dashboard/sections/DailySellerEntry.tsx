import { useNativeReceiptWorking, type ReceiptWorkingPort } from "../../../../../../src/lottery/use-native-receipt-working";
import { prepareLegacyPhoneSellerForSave, readSellerRecoveryWorkspace } from "../../../../../../src/lottery/seller-recovery";
import { LotteryEntryToolbar } from "./LotteryEntryToolbar";
import {tdsRateOn} from "../../../../../../src/lottery/organization-rules";
import {useTutorial,TutorialNote} from "../../../../../../src/tutorial";
import {SellerReceipt, blankReceiptDraft, sellerReceiptInput, type SellerReceiptDraft} from '../../../../../../src/lottery/SellerReceipt';
import { accountingBusinessDate, accountingToday } from "../../models/lotteryAccountingBusinessDate";
import { sellerWorkingRecordVoided, sellerVoidForDay } from "../../models/lotteryAccountingLocalProjection";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  FilePenLine,
} from "lucide-react";
import {
  formatPaise,
  formatPercentFromBasisPoints,
  rupeesToPaise,
} from "../../models/lotteryAccountingMoney";
import {
  calculateLotterySeller,
  sumLotterySellerCalculations,
  type LotterySellerCalculation,
} from "../../models/lotteryAccountingSellerCalculation";
import {
  getLotteryAccountingLocalStore,
  accountingSellerWorkingKey,
  type AccountingLocalScope,
  type AccountingLocalSyncState,
  type AccountingSellerWorkingRow,
  type LotteryAccountingLocalStore,
} from "../../models/lotteryAccountingLocalStore";
import type {
  LotteryDraftSale,
  LotteryDailySellerDraftIdentity,
  LotteryParty,
  LotterySale,
  LotteryWorkspace,
} from "../../models/lotteryAccountingTypes";

type DailyViewMode = "table" | "grid";

type DailySellerRow = AccountingSellerWorkingRow;

type SaleLike = LotterySale | LotteryDraftSale;

const CONTROL_CLASS =
  "w-full rounded-lg border border-emerald-100 bg-white px-2 py-2 text-[11px] text-slate-800 outline-hidden focus:border-emerald-500";

const DEVICE_STORAGE_UNAVAILABLE_MESSAGE =
  "Device accounting storage is unavailable. This entry has not been durably saved.";

const METHOD_LABELS = {
  cashPaise: "Cash",
  bankPaise: "Bank",
  upiPaise: "UPI",
  chequePaise: "Cheque",
  pwtPaise: "PWD",
} as const;

function todayInputValue() {
  return accountingToday();
}

function isSameEntryDate(value: string, day: string) {
  return accountingBusinessDate(value) === day;
}

function selectAllInputText(event: React.FocusEvent<HTMLInputElement>) {
  event.currentTarget.select();
}

function rowFromSale(sale: SaleLike): DailySellerRow {
  return {
    saleId: sale.id,
    partyId: sale.partyId,
    reference: sale.reference,
    status: sale.status,
    syncVersion: sale.syncVersion ?? 1,
    dispatchQuantity: String(sale.dispatchQuantity),
    morningReturnQuantity: String(sale.morningReturnQuantity),
    dayReturnQuantity: String(sale.dayReturnQuantity),
    eveningReturnQuantity: String(sale.eveningReturnQuantity),
    commissionRupees: paiseToRupeesInput(sale.commissionPaise),
  };
}

function blankRow(partyId: string): DailySellerRow {
  return {
    partyId,
    dispatchQuantity: "0",
    morningReturnQuantity: "0",
    dayReturnQuantity: "0",
    eveningReturnQuantity: "0",
    commissionRupees: "0",
  };
}

function sellerExpectedVersion(row: DailySellerRow) {
  return row.syncVersion ?? (row.saleId ? 1 : 0);
}

function fallbackSellerSyncOperationId() {
  const id =
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  return `SELLER_ROW_SYNC:FALLBACK:${id}`;
}

function rowIsZero(row: DailySellerRow) {
  return [
    row.dispatchQuantity,
    row.morningReturnQuantity,
    row.dayReturnQuantity,
    row.eveningReturnQuantity,
    row.commissionRupees,
  ].every((value) => !value.trim() || /^0+(?:\.0+)?$/.test(value.trim()));
}

function pendingRowStorageKey(
  organizationId: string,
  partyId: string,
  occurredAt: string,
) {
  return `orbis.khata.lottery.pending-seller-row.${organizationId}.${partyId}.${occurredAt}`;
}

function readPendingRow(
  organizationId: string,
  partyId: string,
  occurredAt: string,
): DailySellerRow | null {
  try {
    const value = window.localStorage.getItem(
      pendingRowStorageKey(organizationId, partyId, occurredAt),
    );
    if (!value) return null;
    const parsed: unknown = JSON.parse(value);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !(
        "dispatchQuantity" in parsed &&
        "morningReturnQuantity" in parsed &&
        "dayReturnQuantity" in parsed &&
        "eveningReturnQuantity" in parsed &&
        "commissionRupees" in parsed
      )
    ) {
      return null;
    }
    const raw = window.localStorage.getItem(pendingRowStorageKey(organizationId, partyId, occurredAt));
    if (raw && window.localStorage.getItem(pendingRowStorageKey(organizationId, partyId, occurredAt) + ":resolved") === raw) return null;
    return parsed as DailySellerRow;
  } catch {
    return null;
  }
}

function storePendingRow(
  organizationId: string,
  partyId: string,
  occurredAt: string,
  row: DailySellerRow,
) {
  try {
    window.localStorage.removeItem(pendingRowStorageKey(organizationId, partyId, occurredAt) + ":resolved");
    window.localStorage.setItem(
      pendingRowStorageKey(organizationId, partyId, occurredAt),
      JSON.stringify(row),
    );
  } catch {
    // Browser storage can be unavailable in private mode; the network save still runs.
  }
}

/** The original fallback is retained; only an exact resolved copy is ignored. */
export function sellerRecoveryFallbackToken(organizationId: string, partyId: string, occurredAt: string) {
  return window.localStorage.getItem(pendingRowStorageKey(organizationId, partyId, occurredAt));
}
export function resolveSellerRecoveryFallback(organizationId: string, partyId: string, occurredAt: string, expected: string | null) {
  const key = pendingRowStorageKey(organizationId, partyId, occurredAt);
  if (window.localStorage.getItem(key) !== expected) throw new Error("RECOVERY_LOCAL_CHANGED");
  if (expected !== null) window.localStorage.setItem(key + ":resolved", expected);
}

export function clearPendingRow(
  organizationId: string,
  partyId: string,
  occurredAt: string,
) {
  try {
    window.localStorage.removeItem(
      pendingRowStorageKey(organizationId, partyId, occurredAt),
    );
  } catch {
    // Nothing further is required when the browser has already discarded storage.
  }
}

function paiseToRupeesInput(value: string) {
  const paise = BigInt(value);
  return `${paise / 100n}.${(paise % 100n).toString().padStart(2, "0")}`;
}

function calculateRow(
  row: DailySellerRow,
  party: LotteryParty,
  tdsRateBps: number,
): LotterySellerCalculation {
  return calculateLotterySeller({
    dispatchQuantity: row.dispatchQuantity,
    morningReturnQuantity: row.morningReturnQuantity,
    dayReturnQuantity: row.dayReturnQuantity,
    eveningReturnQuantity: row.eveningReturnQuantity,
    ticketRatePaise: party.ticketRatePaise || "0",
    commissionPaise: rupeesToPaise(row.commissionRupees) || "0",
    tdsRateBps,
  });
}

function sumValues(values: Iterable<bigint>) {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

function dateCaption(value: string) {
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

function buildRows({
  parties,
  sales,
  drafts,
  selectedDate,
}: {
  parties: LotteryParty[];
  sales: Array<LotterySale | LotteryDraftSale>;
  drafts: LotteryDraftSale[];
  selectedDate: string;
}) {
  return Object.fromEntries(
    parties.map((party) => {
      const draft = drafts.find(
        (sale) =>
          sale.partyId === party.id &&
          isSameEntryDate(sale.occurredAt, selectedDate),
      );
      const posted = sales.find(
        (sale) =>
          sale.partyId === party.id &&
          isSameEntryDate(sale.occurredAt, selectedDate),
      );
      return [
        party.id,
        draft
          ? rowFromSale(draft)
          : posted
            ? rowFromSale(posted)
            : blankRow(party.id),
      ];
    }),
  ) as Record<string, DailySellerRow>;
}

function ActionButton({
  children,
  disabled,
  onClick,
  tone = "plain",
}: Readonly<{
  children: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
  tone?: "plain" | "save" | "danger";
}>) {
  const classes = {
    plain:
      "border border-slate-200 bg-white text-slate-700 hover:border-emerald-200",
    save: "border border-emerald-600 bg-emerald-600 text-white",
    danger: "border border-orange-200 bg-orange-50 text-orange-800",
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg px-2 text-[9px] font-bold disabled:cursor-not-allowed disabled:opacity-50 ${classes[tone]}`}
    >
      {children}
    </button>
  );
}

function DailyTotals({
  title,
  calculations,
  payments,
  organization,
}: Readonly<{
  organization:LotteryWorkspace['organization'];
  title: string;
  calculations: LotterySellerCalculation[];
  payments: LotteryWorkspace["payments"];
}>) {
  const totals = useMemo(() => {
    const sellerTotals = sumLotterySellerCalculations(calculations);
    const methodTotals = Object.fromEntries(
      Object.keys(METHOD_LABELS).map((key) => [key, 0n]),
    ) as Record<keyof typeof METHOD_LABELS, bigint>;
    for (const payment of payments) {
      if (payment.direction !== "RECEIPT") continue;
      for (const key of Object.keys(METHOD_LABELS) as Array<
        keyof typeof METHOD_LABELS
      >) {
        methodTotals[key] += BigInt(payment.methodSplit[key] || "0");
      }
    }
    return {
      ...sellerTotals,
      paymentTotal: sumValues(
        payments
          .filter((payment) => payment.direction === "RECEIPT")
          .map((payment) => BigInt(payment.totalAmountPaise)),
      ),
      methodTotals,
    };
  }, [calculations, payments]);
  const items = [
    ["Dispatch", totals.dispatch.toString()],
    ["Morning return", totals.morningReturn.toString()],
    ["Day return", totals.dayReturn.toString()],
    ["Evening return", totals.eveningReturn.toString()],
    ["Total return", totals.totalReturn.toString()],
    ["Net sale", totals.netSale.toString()],
    ["Net amount", formatPaise(totals.grossAmountPaise)],
    ["Party payable", formatPaise(totals.partyPayablePaise)],
    ["Payment received", formatPaise(totals.paymentTotal)],
    ...Object.entries(METHOD_LABELS).filter(([key])=>key!=="upiPaise"&&key!=="chequePaise"||key==="upiPaise"&&organization.paymentOptions?.upi||key==="chequePaise"&&organization.paymentOptions?.cheque).map(([key, label]) => [
      label,
      formatPaise(totals.methodTotals[key as keyof typeof METHOD_LABELS]+(key==="bankPaise"?(!organization.paymentOptions?.upi?totals.methodTotals.upiPaise:0n)+(!organization.paymentOptions?.cheque?totals.methodTotals.chequePaise:0n):0n)),
    ]),
  ];
  return (
    <section className="rounded-2xl border border-emerald-100 bg-white p-3 shadow-xs">
      <h5 className="text-xs font-black text-slate-900">{title}</h5>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {items.map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-emerald-100 bg-emerald-50/45 p-2"
          >
            <p className="text-[8px] font-bold uppercase tracking-wide text-slate-500">
              {label}
            </p>
            <p className="mt-1 text-[11px] font-black text-slate-900">
              {value}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

export interface DailySellerEntryProps {
  recoveryEpoch?: number;
  organizationId: string;
  workspace: LotteryWorkspace;
  onSavePayment?: (payload:Record<string,unknown>, deferWorkspaceRefresh?: boolean)=>Promise<void>;
  onFinalize?: (payload: Record<string, unknown>, deferWorkspaceRefresh?: boolean) => Promise<Omit<LotteryDailySellerDraftIdentity, "status"> & {status:"POSTED"}>;
  onSaveBillAndReceipt?: DailySellerEntryProps["onFinalize"];
  onRefreshAfterTable?: () => Promise<boolean>;
  allowDeviceFinalize?: boolean;
  receiptWorkingPort?: ReceiptWorkingPort;
  onSaveDraft: (
    payload: Record<string, unknown>,
  ) => Promise<LotteryDailySellerDraftIdentity | null>;
  onUpdateDraft: (
    saleId: string,
    payload: Record<string, unknown>,
  ) => Promise<LotteryDailySellerDraftIdentity | null>;
  onDeleteDraft: (saleId: string) => Promise<boolean>;
  onVoidSeller?: (saleId: string) => Promise<boolean>;
  onCorrectPosted: (
    saleId: string,
  ) => Promise<LotteryDailySellerDraftIdentity | null>;
  onUpdateTdsRate: (tdsRateBps: number) => Promise<boolean>;
  onRegisterFlush?: (
    flush: (() => Promise<boolean>) | null,
  ) => void;
  localScope?: Omit<AccountingLocalScope, "organizationId">;
  localStore?: LotteryAccountingLocalStore | null;
  onLocalRowStateChange?: (
    occurredAt: string,
    row: AccountingSellerWorkingRow,
    syncState: AccountingLocalSyncState,
  ) => void;
  onLocalRowRemoved?: (partyId: string, occurredAt: string) => void;
  editRequest?: { partyId: string; occurredAt: string; token: number; saleId?: string } | null;
}

export function DailySellerEntry({
  recoveryEpoch = 0,
  organizationId,
  workspace,
  onSaveDraft,
  onSavePayment,
  onFinalize,
  onSaveBillAndReceipt,
  onRefreshAfterTable,
  allowDeviceFinalize,
  receiptWorkingPort,
  onUpdateDraft,
  onDeleteDraft,
  onVoidSeller,
  onCorrectPosted,
  onRegisterFlush,
  localScope = { ownerKind: "ADMIN_REAL", ownerId: "admin-current" },
  localStore = getLotteryAccountingLocalStore(),
  onLocalRowStateChange,
  onLocalRowRemoved,
  editRequest,
}: Readonly<DailySellerEntryProps>) {
  const [viewMode, setViewMode] = useState<DailyViewMode>("grid");
  const [selectedDate, setSelectedDate] = useState(todayInputValue());
  const [selectedPartyId, setSelectedPartyId] = useState("");
  const tutorial=useTutorial();
  const globalTdsRateBps = tdsRateOn(workspace.organization,selectedDate);
  const sellers = useMemo(
    () => workspace.parties.filter((party) => party.partyType === "SELLER"),
    [workspace.parties],
  );
  const [rows, setRows] = useState<Record<string, DailySellerRow>>({});
  const accountingScope = useMemo<AccountingLocalScope>(
    () => ({ ...localScope, organizationId }),
    [localScope.ownerId, localScope.ownerKind, organizationId],
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const [savingPartyIds, setSavingPartyIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [autosaveVersion, setAutosaveVersion] = useState(0);
  const [batchSaving, setBatchSaving] = useState(false);
  const [receiptDrafts, setReceiptDrafts] = useState<Record<string, SellerReceiptDraft>>({});
  const receiptKey = (partyId: string, day: string) => accountingSellerWorkingKey(accountingScope, partyId, day);
  const unifiedReceipts = Boolean(onFinalize && onSavePayment && (onSaveBillAndReceipt || allowDeviceFinalize));
  const nativeReceipts=useNativeReceiptWorking(accountingScope.ownerId,organizationId,selectedDate,
    Boolean(allowDeviceFinalize && accountingScope.ownerKind==="PUBLIC_USER"),sellers.map(party=>party.id),receiptWorkingPort);
  const getReceiptDraft=(partyId:string,day:string)=>nativeReceipts.enabled
    ? nativeReceipts.get(partyId) : receiptDrafts[receiptKey(partyId,day)];
  const clearReceipt = (partyId: string, day: string) => {
    if(nativeReceipts.enabled) nativeReceipts.clear(partyId);
    else setReceiptDrafts(drafts=>{const next={...drafts};delete next[receiptKey(partyId,day)];return next;});
  };
  const [tableSaveSummary, setTableSaveSummary] = useState<string | null>(null);
  const batchSavingRef = useRef(false);
  const recoveryWritesRef = useRef(new Map<string, Promise<void>>());
  const explicitPosting = Boolean(onFinalize);
  const rowsRef = useRef(rows);
  const workspaceRef = useRef(workspace);
  const sellersRef = useRef(sellers);
  const currentDateRef = useRef(selectedDate);
  const viewGenerationRef = useRef(0);
  const dirtyPartyIdsRef = useRef(new Set<string>());
  const explicitlyEditedRowsRef = useRef(new Set<string>());
  const rowVersionsRef = useRef(new Map<string, number>());
  const acknowledgedRowsRef = useRef(new Map<string, DailySellerRow>());
  const savingPartyIdsRef = useRef(new Set<string>());
  const actionsRef = useRef({
    onSaveDraft,
    onUpdateDraft,
    onDeleteDraft,
    onVoidSeller,
    onCorrectPosted,
  });
  const sellerKey = sellers
    .map((party) => `${party.id}:${party.name}:${party.ticketRatePaise}`)
    .join("|");

  rowsRef.current = rows;
  workspaceRef.current = workspace;
  sellersRef.current = sellers;
  currentDateRef.current = selectedDate;
  actionsRef.current = {
    onSaveDraft,
    onUpdateDraft,
    onDeleteDraft,
    onVoidSeller,
    onCorrectPosted,
  };


  useEffect(() => {
    let cancelled = false;
    viewGenerationRef.current += 1;
    explicitlyEditedRowsRef.current.clear();
    acknowledgedRowsRef.current.clear();
    setTableSaveSummary(null);
    const currentWorkspace = workspaceRef.current;
    const nextRows = buildRows({
      parties: sellersRef.current,
      sales: currentWorkspace.sales,
      drafts: currentWorkspace.draftSales,
      selectedDate,
    });
    const editSale = editRequest?.saleId && currentWorkspace.sales.find(
      sale => sale.id === editRequest.saleId && sale.partyId === editRequest.partyId &&
        isSameEntryDate(sale.occurredAt, selectedDate),
    );
    if (editSale) nextRows[editSale.partyId] = rowFromSale(editSale);
    const legacyRecoveredPartyIds = sellersRef.current.flatMap((party) => {
      const pending = readPendingRow(organizationId, party.id, selectedDate);
      if (!pending || (editSale && editSale.partyId === party.id && pending.saleId !== editSale.id)) return [];
      if (sellerWorkingRecordVoided(currentWorkspace, { partyId: party.id, occurredAt: selectedDate,
        row: pending, updatedAt: 0 })) {
        clearPendingRow(organizationId, party.id, selectedDate);
        return [];
      }
      nextRows[party.id] = { ...nextRows[party.id], ...pending, partyId: party.id };
      return [party.id];
    });
    setRows(nextRows);
    dirtyPartyIdsRef.current = new Set(legacyRecoveredPartyIds);
    rowVersionsRef.current = new Map(
      legacyRecoveredPartyIds.map((partyId) => [partyId, 1]),
    );
    if (legacyRecoveredPartyIds.length) {
      setAutosaveVersion((current) => current + 1);
    }

    if (localStore) {
      void localStore
        .loadSellerRows(accountingScope, selectedDate)
        .then((records) => {
          if (cancelled || currentDateRef.current !== selectedDate) return;
          const recoveredRecords = records.filter(
            (record) =>
              !sellerWorkingRecordVoided(currentWorkspace, record) &&
              record.syncState !== "SYNCED" &&
              (!editSale || record.partyId !== editSale.partyId || record.row.saleId === editSale.id) &&
              (rowVersionsRef.current.get(record.partyId) || 0) <= 1,
          );
          if (recoveredRecords.length) {
            const shouldRetryCloud =
              currentWorkspace.organization.userLedgerStorage === "CLOUD";
            for (const record of recoveredRecords) {
              // Recovered native entries remain visible and eligible for one intentional Save.
              const recoveredDraft=currentWorkspace.draftSales.find(sale=>sale.id===record.row.saleId&&sale.partyId===record.partyId&&
                isSameEntryDate(sale.occurredAt,selectedDate)&&sale.syncVersion===record.row.syncVersion);
              if (explicitPosting && allowDeviceFinalize && !record.row.replacesVoidId && !rowIsZero(record.row) &&
                  (!record.row.saleId||(record.row.status==="DRAFT"&&recoveredDraft))) explicitlyEditedRowsRef.current.add(record.partyId);
              if (shouldRetryCloud && !explicitPosting && record.syncState !== "LOCAL_SAVED") {
                dirtyPartyIdsRef.current.add(record.partyId);
              }
              rowVersionsRef.current.set(
                record.partyId,
                Math.max(rowVersionsRef.current.get(record.partyId) || 0, 1),
              );
            }
            setRows((current) => {
              const recovered = { ...current };
              for (const record of recoveredRecords) {
                recovered[record.partyId] = {
                  // A pending cloud row owns its command shape: an absent saleId
                  // is a create, even if its accepted draft is now in the workspace.
                  ...(shouldRetryCloud && record.syncState !== "LOCAL_SAVED"
                    ? {}
                    : recovered[record.partyId]),
                  ...record.row,
                  partyId: record.partyId,
                };
              }
              return recovered;
            });
            if (!explicitPosting && shouldRetryCloud && dirtyPartyIdsRef.current.size) {
              setAutosaveVersion((current) => current + 1);
            }
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLocalError(
              "Device accounting storage could not be read; browser recovery fallback remains available.",
            );
          }
        });
    }

    return () => {
      cancelled = true;
      viewGenerationRef.current += 1;
    };
  }, [accountingScope, localStore, organizationId, selectedDate, sellerKey, recoveryEpoch, editRequest, explicitPosting, allowDeviceFinalize]);

  useEffect(() => {
    if (!selectedPartyId && sellers[0]) setSelectedPartyId(sellers[0].id);
  }, [selectedPartyId, sellerKey, sellers]);

  useEffect(() => {
    if (!editRequest) return;
    setSelectedDate(accountingBusinessDate(editRequest.occurredAt));
    setSelectedPartyId(editRequest.partyId);
  }, [editRequest]);

  const sellerCalculations = useMemo(() => {
    if (explicitPosting) {
      return workspace.sales
        .filter(sale => sale.status === "POSTED" && isSameEntryDate(sale.occurredAt, selectedDate))
        .map(sale => ({
          dispatch: BigInt(sale.dispatchQuantity),
          morningReturn: BigInt(sale.morningReturnQuantity),
          dayReturn: BigInt(sale.dayReturnQuantity),
          eveningReturn: BigInt(sale.eveningReturnQuantity),
          totalReturn: BigInt(sale.returnQuantity ?? 0),
          netSale: BigInt(sale.netTickets ?? 0),
          grossAmountPaise: BigInt(sale.grossSalesPaise ?? 0),
          commissionPaise: BigInt(sale.commissionPaise ?? 0),
          tdsPaise: BigInt(sale.tdsPaise ?? 0),
          partyPayablePaise: BigInt(sale.netPayablePaise ?? 0),
          hasInvalidReturn: false,
          hasInvalidCommission: false,
        }));
    }
    return sellers.map(party => calculateRow(rows[party.id] || blankRow(party.id), party, globalTdsRateBps));
  }, [explicitPosting, globalTdsRateBps, rows, selectedDate, sellers, workspace.sales]);

  const dailyPayments = useMemo(() => {
    const sellerIds = new Set([...workspace.parties, ...(workspace.archivedParties ?? [])]
      .filter(party => party.partyType === "SELLER").map(party => party.id));
    return workspace.payments.filter(payment =>
      isSameEntryDate(payment.occurredAt, selectedDate) && (!explicitPosting || sellerIds.has(payment.partyId)));
  }, [explicitPosting, selectedDate, workspace.archivedParties, workspace.parties, workspace.payments]);

  const updateRow = (
    partyId: string,
    field: keyof DailySellerRow,
    value: string,
  ) => {
    if (explicitPosting && (batchSavingRef.current || savingPartyIdsRef.current.has(partyId))) return;
    setTableSaveSummary(null);
    const nextRow = {
      ...(rowsRef.current[partyId] || blankRow(partyId)),
      [field]: value,
      ...(sellerVoidForDay(workspaceRef.current, partyId, selectedDate)
        ? { replacesVoidId: sellerVoidForDay(workspaceRef.current, partyId, selectedDate)?.entityId } : {}),
    };
    explicitlyEditedRowsRef.current.add(partyId);
    acknowledgedRowsRef.current.delete(partyId);
    storePendingRow(organizationId, partyId, selectedDate, nextRow);
    onLocalRowStateChange?.(selectedDate, nextRow, "PENDING");
    if (localStore) {
      // Explicit posting keeps edits in recovery storage only. Do not create a cloud draft/outbox on typing.
      const recoverOnly = explicitPosting || workspace.organization.userLedgerStorage === "DEVICE";
      const key = JSON.stringify([accountingScope.ownerKind, accountingScope.ownerId, organizationId, selectedDate, partyId]);
      const mode = explicitPosting ? "RECOVERY_ONLY" : workspace.organization.userLedgerStorage;
      const stageWrite = () => localStore.stageSellerRow(accountingScope, selectedDate, nextRow, mode);
      const pendingStage = recoveryWritesRef.current.get(key);
      const stage = pendingStage ? pendingStage.then(stageWrite) : stageWrite();
      const observed = stage
        .then(() => {
          if (recoverOnly) {
            if (recoveryWritesRef.current.get(key) !== observed) return;
            clearPendingRow(organizationId, partyId, selectedDate);
            onLocalRowStateChange?.(selectedDate, nextRow, "LOCAL_SAVED");
          }
        })
        .catch((cause: unknown) => {
          onLocalRowStateChange?.(selectedDate, nextRow, "ERROR");
          if (cause instanceof Error && cause.message === "SELLER_LEGACY_RECOVERY_REQUIRED") {
            setLocalError("An older unsent save needs review. Open Sync details before saving this seller.");
          } else {
            setLocalError(workspace.organization.userLedgerStorage === "DEVICE"
              ? DEVICE_STORAGE_UNAVAILABLE_MESSAGE
              : "Device accounting storage could not be written; browser recovery fallback remains available.");
          }
        });
      recoveryWritesRef.current.set(key, observed);
      void observed.then(() => {
        if (recoveryWritesRef.current.get(key) === observed) recoveryWritesRef.current.delete(key);
      });
    } else if (workspace.organization.userLedgerStorage === "DEVICE") {
      onLocalRowStateChange?.(selectedDate, nextRow, "ERROR");
      setLocalError(
        DEVICE_STORAGE_UNAVAILABLE_MESSAGE,
      );
    }
    setRows((current) => ({
      ...current,
      [partyId]: nextRow,
    }));
    dirtyPartyIdsRef.current.add(partyId);
    rowVersionsRef.current.set(
      partyId,
      (rowVersionsRef.current.get(partyId) || 0) + 1,
    );
    setAutosaveVersion((current) => current + 1);
  };

  const entryPayload = (party: LotteryParty, row: DailySellerRow) => {
    const calculation = calculateRow(
      row,
      party,
      globalTdsRateBps,
    );
    if (!/^\d+$/.test(row.dispatchQuantity) || calculation.dispatch === 0n) {
      throw new Error("Enter a dispatch quantity before saving this seller.");
    }
    if (
      !/^\d+$/.test(row.morningReturnQuantity) ||
      !/^\d+$/.test(row.dayReturnQuantity) ||
      !/^\d+$/.test(row.eveningReturnQuantity) ||
      calculation.hasInvalidReturn
    ) {
      throw new Error(
        "Morning, day and evening returns must be whole numbers within dispatch.",
      );
    }
    const commissionPaise = rupeesToPaise(row.commissionRupees);
    if (
      !commissionPaise ||
      row.commissionRupees.trim() === "" ||
      calculation.hasInvalidCommission
    ) {
      throw new Error(
        "Enter a valid non-negative commission amount.",
      );
    }
    if (BigInt(party.ticketRatePaise || "0") <= 0n) {
      throw new Error(`Set the fixed rate profile for ${party.name} first.`);
    }
    return {
      organizationId,
      partyId: party.id,
      periodId: null,
      occurredAt: selectedDate,
      dispatchQuantity: row.dispatchQuantity,
      morningReturnQuantity: row.morningReturnQuantity,
      dayReturnQuantity: row.dayReturnQuantity,
      eveningReturnQuantity: row.eveningReturnQuantity,
      commissionPaise,
    };
  };

  const setPartySaving = (partyId: string, saving: boolean) => {
    if (saving) {
      savingPartyIdsRef.current.add(partyId);
    } else {
      savingPartyIdsRef.current.delete(partyId);
    }
    setSavingPartyIds(new Set(savingPartyIdsRef.current));
  };

  const deleteZeroSellerRow = async (
    row: DailySellerRow,
    actions: typeof actionsRef.current,
  ) => {
    if (!row.saleId) return true;
    if (!window.confirm("Delete this saved seller entry?") || !window.confirm("Final confirmation: delete this entry and its linked effects?")) {
      dirtyPartyIdsRef.current.delete(row.partyId);
      setLocalError("Deletion cancelled. The saved transaction remains in the ledger.");
      return false;
    }
    if (actions.onVoidSeller) return actions.onVoidSeller(row.saleId);
    if (row.status !== "POSTED") {
      return actions.onDeleteDraft(row.saleId);
    }
    const replacement = await actions.onCorrectPosted(row.saleId);
    return Boolean(replacement && (await actions.onDeleteDraft(replacement.id)));
  };

  const saveSellerRow = async (
    party: LotteryParty,
    row: DailySellerRow,
    actions: typeof actionsRef.current,
    sync: { operationId: string; expectedVersion: number },
  ) => {
    const payload = {
      ...entryPayload(party, row),
      operationId: sync.operationId,
      expectedVersion: sync.expectedVersion,
      ...(row.replacesVoidId ? { replacesVoidId: row.replacesVoidId } : {}),
    };
    if (!row.saleId) return actions.onSaveDraft(payload);
    if (row.status !== "POSTED") {
      return actions.onUpdateDraft(row.saleId, payload);
    }
    const replacement = await actions.onCorrectPosted(row.saleId);
    return replacement
      ? actions.onUpdateDraft(replacement.id, {
          ...payload,
          expectedVersion: replacement.syncVersion ?? 1,
        })
      : null;
  };

  const finishSavingRow = async (
    partyId: string,
    entryDate: string,
    versionAtStart: number,
    operationId: string,
    saved: LotteryDailySellerDraftIdentity | null,
    generationAtStart: number,
  ) => {
    const isCurrentView = () => viewGenerationRef.current === generationAtStart && currentDateRef.current === entryDate;
    const isCurrentRow = () => isCurrentView() && (rowVersionsRef.current.get(partyId) || 0) === versionAtStart;
    if (!saved) return;

    const currentRow = rowsRef.current[partyId] || blankRow(partyId);
    const acknowledgedVersion =
      saved.syncVersion ?? sellerExpectedVersion(currentRow) + 1;
    const acknowledgedRow: DailySellerRow = {
      ...currentRow,
      saleId: saved.id,
      reference: saved.reference,
      status: "DRAFT",
      syncVersion: acknowledgedVersion,
    };
    if (isCurrentView()) {
      setRows((current) => ({
        ...current,
        [partyId]: {
          ...(current[partyId] || blankRow(partyId)),
          saleId: saved.id,
          reference: saved.reference,
          status: "DRAFT",
          syncVersion: acknowledgedVersion,
        },
      }));
    }

    try {
      if (localStore?.acknowledgeSellerSync) {
        await localStore.acknowledgeSellerSync(
          accountingScope,
          entryDate,
          partyId,
          operationId,
          { ...saved, syncVersion: acknowledgedVersion },
        );
      } else if (isCurrentRow() && localStore) {
        await localStore.markSellerRowSynced(
          accountingScope,
          entryDate,
          acknowledgedRow,
        );
      }
    } catch {
      if (!isCurrentRow()) return;
      dirtyPartyIdsRef.current.add(partyId);
      onLocalRowStateChange?.(entryDate, acknowledgedRow, "ERROR");
      setLocalError(
        "Server save was acknowledged, but the local sync acknowledgement could not be stored. It will retry safely.",
      );
      setAutosaveVersion((current) => current + 1);
      return;
    }

    if (!isCurrentRow()) return;

    onLocalRowStateChange?.(entryDate, acknowledgedRow, "SYNCED");
    clearPendingRow(organizationId, partyId, entryDate);
    dirtyPartyIdsRef.current.delete(partyId);
  };

  const finishDeletingRow = (
    partyId: string,
    entryDate: string,
    versionAtStart: number,
    deleted: boolean,
  ) => {
    const isCurrentRow =
      currentDateRef.current === entryDate &&
      (rowVersionsRef.current.get(partyId) || 0) === versionAtStart;
    if (!deleted || !isCurrentRow) return;
    setRows((current) => ({
      ...current,
      [partyId]: blankRow(partyId),
    }));
    onLocalRowRemoved?.(partyId, entryDate);
    if (localStore) {
      void localStore
        .removeSellerRow(accountingScope, partyId, entryDate)
        .catch(() => undefined);
    }
    clearPendingRow(organizationId, partyId, entryDate);
    dirtyPartyIdsRef.current.delete(partyId);
  };

  const handlePersistRowError = (
    error: unknown,
    partyId: string,
    row: DailySellerRow,
    entryDate: string,
    versionAtStart: number,
    showValidation: boolean,
  ) => {
    const isCurrentRow =
      currentDateRef.current === entryDate &&
      (rowVersionsRef.current.get(partyId) || 0) === versionAtStart;
    if (isCurrentRow) {
      onLocalRowStateChange?.(entryDate, row, "ERROR");
      dirtyPartyIdsRef.current.delete(partyId);
      if (localStore?.markSellerRowSyncError) {
        const message =
          error instanceof Error ? error.message : "Entry could not be saved.";
        void localStore
          .markSellerRowSyncError(
            accountingScope,
            entryDate,
            row,
            message,
          )
          .catch(() => undefined);
      }
    }
    if (showValidation) {
      setLocalError(
        error instanceof Error ? error.message : "Entry could not be saved.",
      );
    }
  };

  const persistDeviceSellerRow = async (
    partyId: string,
    entryDate: string,
    row: DailySellerRow,
  ) => {
    if (!localStore) {
      dirtyPartyIdsRef.current.delete(partyId);
      onLocalRowStateChange?.(entryDate, row, "ERROR");
      setLocalError(DEVICE_STORAGE_UNAVAILABLE_MESSAGE);
      return false;
    }
    setPartySaving(partyId, true);
    try {
      await localStore.stageSellerRow(
        accountingScope,
        entryDate,
        row,
        "DEVICE",
      );
      clearPendingRow(organizationId, partyId, entryDate);
      dirtyPartyIdsRef.current.delete(partyId);
      onLocalRowStateChange?.(entryDate, row, "LOCAL_SAVED");
      return true;
    } catch {
      dirtyPartyIdsRef.current.delete(partyId);
      onLocalRowStateChange?.(entryDate, row, "ERROR");
      setLocalError(DEVICE_STORAGE_UNAVAILABLE_MESSAGE);
      return false;
    } finally {
      setPartySaving(partyId, false);
    }
  };

  const persistCloudSellerRow = async (
    partyId: string,
    entryDate: string,
    versionAtStart: number,
    party: LotteryParty,
    row: DailySellerRow,
    showValidation: boolean,
  ) => {
    const generationAtStart = viewGenerationRef.current;
    setPartySaving(partyId, true);
    try {
      const actions = actionsRef.current;
      let durableOperation = null;
      if (localStore?.getSellerSyncOperation) {
        try {
          durableOperation = await localStore.getSellerSyncOperation(
            accountingScope,
            entryDate,
            partyId,
          );
        } catch {
          // Browser recovery remains available; a fresh operation still receives
          // optimistic version protection on the server.
        }
      }
      const sync = {
        operationId:
          durableOperation?.operationId ?? fallbackSellerSyncOperationId(),
        expectedVersion:
          durableOperation?.expectedVersion ?? sellerExpectedVersion(row),
      };
      onLocalRowStateChange?.(entryDate, row, "SYNCING");
      if (localStore?.markSellerRowSyncing) {
        void localStore
          .markSellerRowSyncing(accountingScope, entryDate, row)
          .catch(() => undefined);
      }
      if (rowIsZero(row)) {
        const deleted = await deleteZeroSellerRow(row, actions);
        finishDeletingRow(partyId, entryDate, versionAtStart, deleted);
        return deleted;
      }
      const saved = await saveSellerRow(party, row, actions, sync);
      if (!saved) {
        if(showValidation)setLocalError("The seller entry could not be saved. Please try again.");
        return false;
      }
      await finishSavingRow(
        partyId,
        entryDate,
        versionAtStart,
        sync.operationId,
        saved,
        generationAtStart,
      );
      return true;
    } catch (error) {
      handlePersistRowError(
        error,
        partyId,
        row,
        entryDate,
        versionAtStart,
        showValidation,
      );
      return false;
    } finally {
      setPartySaving(partyId, false);
      if (dirtyPartyIdsRef.current.has(partyId)) {
        setAutosaveVersion((current) => current + 1);
      }
    }
  };

  const persistRow = async (partyId: string, showValidation: boolean) => {
    if (savingPartyIdsRef.current.has(partyId)) return false;
    const party = sellersRef.current.find((item) => item.id === partyId);
    const row = rowsRef.current[partyId];
    if (!party || !row) return false;
    const entryDate = currentDateRef.current;
    const saved = [...workspaceRef.current.draftSales, ...workspaceRef.current.sales]
      .find(sale => sale.id === row.saleId && sale.partyId === partyId && isSameEntryDate(sale.occurredAt, entryDate));
    if (!dirtyPartyIdsRef.current.has(partyId) && saved &&
        JSON.stringify(rowFromSale(saved)) === JSON.stringify(row)) return true;
    const versionAtStart = rowVersionsRef.current.get(partyId) || 0;
    const identity = [...workspaceRef.current.draftSales, ...workspaceRef.current.sales].find(sale => sale.id === row.saleId);
    if (identity && (identity.partyId !== partyId || !isSameEntryDate(identity.occurredAt, entryDate))) {
      handlePersistRowError(new Error("SELLER_DRAFT_IDENTITY_MISMATCH"), partyId, row, entryDate, versionAtStart, showValidation);
      return false;
    }
    const storageMode = workspaceRef.current.organization.userLedgerStorage;
    if (explicitPosting && (storageMode !== "DEVICE" || allowDeviceFinalize)) {
      // An explicit Save owns all posting. Flush can wait for recovery, never publish a working row.
      await recoveryWritesRef.current.get(JSON.stringify([accountingScope.ownerKind, accountingScope.ownerId, organizationId, entryDate, partyId]));
      dirtyPartyIdsRef.current.delete(partyId);
      return true;
    }

    if (storageMode === "DEVICE") {
      return persistDeviceSellerRow(partyId, entryDate, row);
    }
    return persistCloudSellerRow(
      partyId,
      entryDate,
      versionAtStart,
      party,
      row,
      showValidation,
    );
  };

  const receiptFlushRef=useRef(nativeReceipts.flush);
  receiptFlushRef.current=nativeReceipts.flush;
  const persistRowRef = useRef(persistRow);
  persistRowRef.current = persistRow;

  useEffect(() => {
    if (!onRegisterFlush) return undefined;
    const flushDirtyRows = async () => {
      const dirtyPartyIds = [...dirtyPartyIdsRef.current];
      for (const partyId of dirtyPartyIds) {
        await persistRowRef.current(partyId, true);
      }
      return dirtyPartyIdsRef.current.size === 0 && await receiptFlushRef.current();
    };
    onRegisterFlush(flushDirtyRows);
    return () => onRegisterFlush(null);
  }, [onRegisterFlush]);

  const clearFinalSellerRecovery = async (entryDate: string, partyId: string) => {
    try { await localStore?.removeSellerRow(accountingScope,partyId,entryDate); }
    catch { setLocalError("Bill posted. The local recovery record could not be cleared."); }
    clearPendingRow(organizationId,partyId,entryDate);
    onLocalRowRemoved?.(partyId,entryDate);
  };

  const saveFinalSeller = async (party: LotteryParty, row: DailySellerRow, finalize: NonNullable<DailySellerEntryProps["onFinalize"]>) => {
    const entryDate = currentDateRef.current;
    const version = rowVersionsRef.current.get(party.id) || 0;
    const generation = viewGenerationRef.current;
    setPartySaving(party.id, true);
    try {
      if (rowIsZero(row)) throw new Error("Enter a dispatch quantity. To remove a saved bill, use Ledger.");
      await recoveryWritesRef.current.get(JSON.stringify([accountingScope.ownerKind, accountingScope.ownerId, organizationId, entryDate, party.id]));
      if (localStore) {
        const key = accountingSellerWorkingKey(accountingScope, party.id, entryDate);
        const queued = await localStore.listPendingOutbox(accountingScope);
        if (queued.some(operation => operation.entityKey === key)) {
          if (!allowDeviceFinalize) {
            setLocalError("An older unsent save needs review. Open Sync details before saving this seller.");
            return false;
          }
          try {
            await prepareLegacyPhoneSellerForSave({
              scope: accountingScope, store: localStore,
              read: () => readSellerRecoveryWorkspace(accountingScope.ownerId, {organizationId, partyId: party.id, occurredAt: entryDate}),
              active: () => viewGenerationRef.current === generation && currentDateRef.current === entryDate,
            }, row, entryDate);
          } catch {
            // Never overwrite an unresolved original operation while reporting recovery failure.
            if (viewGenerationRef.current === generation) setLocalError("Save not confirmed. Old entry retained; review its details.");
            return false;
          }
        }
      }
      if (viewGenerationRef.current !== generation || currentDateRef.current !== entryDate) return false;
      const saved = await finalize({
        ...entryPayload(party, row), expectedStatus: row.status ?? "NEW",
        expectedVersion: sellerExpectedVersion(row),
        ...(row.saleId ? {saleId: row.saleId} : {}),
        ...(row.replacesVoidId ? {replacesVoidId: row.replacesVoidId} : {}),
      });
      if (saved.status !== "POSTED") throw new Error("The seller bill was not confirmed.");
      await clearFinalSellerRecovery(entryDate,party.id);
      if (viewGenerationRef.current === generation && currentDateRef.current === entryDate) {
        const acknowledged = {...row, saleId:saved.id, reference:saved.reference,
          status:saved.status, syncVersion:saved.syncVersion ?? 1, replacesVoidId:undefined};
        acknowledgedRowsRef.current.set(party.id, acknowledged);
        setRows(current=>({...current,[party.id]:acknowledged}));
        dirtyPartyIdsRef.current.delete(party.id);
        explicitlyEditedRowsRef.current.delete(party.id);
      }
      return true;
    } catch (cause) {
      if (viewGenerationRef.current === generation) handlePersistRowError(cause, party.id, row, entryDate, version, true);
      return false;
    } finally { setPartySaving(party.id, false); }
  };

  const saveRow = async (party: LotteryParty, deferRefresh = false) => {
    setLocalError(null);
    const row = rowsRef.current[party.id];
    if (!onFinalize || !row) return persistRowRef.current(party.id, true);
    if (workspaceRef.current.organization.userLedgerStorage === "DEVICE" && !allowDeviceFinalize) {
      if (await persistRowRef.current(party.id, true)) {
        setLocalError("Changes are on this device only. Save in the Android app to share this bill.");
      }
      return false;
    }
    if (savingPartyIdsRef.current.has(party.id)) return false;
    const refreshOption: [] | [true] = deferRefresh ? [true] : [];
    const day = currentDateRef.current;
    if (!nativeReceipts.ready) {
      if(nativeReceipts.loadError)nativeReceipts.reload();
      setLocalError("Receipt inputs are not ready. Wait and try Save again.");
      return false;
    }
    const draft = unifiedReceipts ? getReceiptDraft(party.id, day) : undefined;
    const input = draft && sellerReceiptInput(workspaceRef.current.organization, draft);
    if (input && !input.valid) {
      setLocalError("Enter a valid receipt amount before saving.");
      return false;
    }
    const existing = workspaceRef.current.sales.find(sale => sale.id === row.saleId);
    const unchangedBill = (existing && JSON.stringify(rowFromSale(existing)) === JSON.stringify(row)) ||
      acknowledgedRowsRef.current.get(party.id) === row;
    const hasBillChanges = !unchangedBill && (explicitlyEditedRowsRef.current.has(party.id) ||
      (allowDeviceFinalize && !rowIsZero(row)));
    if (input && input.entered > 0n) {
      let operationId: string | undefined;
      const prepareGeneration=viewGenerationRef.current;
      setPartySaving(party.id,true);
      try { operationId=await nativeReceipts.prepare(party.id); }
      catch (error) {
        if(error instanceof Error&&error.message==="SELLER_RECEIPT_ALREADY_SAVED_REVIEW") {
          nativeReceipts.reload();
          if(!deferRefresh)await onRefreshAfterTable?.();
        }
        setLocalError("Receipt not confirmed. Review the saved ledger before retrying.");
        return false;
      }
      finally { setPartySaving(party.id,false); }
      if(viewGenerationRef.current!==prepareGeneration||currentDateRef.current!==day)return false;
      const receipt = { totalAmountPaise: input.entered.toString(), methodSplit: input.methodSplit, bankChannel: input.bankChannel };
      const operation = operationId ? {nativeReceiptOperationId:operationId} : {};
      if (hasBillChanges) {
        if (!onSaveBillAndReceipt) {
          setLocalError("Bill and receipt not saved. Combined Save is unavailable; retry after checking the entry.");
          return false;
        }
        const saved = await saveFinalSeller(party, row, bill => onSaveBillAndReceipt({ bill, receipt, ...operation }, ...refreshOption));
        if (saved) clearReceipt(party.id, day);
        return saved;
      }
      if (!onSavePayment) {
        setLocalError("Receipt not saved. Payment Save is unavailable.");
        return false;
      }
      const generation = viewGenerationRef.current;
      setPartySaving(party.id, true);
      try {
        const payload = { ...receipt, ...operation, organizationId, partyId: party.id, occurredAt: day, direction: "RECEIPT" };
        await onSavePayment(payload, ...refreshOption);
        clearReceipt(party.id, day);
        explicitlyEditedRowsRef.current.delete(party.id);
        return true;
      } catch {
        if (viewGenerationRef.current === generation) setLocalError("Receipt not confirmed. Your entry has been retained.");
        return false;
      } finally { setPartySaving(party.id, false); }
    }
    if (input && input.entered === 0n && !hasBillChanges) {
      setLocalError("Enter a receipt amount greater than zero.");
      return false;
    }
    if (unchangedBill) {
      explicitlyEditedRowsRef.current.delete(party.id);
      return true;
    }
    return saveFinalSeller(party,row,payload => onFinalize(payload, ...refreshOption));
  };

  useEffect(() => {
    if (explicitPosting || !autosaveVersion) return undefined;
    const timer = window.setTimeout(() => {
      for (const partyId of dirtyPartyIdsRef.current) {
        void persistRowRef.current(partyId, false);
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [autosaveVersion, selectedDate, sellerKey, explicitPosting]);

  useEffect(() => {
    if (!localStore || explicitPosting) return undefined;
    const retryCloudOutbox = () => {
      if (workspaceRef.current.organization.userLedgerStorage !== "CLOUD") {
        return;
      }
      void localStore
        .listPendingOutbox(accountingScope)
        .then((records) => {
          if (!records.length) return;
          for (const record of records) {
            if (sellerWorkingRecordVoided(workspaceRef.current, { partyId: record.payload.partyId, occurredAt: record.entityKey.match(/:SELLER_DAILY:[^:]+:(.+)$/)?.[1] || "", row: record.payload, updatedAt: record.updatedAt })) continue;
            dirtyPartyIdsRef.current.add(record.payload.partyId);
          }
          setAutosaveVersion((current) => current + 1);
        })
        .catch(() => {
          setLocalError(
            "Pending cloud accounting changes could not be read for retry.",
          );
        });
    };
    window.addEventListener("online", retryCloudOutbox);
    return () => window.removeEventListener("online", retryCloudOutbox);
  }, [accountingScope, explicitPosting, localStore]);

  useEffect(() => {
    if (explicitPosting) return undefined;
    const flushPendingRows = () => {
      for (const partyId of dirtyPartyIdsRef.current) {
        void persistRowRef.current(partyId, false);
      }
    };
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flushPendingRows();
    };
    window.addEventListener("pagehide", flushPendingRows);
    document.addEventListener("visibilitychange", flushWhenHidden);
    return () => {
      window.removeEventListener("pagehide", flushPendingRows);
      document.removeEventListener("visibilitychange", flushWhenHidden);
    };
  }, [selectedDate, sellerKey, explicitPosting]);

  const selectedSeller = useMemo(
    () => sellers.find((party) => party.id === selectedPartyId) || sellers[0],
    [selectedPartyId, sellers],
  );

  const receiptFor=(party:LotteryParty)=>{
    if(!onSavePayment)return null;
    const row=rows[party.id]||blankRow(party.id);
    const calculation=calculateRow(row,party,globalTdsRateBps);
    const posted = onFinalize ? workspace.sales.filter(sale => sale.partyId === party.id &&
      sale.status === "POSTED" && isSameEntryDate(sale.occurredAt, selectedDate)) : [];
    const bill = onFinalize ? posted.reduce((sum,sale)=>sum+BigInt(sale.netPayablePaise),0n) : calculation.partyPayablePaise;
    const key=receiptKey(party.id, selectedDate);
    const embedded=unifiedReceipts ? { draft:getReceiptDraft(party.id,selectedDate) ?? blankReceiptDraft, onChange:(next:SellerReceiptDraft)=>{
      if (!batchSavingRef.current && !savingPartyIdsRef.current.has(party.id)) {
        if(nativeReceipts.enabled)nativeReceipts.change(party.id,next);
        else setReceiptDrafts(current=>({...current,[key]:next}));
        setTableSaveSummary(null);
      }
    }} : undefined;
    return <SellerReceipt key={key} workspace={workspace} party={party} day={selectedDate} bill={bill} postedOnly={Boolean(onFinalize)}
      embedded={embedded} disabled={!nativeReceipts.ready||batchSaving||savingPartyIds.has(party.id)||(!embedded&&(calculation.hasInvalidReturn||calculation.hasInvalidCommission))} onSave={async payload=>{
      if (!onFinalize && !await persistRowRef.current(party.id,true)) throw new Error('SELLER_ENTRY_NOT_SAVED');
      await onSavePayment(payload);
    }}/>;
  };

  const sellerViewProps = {
    sellers:
      viewMode === "grid" && selectedSeller ? [selectedSeller] : sellers,
    rows,
    savingPartyIds,
    onChange: updateRow,
    onSave: async (party: LotteryParty) => { if (!batchSavingRef.current) await saveRow(party); },
    batchSaving,
    changedPartyIds: explicitlyEditedRowsRef.current,
    onSaveTable: async () => {
      if (batchSavingRef.current || savingPartyIdsRef.current.size) return;
      if(!nativeReceipts.ready){
        if(nativeReceipts.loadError)nativeReceipts.reload();
        setLocalError("Receipt inputs are not ready. Wait and try Save again.");
        return;
      }
      const selection = explicitPosting ? explicitlyEditedRowsRef.current : dirtyPartyIdsRef.current;
      const parties = sellersRef.current.filter(party => {
        const draft = unifiedReceipts ? getReceiptDraft(party.id, currentDateRef.current) : undefined;
        return selection.has(party.id) || (draft && Object.values(draft.amounts).some(value => value.trim()));
      });
      const generation = viewGenerationRef.current;
      const date = currentDateRef.current;
      const stillHere = () => viewGenerationRef.current === generation && currentDateRef.current === date;
      const notSaved: string[] = [];
      let savedCount = 0;
      let attempted = false;
      const deferRefresh = explicitPosting && Boolean(onRefreshAfterTable);
      batchSavingRef.current = true;
      setBatchSaving(true);
      setLocalError(null);
      try {
        for (const party of parties) {
          if (!stillHere()) break;
          attempted = true;
          const saved = explicitPosting ? await saveRow(party, deferRefresh) : await persistRowRef.current(party.id, true);
          if (saved) savedCount++;
          else notSaved.push(party.name);
        }
        // Financial writes remain serial and acknowledged per party. Read back the
        // full workspace once, including after a partially successful or interrupted batch.
        if (deferRefresh && attempted) await onRefreshAfterTable?.();
        if (explicitPosting && stillHere()) {
          setTableSaveSummary(notSaved.length
            ? `Saved ${savedCount} of ${parties.length}. Not confirmed: ${notSaved.join(", ")}. Check the entries before retrying.`
            : (savedCount ? `Saved ${savedCount} seller entries.` : "No changed seller entries."));
        }
      } finally {
        batchSavingRef.current = false;
        setBatchSaving(false);
      }
    },
    tdsRateBps: globalTdsRateBps,
  };

  if (!sellers.length) {
    return (
      <section className="rounded-[22px] border border-emerald-100 bg-white p-4 shadow-xs">
        <h4 className="text-sm font-black text-slate-900">
          Daily seller entry
        </h4>
        <p className="mt-2 rounded-xl border border-dashed border-emerald-200 bg-emerald-50/50 p-3 text-[10px] leading-relaxed text-slate-600">
          Add a <strong>Seller</strong> in Setup with its fixed ticket rate
          before entering the daily table.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-3" aria-label="Daily seller entry">
      <LotteryEntryToolbar date={selectedDate} dateLabel="Entry date for all sellers" onDate={value=>{
          if(!nativeReceipts.enabled)setSelectedDate(value);
          else void nativeReceipts.flush().then(ok=>{
            if(ok)setSelectedDate(value);
            else setLocalError("Receipt input was not stored. Keep this entry open and retry Save.");
          });
        }}
        view={viewMode} onView={setViewMode} />
      {tutorial && <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
        Rate comes from the seller profile. Enter commission in each sale row. {dateCaption(selectedDate)} · Global TDS is currently{" "}
        <strong>{formatPercentFromBasisPoints(globalTdsRateBps)}</strong>.
      </p>}

      {viewMode === "grid" && <label className="block rounded-[22px] border border-emerald-100 bg-white p-3 shadow-xs">
        <span className="mb-1 block text-[9px] font-bold uppercase tracking-wide text-slate-500">Seller</span>
        <select aria-label="Seller" value={selectedPartyId} onChange={(event) => setSelectedPartyId(event.target.value)} className={CONTROL_CLASS}>
          {sellers.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
        </select>
        {tutorial&&<span className="mt-1 block text-[8px] text-slate-500">
          Grid shows only this seller. Table view can show every seller for the selected date.
        </span>}
      </label>}

      {nativeReceipts.ambiguous.length>0 && <p role="alert">Multiple old receipt attempts need review for {sellers.filter(party=>nativeReceipts.ambiguous.includes(party.id)).map(party=>party.name).join(", ")}. Check the ledger before entering a receipt again.</p>}
      {(nativeReceipts.loadError || nativeReceipts.storageError) && <p role="alert">Unsaved receipt input could not be stored. Keep this entry open and try Save again.</p>}
      {localError && (
        <p
          role="alert"
          className="rounded-xl border border-orange-100 bg-orange-50 p-3 text-[10px] text-orange-800"
        >
          {localError}
        </p>
      )}

      {tableSaveSummary && <output className="block text-xs" aria-live="polite">{tableSaveSummary}</output>}

      {viewMode === "grid" ? (
        <>
          <DailySellerGrid {...sellerViewProps} />
          {selectedSeller && receiptFor(selectedSeller)}
        </>
      ) : (
        <>
          <DailySellerTable {...sellerViewProps} />
          <SaveTableButton busy={batchSaving || savingPartyIds.size > 0} onSaveTable={sellerViewProps.onSaveTable} />
          {unifiedReceipts && selectedSeller && <label className="block text-xs">
            Receipt party
            <select aria-label="Receipt party" value={selectedPartyId} disabled={batchSaving}
              onChange={event => setSelectedPartyId(event.target.value)} className={CONTROL_CLASS}>
              {sellers.map(party => <option key={party.id} value={party.id}>{party.name}</option>)}
            </select>
          </label>}
          {selectedSeller && receiptFor(selectedSeller)}
        </>
      )}

      <DailyTotals organization={workspace.organization}
        title={`Daily saved total · ${dateCaption(selectedDate)}`}
        calculations={sellerCalculations}
        payments={dailyPayments}
      />
    </section>
  );
}

interface SellerRowsProps {
  sellers: LotteryParty[];
  rows: Record<string, DailySellerRow>;
  savingPartyIds: ReadonlySet<string>;
  tdsRateBps: number;
  onChange: (
    partyId: string,
    field: keyof DailySellerRow,
    value: string,
  ) => void;
  onSave: (party: LotteryParty) => Promise<void>;
  onSaveTable: () => Promise<void>;
  batchSaving: boolean;
  changedPartyIds: ReadonlySet<string>;
}

function sellerBillStatus(row: DailySellerRow, changed: boolean) {
  if (changed) return "Unsaved changes";
  return row.status === "POSTED" ? "Saved" : "Not saved";
}

type SellerQuantityProps = {
  party: LotteryParty;
  row: DailySellerRow;
  field: keyof Pick<
    DailySellerRow,
    | "dispatchQuantity"
    | "morningReturnQuantity"
    | "dayReturnQuantity"
    | "eveningReturnQuantity"
  >;
  label: string;
  onChange: SellerRowsProps["onChange"];
};

function SaveTableButton({
  busy,
  onSaveTable,
}: Readonly<{
  busy: boolean;
  onSaveTable: () => Promise<void>;
}>) {
  return (
    <ActionButton
      disabled={busy}
      onClick={() => void onSaveTable()}
      tone="save"
    >
      <FilePenLine className="h-3 w-3" /> Save table
    </ActionButton>
  );
}

function DailySellerTable({
  sellers,
  rows,
  tdsRateBps,
  onChange,
  changedPartyIds,
}: Readonly<SellerRowsProps>) {
  const rowCalculations = sellers.map((party) => ({
    party,
    row: rows[party.id] || blankRow(party.id),
  }));
  const totals = {
    dispatch: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).dispatch,
      ),
    ),
    morningReturn: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).morningReturn,
      ),
    ),
    dayReturn: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).dayReturn,
      ),
    ),
    eveningReturn: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).eveningReturn,
      ),
    ),
    totalReturn: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).totalReturn,
      ),
    ),
    netSale: sumValues(
      rowCalculations.map(({ party, row }) =>
        calculateRow(row, party, tdsRateBps).netSale,
      ),
    ),
    grossAmountPaise: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).grossAmountPaise,
      ),
    ),
    commissionPaise: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).commissionPaise,
      ),
    ),
    partyPayablePaise: sumValues(
      rowCalculations.map(
        ({ party, row }) => calculateRow(row, party, tdsRateBps).partyPayablePaise,
      ),
    ),
  };
  return (
    <section className="rounded-[22px] border border-emerald-100 bg-white p-3 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <h5 className="text-xs font-black text-slate-900">Seller table</h5>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[9px] text-slate-500">
            Scroll sideways <ChevronDown className="h-3 w-3 -rotate-90" />
          </span>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl border border-emerald-100">
        <table className="lottery-sticky-party-table min-w-[1370px] border-collapse text-left text-[10px]">
          <thead className="bg-emerald-50 text-[8px] uppercase tracking-wide text-slate-600">
            <tr>
              {[
                "Party",
                "Dispatch",
                "Morning return",
                "Day return",
                "Evening return",
                "Total return",
                "Net sale",
                "Net amount",
                "Commission",
                "Party payable",
                "Bill status",
              ].map((label) => (
                <th
                  key={label}
                  className="border-b border-emerald-100 px-2 py-2 font-black"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowCalculations.map(({ party, row }) => {
              const calculation = calculateRow(row, party, tdsRateBps);
              return (
                <tr
                  key={party.id}
                  className="border-b border-slate-100 align-top last:border-0"
                >
                  <td className="min-w-[150px] px-2 py-2">
                    <p className="font-black text-slate-900">{party.name}</p>
                    <TutorialNote><p className="mt-1 text-[8px] text-slate-500">
                      Fixed rate {formatPaise(party.ticketRatePaise)} / ticket · Global TDS{" "}
                      {formatPercentFromBasisPoints(tdsRateBps)}
                    </p></TutorialNote>
                  </td>
                  <QuantityCell
                    party={party}
                    row={row}
                    field="dispatchQuantity"
                    label="dispatch"
                    onChange={onChange}
                  />
                  <QuantityCell
                    party={party}
                    row={row}
                    field="morningReturnQuantity"
                    label="morning return"
                    onChange={onChange}
                  />
                  <QuantityCell
                    party={party}
                    row={row}
                    field="dayReturnQuantity"
                    label="day return"
                    onChange={onChange}
                  />
                  <QuantityCell
                    party={party}
                    row={row}
                    field="eveningReturnQuantity"
                    label="evening return"
                    onChange={onChange}
                  />
                  <AmountCell
                    value={calculation.totalReturn.toString()}
                    invalid={calculation.hasInvalidReturn}
                  />
                  <AmountCell value={calculation.netSale.toString()} />
                  <AmountCell value={formatPaise(calculation.grossAmountPaise)} />
                  <CommissionCell
                    party={party}
                    row={row}
                    onChange={onChange}
                    invalid={calculation.hasInvalidCommission}
                  />
                  <AmountCell value={formatPaise(calculation.partyPayablePaise)} />
                  <td className="min-w-[130px] px-2 py-2">
                    <p className="mb-1 text-[8px] font-bold text-slate-500">
                      {row.reference || "Auto bill on save"}
                    </p>
                    <p className="text-[8px] font-bold text-emerald-800">{sellerBillStatus(row, changedPartyIds.has(party.id))}</p>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-emerald-50/70 font-black text-slate-800">
            <tr>
              <td className="px-2 py-2">Current table total</td>
              <td className="px-2 py-2">{totals.dispatch.toString()}</td>
              <td className="px-2 py-2">{totals.morningReturn.toString()}</td>
              <td className="px-2 py-2">{totals.dayReturn.toString()}</td>
              <td className="px-2 py-2">{totals.eveningReturn.toString()}</td>
              <td className="px-2 py-2">{totals.totalReturn.toString()}</td>
              <td className="px-2 py-2">{totals.netSale.toString()}</td>
              <td className="px-2 py-2">{formatPaise(totals.grossAmountPaise)}</td>
              <td className="px-2 py-2">{formatPaise(totals.commissionPaise)}</td>
              <td className="px-2 py-2">{formatPaise(totals.partyPayablePaise)}</td>
              <td className="px-2 py-2">Includes unsaved changes</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function QuantityCell({
  party,
  row,
  field,
  label,
  onChange,
}: Readonly<SellerQuantityProps>) {
  return (
    <td className="min-w-[112px] px-2 py-2">
      <SellerQuantityInput
        party={party}
        row={row}
        field={field}
        label={label}
        onChange={onChange}
      />
    </td>
  );
}

function AmountCell({
  value,
  invalid = false,
}: Readonly<{ value: string; invalid?: boolean }>) {
  return (
    <td
      className={`min-w-[95px] px-2 py-2 font-bold ${invalid ? "text-orange-700" : "text-slate-700"}`}
    >
      {invalid ? "Return exceeds dispatch" : value}
    </td>
  );
}

function SellerCommissionInput({
  party,
  row,
  onChange,
}: Readonly<{
  party: LotteryParty;
  row: DailySellerRow;
  onChange: SellerRowsProps["onChange"];
}>) {
  return (
    <input
      aria-label={`${party.name} commission amount`}
      inputMode="decimal"
      value={row.commissionRupees}
      onChange={(event) =>
        onChange(
          party.id,
          "commissionRupees",
          event.target.value.replace(/[^\d.]/g, ""),
        )
      }
      onFocus={selectAllInputText}
      onBlur={(event) => {
        if (!event.target.value.trim()) {
          onChange(party.id, "commissionRupees", "0");
        }
      }}
      className={CONTROL_CLASS}
    />
  );
}

function CommissionCell({
  party,
  row,
  onChange,
  invalid,
}: Readonly<{
  party: LotteryParty;
  row: DailySellerRow;
  onChange: SellerRowsProps["onChange"];
  invalid: boolean;
}>) {
  return (
    <td className="min-w-[112px] px-2 py-2">
      <SellerCommissionInput party={party} row={row} onChange={onChange} />
      {invalid && (
        <p className="mt-1 text-[8px] font-bold text-orange-700">Too high</p>
      )}
    </td>
  );
}

function DailySellerGrid({
  historical = false,
  sellers,
  rows,
  savingPartyIds,
  tdsRateBps,
  onChange,
  onSave,
  batchSaving,
  changedPartyIds,
}: Readonly<SellerRowsProps & { historical?: boolean }>) {
  return (
    <section className="space-y-3" aria-label="Seller grid">
      {!historical && <div className="flex items-center justify-between gap-2 px-1">
        <h5 className="text-xs font-black text-slate-900">Seller grid</h5>
        <div className="flex items-center gap-2">
          <span className="text-[9px] text-slate-500">
            {sellers.length} seller{sellers.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>}
      <div className={historical ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 lg:grid-cols-2"}>
        {sellers.map((party) => {
          const row = rows[party.id] || blankRow(party.id);
          const calculation = calculateRow(row, party, tdsRateBps);
          return (
            <article
              key={party.id}
              className="rounded-[22px] border border-emerald-100 bg-white p-4 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h6 className="text-sm font-black text-slate-900">
                    {party.name}
                  </h6>
                  <TutorialNote><p className="mt-1 text-[9px] leading-relaxed text-slate-500">
                    Fixed rate {formatPaise(party.ticketRatePaise)} · Global TDS{" "}
                    {formatPercentFromBasisPoints(tdsRateBps)} on commission
                  </p></TutorialNote>
                </div>
                <span className="rounded-lg bg-emerald-50 px-2 py-1 text-[8px] font-bold text-emerald-800">
                  {row.reference || "Auto bill"}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <GridQuantity
                  party={party}
                  row={row}
                  field="dispatchQuantity"
                  label="Dispatch"
                  onChange={onChange}
                />
                <GridCommission
                  party={party}
                  row={row}
                  onChange={onChange}
                  invalid={calculation.hasInvalidCommission}
                />
                <GridQuantity
                  party={party}
                  row={row}
                  field="morningReturnQuantity"
                  label="Morning return"
                  onChange={onChange}
                />
                <GridQuantity
                  party={party}
                  row={row}
                  field="dayReturnQuantity"
                  label="Day return"
                  onChange={onChange}
                />
                <GridQuantity
                  party={party}
                  row={row}
                  field="eveningReturnQuantity"
                  label="Evening return"
                  onChange={onChange}
                />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <GridMetric
                  label="Total return"
                  value={calculation.totalReturn.toString()}
                  invalid={calculation.hasInvalidReturn}
                />
                <GridMetric
                  label="Net sale"
                  value={calculation.netSale.toString()}
                />
                <GridMetric
                  label="Net amount"
                  value={formatPaise(calculation.grossAmountPaise)}
                />
                <GridMetric
                  label="Commission"
                  value={formatPaise(calculation.commissionPaise)}
                />
                <GridMetric
                  label="TDS on commission"
                  value={formatPaise(calculation.tdsPaise)}
                />
                <GridMetric
                  label="Party payable"
                  value={formatPaise(calculation.partyPayablePaise)}
                />
              </div>

              {!historical && <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-[8px] font-bold text-emerald-800">
                  {savingPartyIds.has(party.id)
                    ? "Saving"
                    : sellerBillStatus(row, changedPartyIds.has(party.id))}
                </span>
                <ActionButton
                  disabled={batchSaving || savingPartyIds.has(party.id)}
                  onClick={() => void onSave(party)}
                  tone="save"
                >
                  <FilePenLine className="h-3 w-3" /> Save row
                </ActionButton>
              </div>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

/** Owner historical detail uses the same Grid and exact recorded rates, without any independent Save. */
export function HistoricalSellerGrid({sale,party,row,onChange,readOnly}: Readonly<{
  sale:SaleLike;party:LotteryParty;row:DailySellerRow;onChange:(field:keyof DailySellerRow,value:string)=>void;readOnly:boolean;
}>) {
  const historicalParty = {...party,ticketRatePaise:sale.ticketRatePaise};
  return <fieldset disabled={readOnly} className="min-w-0 border-0 p-0">
    <DailySellerGrid historical sellers={[historicalParty]} rows={{[party.id]:row}}
      savingPartyIds={new Set()} changedPartyIds={new Set()} batchSaving={false} tdsRateBps={sale.tdsRateBps}
      onChange={(_,field,value)=>onChange(field,value)} onSave={async()=>{}} onSaveTable={async()=>{}}/>
  </fieldset>;
}
export const sellerHistoricalRow = rowFromSale;
export function sellerHistoricalCalculation(sale:SaleLike,party:LotteryParty,row:DailySellerRow) {
  return calculateRow(row,{...party,ticketRatePaise:sale.ticketRatePaise},sale.tdsRateBps);
}
export type { DailySellerRow };

function GridQuantity({
  party,
  row,
  field,
  label,
  onChange,
}: Readonly<SellerQuantityProps>) {
  return (
    <label>
      <span className="mb-1 block text-[8px] font-bold uppercase tracking-wide text-slate-500">
        {label}
      </span>
      <SellerQuantityInput
        party={party}
        row={row}
        field={field}
        label={label.toLowerCase()}
        onChange={onChange}
      />
    </label>
  );
}

function GridCommission({
  party,
  row,
  onChange,
  invalid,
}: Readonly<{
  party: LotteryParty;
  row: DailySellerRow;
  onChange: SellerRowsProps["onChange"];
  invalid: boolean;
}>) {
  return (
    <label>
      <span className="mb-1 block text-[8px] font-bold uppercase tracking-wide text-slate-500">
        Commission (₹)
      </span>
      <SellerCommissionInput party={party} row={row} onChange={onChange} />
      {invalid && (
        <span className="mt-1 block text-[8px] font-bold text-orange-700">
          Cannot exceed net amount
        </span>
      )}
    </label>
  );
}

function GridMetric({
  label,
  value,
  invalid = false,
}: Readonly<{ label: string; value: string; invalid?: boolean }>) {
  return (
    <div
      className={`rounded-xl border p-2 ${invalid ? "border-orange-100 bg-orange-50" : "border-emerald-100 bg-emerald-50/45"}`}
    >
      <p className="text-[8px] font-bold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p
        className={`mt-1 text-[11px] font-black ${invalid ? "text-orange-700" : "text-slate-900"}`}
      >
        {invalid ? "Check returns" : value}
      </p>
    </div>
  );
}

function SellerQuantityInput({
  party,
  row,
  field,
  label,
  onChange,
}: Readonly<SellerQuantityProps>) {
  return (
    <input
      aria-label={`${party.name} ${label}`}
      inputMode="numeric"
      value={row[field]}
      onChange={(event) =>
        onChange(party.id, field, event.target.value.replace(/\D/g, ""))
      }
      onFocus={selectAllInputText}
      onBlur={(event) => {
        if (!event.target.value.trim()) {
          onChange(party.id, field, "0");
        }
      }}
      className={CONTROL_CLASS}
    />
  );
}

