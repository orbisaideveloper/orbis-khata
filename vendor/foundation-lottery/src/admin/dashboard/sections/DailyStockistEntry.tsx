import { LotteryEntryToolbar, type LotteryEntryView } from "./LotteryEntryToolbar";
import {useLotteryLanguage} from "../../../../../../src/lottery/language";
import {inLanguage} from "../../../../../../src/localize";
import {useTutorial} from "../../../../../../src/tutorial";
import {tdsRateOn} from "../../../../../../src/lottery/organization-rules";
import { accountingBusinessDate, accountingToday } from "../../models/lotteryAccountingBusinessDate";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, FilePenLine } from "lucide-react";
import {
  formatPaise,
  formatPercentFromBasisPoints,
  rupeesToPaise,
} from "../../models/lotteryAccountingMoney";
import type {
  LotteryDailyStockistEntryIdentity,
  LotteryParty,
  LotteryWorkspace,
} from "../../models/lotteryAccountingTypes";

type StockistRow = {
  partyId: string;
  purchaseQuantity: string;
  morningReturnQuantity: string;
  dayReturnQuantity: string;
  eveningReturnQuantity: string;
  commissionRupees: string;
  correctionVersion?: number;
  saved?: boolean;
  pending?: boolean;
};

const CONTROL_CLASS =
  "w-full rounded-lg border border-emerald-100 bg-white px-2 py-2 text-[11px] text-slate-800 outline-hidden focus:border-emerald-500";

function todayInputValue() {
  return accountingToday();
}

const dateKey = accountingBusinessDate;

function naturalNumber(value: string) {
  return /^\d+$/.test(value) ? BigInt(value) : 0n;
}

function paiseToRupeesInput(value: bigint) {
  return `${value / 100n}.${(value % 100n).toString().padStart(2, "0")}`;
}

function blankRow(partyId: string): StockistRow {
  return {
    partyId,
    purchaseQuantity: "0",
    morningReturnQuantity: "0",
    dayReturnQuantity: "0",
    eveningReturnQuantity: "0",
    commissionRupees: "0",
  };
}

function rowIsZero(row: StockistRow) {
  return [
    row.purchaseQuantity,
    row.morningReturnQuantity,
    row.dayReturnQuantity,
    row.eveningReturnQuantity,
    row.commissionRupees,
  ].every((value) => !value.trim() || /^0+(?:\.0+)?$/.test(value.trim()));
}

function calculateRow(row: StockistRow, party: LotteryParty, tdsRateBps: number) {
  const purchase = naturalNumber(row.purchaseQuantity);
  const morningReturn = naturalNumber(row.morningReturnQuantity);
  const dayReturn = naturalNumber(row.dayReturnQuantity);
  const eveningReturn = naturalNumber(row.eveningReturnQuantity);
  const totalReturn = morningReturn + dayReturn + eveningReturn;
  const netPurchase = purchase - totalReturn;
  const rate = BigInt(party.ticketRatePaise || "0");
  const grossAmount = netPurchase * rate;
  const commission = BigInt(rupeesToPaise(row.commissionRupees) || "0");
  const commissionLimit = grossAmount > 0n ? grossAmount : 0n;
  const invalidCommission = commission > commissionLimit;
  const tds = invalidCommission
    ? 0n
    : (commission * BigInt(tdsRateBps) + 5_000n) / 10_000n;
  const payable = invalidCommission ? 0n : grossAmount - commission + tds;
  return {
    purchase,
    morningReturn,
    dayReturn,
    eveningReturn,
    totalReturn,
    netPurchase,
    grossAmount,
    commission,
    tds,
    payable,
    invalidCommission,
  };
}

function stockistEntryForDay(workspace: LotteryWorkspace, partyId: string, day: string) {
  return workspace.stockistEntries.find(
    (entry) => entry.partyId === partyId && dateKey(entry.occurredAt) === day,
  );
}

