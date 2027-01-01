import { useLotteryLanguage } from '../../../../../../src/lottery/language';
import { lotteryLabel } from '../../../../../../src/lottery/copy';
import { type LotteryWorkspace } from "../../models/lotteryAccountingTypes";
import { useState } from "react";
import { type LedgerPeriod, businessDateToday, periodBounds, periodBusinessMetrics } from "./ledgerPeriod";
import { lotteryPriorityBalances } from "../../../../../../src/lottery/priority-balances";
import { SectionCard, Button, Metric, InlineNotice } from "./AccountingControls";
import { formatPaise } from "../../models/lotteryAccountingMoney";


export function AiCard({ title, text }: Readonly<{ title: string; text: string }>) {
  const language=useLotteryLanguage();
  return (
    <div className="rounded-xl border border-violet-100 bg-linear-to-br from-violet-50 to-white p-3">
      <p className="text-[8px] font-black uppercase text-violet-700">{lotteryLabel(language,title)}</p>
      <p className="mt-1 text-[9px] font-bold text-slate-700">{lotteryLabel(language,text)}</p>
    </div>
  );
}

export function AiPanel({ workspace }: Readonly<{ workspace: LotteryWorkspace }>) {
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
