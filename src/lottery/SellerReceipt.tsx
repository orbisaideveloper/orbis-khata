import {BankFolder} from "./BankFolder";
import { accountingBusinessDate } from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate";
import { useRef, useState } from "react";
import type {
  LotteryParty,
  LotteryWorkspace,
} from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes";
import {
  formatPaise,
  rupeesToPaise,
} from "../../vendor/foundation-lottery/src/admin/models/lotteryAccountingMoney";
import { sellerDayBalance } from "./seller-balance";
import { useLotteryLanguage } from "./language";
import { inLanguage } from "../localize";
const baseMethods = [
  ["cashPaise", "Cash"],
  ["pwtPaise", "PWD"],
  ["bankPaise", "Bank"],
] as const;
export const blankReceiptDraft = {
  amounts: { cashPaise: "", pwtPaise: "", bankPaise: "", upiPaise: "", chequePaise: "" },
  bankChannel: "",
};
export type SellerReceiptDraft = typeof blankReceiptDraft;

const receiptMethods = (organization: LotteryWorkspace["organization"]) => [
  ...baseMethods,
  ...(organization.paymentOptions?.upi ? [["upiPaise","UPI"] as const] : []),
  ...(organization.paymentOptions?.cheque ? [["chequePaise","Cheque"] as const] : []),
];

export function sellerReceiptInput(organization: LotteryWorkspace["organization"], draft: SellerReceiptDraft) {
  const methods = receiptMethods(organization);
  const parsed = methods.map(([key]) => rupeesToPaise(draft.amounts[key] || "0"));
  const active = new Set<string>(methods.map(([key])=>key));
  const unavailable = Object.entries(draft.amounts).some(([key,value])=>!active.has(key)&&rupeesToPaise(value||"0")!=="0");
  return {
    valid: !unavailable && parsed.every(value => value !== null),
    entered: parsed.reduce<bigint>((sum, value) => sum + BigInt(value ?? 0), 0n),
    methodSplit: Object.fromEntries(methods.map(([key], index) => [key, parsed[index]])),
    bankChannel: draft.bankChannel,
  };
}

export function SellerReceipt({
  workspace,
  party,
  day,
  bill,
  postedOnly = false,
  disabled,
  onSave,
  embedded,
}: Readonly<{
  workspace: LotteryWorkspace;
  party: LotteryParty;
  day: string;
  bill: bigint;
  postedOnly?: boolean;
  disabled: boolean;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  embedded?: { draft: SellerReceiptDraft; onChange: (draft: SellerReceiptDraft) => void };
}>) {
  const methods = receiptMethods(workspace.organization);
  const language = useLotteryLanguage();
  const l = (bn: string, en: string, hi: string) => inLanguage(language, bn, hi, en);
  const [localDraft, setLocalDraft] = useState(blankReceiptDraft);
  const draft = embedded?.draft ?? localDraft;
  const setDraft = embedded?.onChange ?? setLocalDraft;
  const { amounts, bankChannel } = draft;
  // Never hide recovered values for a payment method disabled since they were entered.
  const inactive = ([["upiPaise","UPI"],["chequePaise","Cheque"]] as const).filter(([key])=>
    !methods.some(([active])=>active===key) && rupeesToPaise(amounts[key]||"0")!=="0");
  const displayedMethods=[...methods,...inactive];
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState("");
  const { valid, entered, methodSplit } = sellerReceiptInput(workspace.organization, draft);
  const totals = sellerDayBalance(workspace, party, day, bill, postedOnly);
  async function receive() {
    if (locked.current) {
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await onSave({
        organizationId: workspace.organization.id,
        partyId: party.id,
        occurredAt: day,
        direction: "RECEIPT",
        bankChannel,
        totalAmountPaise: entered.toString(),
        methodSplit,
      });
      setLocalDraft({...blankReceiptDraft, bankChannel});
    } catch (cause) {
      if (cause instanceof Error && cause.message === "SELLER_ENTRY_NOT_SAVED") {
        setError(l(
          "বিক্রির সারি সেভ হয়নি। সারির সেভ বার্তাটি দেখে আবার চেষ্টা করুন।",
          "The seller row could not be saved. Check the row’s save message and retry.",
          "बिक्री की पंक्ति सहेजी नहीं गई। पंक्ति का संदेश देखें और फिर कोशिश करें।",
        ));
        return;
      }
      setError(
        l(
          "আদায় সেভ হয়নি। আবার চেষ্টা করুন।",
          "Receipt not confirmed. Retry to save safely.",
          "प्राप्ति की पुष्टि नहीं हुई। फिर कोशिश करें।",
        ),
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="seller-receipt" aria-label={`${party.name} receipt`}>
      <dl>
        <div>
          <dt>{l("আজকের বিল", "Today’s bill", "आज का बिल")}</dt>
          <dd>{formatPaise(bill)}</dd>
        </div>
        {totals.last && (
          <div>
            <dt>
              {l("শেষ আদায়", "Last receipt", "पिछली प्राप्ति")} ·{" "}
              {accountingBusinessDate(totals.last.occurredAt)}
            </dt>
            <dd>{formatPaise(totals.last.totalAmountPaise)}</dd>
          </div>
        )}
        <div>
          <dt>{l("আগের ব্যালেন্স", "Old balance", "पुराना शेष")}</dt>
          <dd>{formatPaise(totals.old)}</dd>
        </div>
        <div>
          <dt>{l("মোট পাওনা", "Total due", "कुल लेना है")}</dt>
          <dd>{formatPaise(totals.total)}</dd>
        </div>
        <div>
          <dt>{l("আজ আদায় হয়েছে", "Received today", "आज प्राप्त")}</dt>
          <dd>{formatPaise(totals.received)}</dd>
        </div>
      </dl>
      <fieldset disabled={disabled || busy}>
        <legend>{l("এখন আদায়", "Receive now", "अभी प्राप्त करें")}</legend>
        <div className="receipt-methods">
          {displayedMethods.map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                aria-label={`Receipt ${label}`}
                inputMode="decimal"
                placeholder="0.00"
                value={amounts[key]}
                onChange={(e) =>
                  setDraft({ ...draft, amounts: { ...amounts, [key]: e.target.value } })
                }
              />
            </label>
          ))}
        </div>
        {inactive.length>0 && <p role="alert">{l("আগের আদায়ে বন্ধ পেমেন্ট পদ্ধতির অঙ্ক আছে। সেভের আগে যাচাই করুন।","A recovered amount uses a disabled payment method. Review it before Save.","पुरानी प्राप्ति में बंद भुगतान विधि है। सेव से पहले जाँचें।")}</p>}
        <BankFolder organization={workspace.organization} value={bankChannel} onChange={value => setDraft({ ...draft, bankChannel: value })}/>
        {!embedded && <button
          type="button"
          disabled={!valid || entered <= 0n}
          onClick={() => void receive()}
        >
          {busy
            ? l("সেভ হচ্ছে…", "Saving…", "सहेज रहे हैं…")
            : l("আদায় সেভ করুন", "Save receipt", "प्राप्ति सहेजें")}
        </button>}
      </fieldset>
      <div className="receipt-balance">
        <span>{l("ক্যারি ফরওয়ার্ড", "Carry forward", "आगे का शेष")}</span>
        <strong>{formatPaise(totals.balance - entered)}</strong>
      </div>
      {error && <output role="alert">{error}</output>}
    </section>
  );
}
