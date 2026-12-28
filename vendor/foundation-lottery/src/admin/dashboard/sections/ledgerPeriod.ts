import { accountingToday } from "../../models/lotteryAccountingBusinessDate";
import { lotteryBusinessMetrics } from "../../models/lotteryAccountingBusinessMetrics";

export type LedgerPeriod = "today" | "7d" | "10d" | "month" | "year" | "custom";

export const businessDateToday = accountingToday;

export function addDays(day: string, days: number) {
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

export function periodBounds(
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

export const periodBusinessMetrics = lotteryBusinessMetrics;
