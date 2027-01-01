import type React from "react";
import {lotteryLabel} from '../../../../../../src/lottery/copy';
import {useLotteryLanguage} from '../../../../../../src/lottery/language';
import {useTutorial} from '../../../../../../src/tutorial';

export const LIGHT_CARD =
  "rounded-[22px] border border-emerald-100/90 bg-linear-to-br from-white via-emerald-50/20 to-orange-50/35 p-4 shadow-[0_10px_28px_rgba(15,68,50,0.055)]";
export const SOFT_BUTTON =
  "rounded-xl border border-emerald-100 bg-white px-3 py-2 text-[10px] font-bold text-slate-600";
export const ACTIVE_BUTTON =
  "rounded-xl border border-emerald-200 bg-linear-to-r from-emerald-100 to-orange-100 px-3 py-2 text-[10px] font-black text-emerald-900";

export function Metric({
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

export function InlineNotice({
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

export function SectionCard({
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

export function Button({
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
