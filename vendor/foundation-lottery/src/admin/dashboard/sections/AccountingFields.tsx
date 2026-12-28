import { type LotteryExpenseCategory } from "../../models/lotteryAccountingTypes";


export const CONTROL =
  "w-full rounded-xl border border-emerald-100 bg-white px-3 py-2.5 text-xs text-slate-800 outline-hidden placeholder:text-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100";

export function EntryDateField({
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

export function ExpenseCategorySelect({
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
