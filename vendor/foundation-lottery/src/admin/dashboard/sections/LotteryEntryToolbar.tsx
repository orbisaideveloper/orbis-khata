import { Grid2X2, List } from "lucide-react";
import { inLanguage } from "../../../../../../src/localize";
import { useLotteryLanguage } from "../../../../../../src/lottery/language";

export type LotteryEntryView = "grid" | "table";

export function LotteryEntryToolbar({ date, dateLabel, onDate, view, onView }: Readonly<{
  date: string;
  dateLabel: string;
  onDate: (value: string) => void;
  view: LotteryEntryView;
  onView?: (value: LotteryEntryView) => void;
}>) {
  const language = useLotteryLanguage();
  const grid = inLanguage(language, "গ্রিড ভিউ", "ग्रिड व्यू", "Grid view");
  const table = inLanguage(language, "টেবিল ভিউ", "टेबल व्यू", "Table view");
  return <div className="lottery-entry-toolbar" aria-label="Daily entry view">
    {onView ? <>
      <button type="button" aria-pressed={view === "grid"} onClick={() => onView("grid")}><Grid2X2 size={14} aria-hidden="true" />{grid}</button>
      <button type="button" aria-pressed={view === "table"} onClick={() => onView("table")}><List size={14} aria-hidden="true" />{table}</button>
    </> : <span><Grid2X2 size={14} aria-hidden="true" />{grid}</span>}
    <input aria-label={dateLabel} type="date" value={date} onChange={(event) => {
      if (event.target.value) onDate(event.target.value);
    }} />
  </div>;
}