function stockistCorrectionVersion(entry: ReturnType<typeof stockistEntryForDay>) {
  if (!entry || !("correctionVersion" in entry)) return 0;
  const value = entry.correctionVersion;
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function buildRows(
  workspace: LotteryWorkspace,
  stockists: LotteryParty[],
  selectedDate: string,
) {
  return Object.fromEntries(
    stockists.map((party) => {
      const entry = stockistEntryForDay(workspace, party.id, selectedDate);
      return [
        party.id,
        entry
          ? {
              partyId: party.id,
              purchaseQuantity: entry.purchaseQuantity,
              morningReturnQuantity: entry.morningReturnQuantity,
              dayReturnQuantity: entry.dayReturnQuantity,
              eveningReturnQuantity: entry.eveningReturnQuantity,
              commissionRupees: paiseToRupeesInput(BigInt(entry.commissionPaise)),
              correctionVersion: stockistCorrectionVersion(entry),
              saved: true,
            }
          : blankRow(party.id),
      ];
    }),
  ) as Record<string, StockistRow>;
}

function pendingKey(organizationId: string, partyId: string, day: string) {
  return `orbis.khata.lottery.pending-stockist-row.${organizationId}.${partyId}.${day}`;
}

function readPending(organizationId: string, partyId: string, day: string) {
  try {
    const value = window.localStorage.getItem(pendingKey(organizationId, partyId, day));
    return value ? (JSON.parse(value) as StockistRow) : null;
  } catch {
    return null;
  }
}

function storePending(
  organizationId: string,
  partyId: string,
  day: string,
  row: StockistRow,
) {
  try {
    window.localStorage.setItem(
      pendingKey(organizationId, partyId, day),
      JSON.stringify(row),
    );
  } catch {
    // Autosave remains available when browser storage is blocked.
  }
}

function clearPending(organizationId: string, partyId: string, day: string) {
  try {
    window.localStorage.removeItem(pendingKey(organizationId, partyId, day));
  } catch {
    // The saved database row is already authoritative.
  }
}

function selectedSessionBalance(
  workspace: LotteryWorkspace,
  selectedDate: string,
  session: "MORNING" | "DAY" | "EVENING",
) {
  const saleField = {
    MORNING: "morningReturnQuantity",
    DAY: "dayReturnQuantity",
    EVENING: "eveningReturnQuantity",
  }[session] as
    | "morningReturnQuantity"
    | "dayReturnQuantity"
    | "eveningReturnQuantity";
  const sellerReturn = [...workspace.sales, ...workspace.draftSales]
    .filter((sale) => dateKey(sale.occurredAt) === selectedDate)
    .reduce((total, sale) => total + BigInt(sale[saleField]), 0n);
  const field = {
    MORNING: "morningReturnQuantity",
    DAY: "dayReturnQuantity",
    EVENING: "eveningReturnQuantity",
  }[session] as
    | "morningReturnQuantity"
    | "dayReturnQuantity"
    | "eveningReturnQuantity";
  const stockistReturn = workspace.stockistEntries
    .filter((entry) => dateKey(entry.occurredAt) === selectedDate)
    .reduce((total, entry) => total + BigInt(entry[field]), 0n);
  return { sellerReturn, stockistReturn, waiting: sellerReturn - stockistReturn };
}

function sumValues(values: Iterable<bigint>) {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

type Props = {
  organizationId: string;
  workspace: LotteryWorkspace;
  onSave: (
    payload: Record<string, unknown>,
    deferWorkspaceRefresh?: boolean,
  ) => Promise<LotteryDailyStockistEntryIdentity | null>;
  onRefreshAfterTable?: () => Promise<boolean>;
  editRequest?: { partyId: string; occurredAt: string; token: number } | null;
};

function stockistEntryPayload({
  organizationId,
  party,
  row,
  occurredAt,
  tdsRateBps,
}: {
  organizationId: string;
  party: LotteryParty;
  row: StockistRow;
  occurredAt: string;
  tdsRateBps: number;
}) {
  const integerFields = [
    row.purchaseQuantity,
    row.morningReturnQuantity,
    row.dayReturnQuantity,
    row.eveningReturnQuantity,
  ];
  if (integerFields.some((value) => !/^\d+$/.test(value))) {
    throw new Error("Purchase and return must be whole numbers.");
  }
  const calculation = calculateRow(row, party, tdsRateBps);
  const commissionPaise = rupeesToPaise(row.commissionRupees);
  if (!commissionPaise || calculation.invalidCommission) {
    throw new Error("Commission cannot be greater than the net purchase amount.");
  }
  if (BigInt(party.ticketRatePaise || "0") <= 0n) {
    throw new Error(`Set the fixed rate for ${party.name} first.`);
  }
  return {
    organizationId,
    partyId: party.id,
    occurredAt,
    purchaseQuantity: row.purchaseQuantity,
    morningReturnQuantity: row.morningReturnQuantity,
    dayReturnQuantity: row.dayReturnQuantity,
    eveningReturnQuantity: row.eveningReturnQuantity,
    commissionPaise,
  };
}

function stockistSaveStatus(saving:boolean,row:StockistRow) {
  if(saving)return 'Saving';
  if(row.pending)return 'Not saved';
  return row.saved?'Saved':'Not entered';
}

function savableStockistRow(
  partyId: string,
  savingPartyIds: ReadonlySet<string>,
  stockists: LotteryParty[],
  rows: Record<string, StockistRow>,
) {
  if (savingPartyIds.has(partyId)) return null;
  const party = stockists.find((item) => item.id === partyId);
  const row = rows[partyId];
  if (!party || !row || (rowIsZero(row) && !row.saved)) return null;
  return { party, row };
}

export function DailyStockistEntry({
  organizationId,
  workspace,
  onSave,
  onRefreshAfterTable,
  editRequest,
}: Readonly<Props>) {
  const language=useLotteryLanguage();
  const [selectedDate, setSelectedDate] = useState(todayInputValue());
  const [view, setView] = useState<LotteryEntryView>("grid");
  const [selectedPartyId, setSelectedPartyId] = useState("");
  const stockists = useMemo(
    () =>
      workspace.parties.filter(
        (party) =>
          party.partyType === "STOCKIST" || party.partyType === "SERVICE_STOCKIST",
      ),
    [workspace.parties],
  );
  const [rows, setRows] = useState<Record<string, StockistRow>>({});
  const [saving, setSaving] = useState<Set<string>>(() => new Set());
  const [localError, setLocalError] = useState<string | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const batchRef = useRef(false);
  const viewRef = useRef(0);
  const rowsRef = useRef(rows);
  const stockistsRef = useRef(stockists);
  const workspaceRef = useRef(workspace);
  const dateRef = useRef(selectedDate);
  const organizationRef = useRef(organizationId);
  const dirtyRef = useRef(new Set<string>());
  const savingRef = useRef(new Set<string>());
  const versionsRef = useRef(new Map<string, number>());
  const onSaveRef = useRef(onSave);
  const stockistKey = stockists
    .map((party) => `${party.id}:${party.name}:${party.ticketRatePaise}`)
    .join("|");

  rowsRef.current = rows;
  stockistsRef.current = stockists;
  workspaceRef.current = workspace;
  dateRef.current = selectedDate;
  organizationRef.current = organizationId;
  onSaveRef.current = onSave;

  useEffect(() => {
    const next = buildRows(workspaceRef.current, stockistsRef.current, selectedDate);
    const recovered = stockistsRef.current.flatMap((party) => {
      const pending = readPending(organizationId, party.id, selectedDate);
      if (!pending) return [];
      // Older saved drafts have no revision: never assume they saw a later Ledger correction.
      next[party.id] = { ...next[party.id], ...pending, partyId: party.id, correctionVersion: pending.correctionVersion ?? 0, pending: true };
      return [party.id];
    });
    setRows(next);
    dirtyRef.current = new Set(recovered);
    versionsRef.current = new Map(recovered.map((partyId) => [partyId, 1]));
    viewRef.current += 1;
    return () => { viewRef.current += 1; };
  }, [organizationId, selectedDate, stockistKey]);

  useEffect(() => {
    const canonical = buildRows(workspaceRef.current, stockistsRef.current, dateRef.current);
    setRows((current) => {
      // A refreshed Ledger correction is authoritative for clean rows only.
      // Leave edits (including an in-flight save) available for retry.
      const next = { ...canonical };
      for (const partyId of dirtyRef.current) {
        if (next[partyId] && current[partyId]) next[partyId] = current[partyId];
      }
      return next;
    });
  }, [workspace.stockistEntries]);

  useEffect(() => {
    if (!selectedPartyId && stockists[0]) setSelectedPartyId(stockists[0].id);
  }, [selectedPartyId, stockistKey, stockists]);

  useEffect(() => {
    if (!editRequest) return;
    setSelectedDate(accountingBusinessDate(editRequest.occurredAt));
    setSelectedPartyId(editRequest.partyId);
  }, [editRequest]);

  const updateRow = (partyId: string, field: keyof StockistRow, value: string) => {
    const next = { ...(rowsRef.current[partyId] || blankRow(partyId)), [field]: value, pending: true };
    storePending(organizationId, partyId, selectedDate, next);
    setRows((current) => ({ ...current, [partyId]: next }));
    dirtyRef.current.add(partyId);
    versionsRef.current.set(partyId, (versionsRef.current.get(partyId) || 0) + 1);
  };

  const setPartySaving = (partyId: string, active: boolean) => {
    if (active) savingRef.current.add(partyId);
    else savingRef.current.delete(partyId);
    setSaving(new Set(savingRef.current));
  };

  const showPersistError = (show: boolean, error: unknown) => {
    if (!show) return;
    if (error instanceof Error && "code" in error && error.code === "STOCKIST_CORRECTION_CONFLICT") {
      setLocalError(inLanguage(
        language,
        "স্টকিস্টের হিসাব বদলেছে। এই এন্ট্রি সেভ হয়নি। রিফ্রেশ করে মিলিয়ে নিন।",
        "स्टॉकिस्ट की प्रविष्टि बदल गई है। यह प्रविष्टि सहेजी नहीं गई। रीफ़्रेश करके जाँचें।",
        "The stockist entry changed. Your edit was not saved. Refresh and review before trying again.",
      ));
      return;
    }
    setLocalError(error instanceof Error ? error.message : "Entry could not be saved.");
  };

  const finishSavedRow = (
    partyId: string,
    row: StockistRow,
    day: string,
    version: number,
  ) => {
    if (organizationRef.current !== organizationId) return;
    if (dateRef.current !== day || versionsRef.current.get(partyId) !== version) return;
    const party = stockistsRef.current.find((item) => item.id === partyId);
    const currentEntry = stockistEntryForDay(workspaceRef.current, partyId, day);
    const latest = party && stockistCorrectionVersion(currentEntry) > (row.correctionVersion ?? 0)
      ? buildRows(workspaceRef.current, [party], day)[partyId]
      : { ...row, saved: !rowIsZero(row), pending: false };
    setRows((current) => ({ ...current, [partyId]: latest }));
    clearPending(organizationId, partyId, day);
    dirtyRef.current.delete(partyId);
  };

  const persistRow = async (partyId: string, showValidation: boolean, deferRefresh = false) => {
    const candidate = savableStockistRow(
      partyId,
      savingRef.current,
      stockistsRef.current,
      rowsRef.current,
    );
    if (!candidate) return;
    const { party, row } = candidate;
    const day = dateRef.current;
    const version = versionsRef.current.get(partyId) || 0;
    const view = viewRef.current;
    const reviewedEntry = stockistEntryForDay(workspaceRef.current, partyId, day);
    const ledgerVersion = stockistCorrectionVersion(reviewedEntry);
    if (ledgerVersion > (row.correctionVersion ?? 0)) {
      const confirmed = showValidation && window.confirm(inLanguage(
        language,
        "লেজারের নতুন সংশোধনের জায়গায় এই পুরোনো খসড়া সেভ করবেন?",
        "लेजर के नए सुधार की जगह यह पुराना मसौदा सहेजें?",
        "Save this older draft over the newer Ledger correction?",
      ));
      if (!confirmed) {
        setLocalError(inLanguage(
          language,
          "লেজারে এই এন্ট্রি সংশোধন হয়েছে। পুরোনো খসড়া স্বয়ংক্রিয়ভাবে সেভ করা হয়নি। সেভ করার আগে মিলিয়ে নিন।",
          "लेजर में यह प्रविष्टि सुधारी गई है। पुराना मसौदा अपने आप नहीं सहेजा गया। सहेजने से पहले जाँचें।",
          "This entry was corrected in Ledger. The older draft was not auto-saved. Review it before saving.",
        ));
        return;
      }
    }
    let payload: Record<string, unknown>;
    try {
      payload = stockistEntryPayload({
        organizationId,
        party,
        row,
        occurredAt: day,
        tdsRateBps: tdsRateOn(workspaceRef.current.organization,day),
      });
    } catch (error) {
      showPersistError(showValidation, error);
      return;
    }
    setPartySaving(partyId, true);
    try {
      const saved = await onSaveRef.current({
        ...payload,
        expectedStockistRevision: { id: reviewedEntry?.id ?? null, version: ledgerVersion },
      }, ...(deferRefresh ? [true] as const : []));
      if (!saved) {
        showPersistError(showValidation, new Error("The stockist row could not be saved."));
        return;
      }
      if (viewRef.current === view) finishSavedRow(partyId, { ...row, correctionVersion: ledgerVersion }, day, version);
    } catch (error) {
      if (viewRef.current === view) showPersistError(true, error);
    } finally {
      setPartySaving(partyId, false);
    }
  };
  const persistRef = useRef(persistRow);
  persistRef.current = persistRow;

  if (!stockists.length) {
    return (
      <section className="rounded-[22px] border border-emerald-100 bg-white p-4 shadow-xs">
        <h4 className="text-sm font-black text-slate-900">Daily purchase and return</h4>
        <p className="mt-2 text-[10px] text-slate-600">
          Add a Stockist in Setup with its fixed ticket rate first.
        </p>
      </section>
    );
  }

  const calculations = stockists.filter((party) => view === "table" || party.id === selectedPartyId).map((party) => ({
    party,
    row: rows[party.id] || blankRow(party.id),
    calculation: calculateRow(
      rows[party.id] || blankRow(party.id),
      party,
      tdsRateOn(workspace.organization,selectedDate),
    ),
  }));
  const totals = {
    purchase: sumValues(calculations.map(({ calculation }) => calculation.purchase)),
    morning: sumValues(calculations.map(({ calculation }) => calculation.morningReturn)),
    day: sumValues(calculations.map(({ calculation }) => calculation.dayReturn)),
    evening: sumValues(calculations.map(({ calculation }) => calculation.eveningReturn)),
    returned: sumValues(calculations.map(({ calculation }) => calculation.totalReturn)),
    net: sumValues(calculations.map(({ calculation }) => calculation.netPurchase)),
    payable: sumValues(calculations.map(({ calculation }) => calculation.payable)),
  };
  const sessions = (["MORNING", "DAY", "EVENING"] as const).map((session) => ({
    session,
    ...selectedSessionBalance(workspace, selectedDate, session),
  }));

  const returnMismatch=sessions.some(session=>session.waiting!==0n);
  const saveTable = async () => {
    if (batchRef.current || savingRef.current.size) return;
    const generation = viewRef.current;
    setLocalError(null);
    const visiblePartyIds = view === "table" ? stockists.map(({ id }) => id) : [selectedPartyId];
    const selected = visiblePartyIds.filter((id) => dirtyRef.current.has(id));
    batchRef.current = true;
    setBatchSaving(true);
    const deferRefresh=view==="table" && Boolean(onRefreshAfterTable);
    let attempted=false;
    try {
      for (const id of selected) {
        if (generation !== viewRef.current) break;
        attempted=true;
        await persistRef.current(id, true, deferRefresh);
      }
      if(deferRefresh && attempted)await onRefreshAfterTable?.();
    } finally {
      batchRef.current = false;
      setBatchSaving(false);
    }
  };

  return (
    <section className="space-y-3" aria-label="Daily stockist entry">
      <LotteryEntryToolbar date={selectedDate} dateLabel="Entry date for all stockists" onDate={setSelectedDate}
        view={view} onView={setView} />
      <StockistHelp />
        <div aria-label="Return reconciliation" data-mismatch={returnMismatch} className={`mt-3 rounded-xl border p-3 ${returnMismatch?'border-red-200 bg-red-50':'border-emerald-200 bg-emerald-50'}`}>
          <p className="text-[9px] font-bold uppercase">{inLanguage(language,'রিটার্ন মিলিয়ে দেখুন','रिटर्न मिलान','Return reconciliation')}</p>
          <p className="mt-1 text-[9px]">{returnMismatch?inLanguage(language,'অমিল আছে। তবুও স্টকিস্টের এন্ট্রি সেভ করা যাবে।','अंतर है। फिर भी स्टॉकिस्ट की प्रविष्टि सहेज सकते हैं।','Mismatch. Stockist entries can still be saved.'):inLanguage(language,'রিটার্ন মিলেছে।','रिटर्न मिल गया।','Returns match.')}</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {sessions.map(({ session, sellerReturn, stockistReturn, waiting }) => (
              <div key={session} className="rounded-lg bg-white/70 p-2 text-[8px] text-orange-900">
                <p className="font-black">{session === "MORNING" ? "Morning" : session === "DAY" ? "Day" : "Evening"}</p>
                <p>{inLanguage(language,'সেলার','सेलर','Seller')} {sellerReturn.toString()}</p>
                <p>{inLanguage(language,'স্টকিস্ট','स्टॉकिस्ट','Stockist')} {stockistReturn.toString()}</p>
                <p className="font-black">{inLanguage(language,'পার্থক্য','अंतर','Difference')} {waiting.toString()}</p>
              </div>
            ))}
          </div>
        </div>


      {view === "grid" && <div className="block rounded-[22px] border border-emerald-100 bg-white p-3 shadow-xs">
        <label
          htmlFor="daily-stockist-party"
          className="mb-1 block text-[9px] font-bold uppercase tracking-wide text-slate-500"
        >
          Stockist
        </label>
        <select
          id="daily-stockist-party"
          aria-label="Stockist"
          value={selectedPartyId}
          className={CONTROL_CLASS}
          onChange={({ target }) => setSelectedPartyId(target.value)}
        >
          {stockists.map(({ id, name }) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
      </div>}

      {localError && (
        <p role="alert" className="rounded-xl border border-orange-100 bg-orange-50 p-3 text-[10px] text-orange-800">
          {localError}
        </p>
      )}

      <section className="rounded-[22px] border border-emerald-100 bg-white p-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <h5 className="text-xs font-black text-slate-900">Stockist entry</h5>
          <div className="flex items-center gap-2">
            {view === "table" && <span className="inline-flex items-center gap-1 text-[9px] text-slate-500">Scroll sideways <ChevronDown className="h-3 w-3 -rotate-90" /></span>}

          </div>
        </div>
        {view === "grid" ? calculations.map(({ party, row, calculation }) => (
          <StockistGridCard key={party.id} party={party} row={row} calculation={calculation} update={updateRow}
            saving={saving.has(party.id)} />
        )) : <div className="mt-3 overflow-x-auto rounded-xl border border-emerald-100">
          <table className="lottery-sticky-party-table min-w-[1260px] border-collapse text-left text-[10px]">
            <thead className="bg-emerald-50 text-[8px] uppercase tracking-wide text-slate-600">
              <tr>
                {["Stockist", "Purchase", "Morning return", "Day return", "Evening return", "Total return", "Net purchase", "Amount", "Commission", "Payable change", "Status"].map((label) => (
                  <th key={label} className="border-b border-emerald-100 px-2 py-2 font-black">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {calculations.map(({ party, row, calculation }) => (
                <tr key={party.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="min-w-[150px] px-2 py-2">
                    <p className="font-black text-slate-900">{party.name}</p>
                    <p className="mt-1 text-[8px] text-slate-500">Rate {formatPaise(party.ticketRatePaise)} · TDS {formatPercentFromBasisPoints(tdsRateOn(workspace.organization,selectedDate))}</p>
                  </td>
                  {([
                    ["purchaseQuantity", "purchase"],
                    ["morningReturnQuantity", "morning return"],
                    ["dayReturnQuantity", "day return"],
                    ["eveningReturnQuantity", "evening return"],
                  ] as const).map(([field, label]) => (
                    <td key={field} className="min-w-[120px] px-2 py-2">
                      <input
                        aria-label={`${party.name} ${label}`}
                        inputMode="numeric"
                        value={row[field]}
                        onFocus={(event) => event.currentTarget.select()}
                        onChange={(event) => updateRow(party.id, field, event.target.value)}
                        className={CONTROL_CLASS}
                      />
                    </td>
                  ))}
                  <td className="px-2 py-3 font-black">{calculation.totalReturn.toString()}</td>
                  <td className="px-2 py-3 font-black">{calculation.netPurchase.toString()}</td>
                  <td className="px-2 py-3">{formatPaise(calculation.grossAmount)}</td>
                  <td className="min-w-[130px] px-2 py-2">
                    <input
                      aria-label={`${party.name} commission amount`}
                      inputMode="decimal"
                      value={row.commissionRupees}
                      onFocus={(event) => event.currentTarget.select()}
                      onChange={(event) => updateRow(party.id, "commissionRupees", event.target.value)}
                      className={CONTROL_CLASS}
                    />
                  </td>
                  <td className="px-2 py-3 font-black">{formatPaise(calculation.payable)}</td>
                  <td className="px-2 py-3 text-[8px] font-bold text-emerald-700">{stockistSaveStatus(saving.has(party.id),row)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-slate-50 font-black text-slate-900">
              <tr>
                <td className="px-2 py-2">Total</td>
                <td className="px-2 py-2">{totals.purchase.toString()}</td>
                <td className="px-2 py-2">{totals.morning.toString()}</td>
                <td className="px-2 py-2">{totals.day.toString()}</td>
                <td className="px-2 py-2">{totals.evening.toString()}</td>
                <td className="px-2 py-2">{totals.returned.toString()}</td>
                <td className="px-2 py-2">{totals.net.toString()}</td>
                <td colSpan={2} />
                <td className="px-2 py-2">{formatPaise(totals.payable)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>}
      </section>
      <div className="flex justify-end">
            <button
              type="button"
              disabled={batchSaving || saving.size > 0}
              onClick={() => void saveTable()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-emerald-600 px-3 text-[9px] font-bold text-white disabled:opacity-50"
            >
              <FilePenLine className="h-3 w-3" /> Save table
            </button>
      </div>
    </section>
  );
}


const stockistInputFields = [
  ["purchaseQuantity", "purchase"], ["morningReturnQuantity", "morning return"],
  ["dayReturnQuantity", "day return"], ["eveningReturnQuantity", "evening return"],
  ["commissionRupees", "commission amount"],
] as const;

function StockistInput({ party, row, field, label, update }: Readonly<{
  party: LotteryParty; row: StockistRow; field: typeof stockistInputFields[number][0]; label: string;
  update: (partyId: string, field: keyof StockistRow, value: string) => void;
}>) {
  return <input aria-label={`${party.name} ${label}`} inputMode={field === "commissionRupees" ? "decimal" : "numeric"}
    value={row[field]} onFocus={(event) => event.currentTarget.select()}
    onChange={(event) => update(party.id, field, event.target.value)} className={CONTROL_CLASS} />;
}

function StockistHelp(){return useTutorial()?<p className="mt-1 text-[10px] text-slate-600">Purchase adds stock. Stockist returns are independent of seller entry; differences are shown for reconciliation. Saving replaces the same day’s entry safely.</p>:null;}

function StockistGridCard({party,row,calculation,update,saving,historical=false}:Readonly<{
  party:LotteryParty;row:StockistRow;calculation:ReturnType<typeof calculateRow>;
  update:(partyId:string,field:keyof StockistRow,value:string)=>void;saving:boolean;historical?:boolean;
}>) {return <div className="mt-3 rounded-xl border border-emerald-100 p-3">
            <p className="font-bold">{party.name}</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {stockistInputFields.map(([field, label]) => (
                <label key={field}><span className="text-[10px]">{label}</span>
                  <StockistInput party={party} row={row} field={field} label={label} update={update} />
                </label>
              ))}
            </div>
            <p className="mt-2 text-[11px]">Total return {calculation.totalReturn.toString()} · Net purchase {calculation.netPurchase.toString()} · Payable {formatPaise(calculation.payable)}</p>
            {!historical && <p className="text-[10px]">{stockistSaveStatus(saving, row)}</p>}
          </div>;}

/** Same stockist visual fields; historical recorded rate and TDS are frozen. */
export function HistoricalStockistGrid({entry,party,row,onChange,readOnly}:Readonly<{
  entry:LotteryWorkspace["stockistEntries"][number];party:LotteryParty;row:StockistRow;
  onChange:(field:keyof StockistRow,value:string)=>void;readOnly:boolean;
}>) {
  const historicalParty={...party,ticketRatePaise:entry.unitRatePaise};
  return <fieldset disabled={readOnly} className="min-w-0 border-0 p-0"><StockistGridCard
    party={historicalParty} row={row} calculation={calculateRow(row,historicalParty,entry.tdsRateBps)}
    update={(_,field,value)=>onChange(field,value)} saving={false} historical/></fieldset>;
}
export function stockistHistoricalRow(entry:LotteryWorkspace["stockistEntries"][number]):StockistRow {
  return {partyId:entry.partyId,purchaseQuantity:entry.purchaseQuantity,morningReturnQuantity:entry.morningReturnQuantity,
    dayReturnQuantity:entry.dayReturnQuantity,eveningReturnQuantity:entry.eveningReturnQuantity,
    commissionRupees:paiseToRupeesInput(BigInt(entry.commissionPaise)),saved:true,correctionVersion:stockistCorrectionVersion(entry)};
}
export function stockistHistoricalCalculation(entry:LotteryWorkspace["stockistEntries"][number],party:LotteryParty,row:StockistRow) {
  return calculateRow(row,{...party,ticketRatePaise:entry.unitRatePaise},entry.tdsRateBps);
}
export type { StockistRow };
