import {useLotteryLanguage} from '../../../../../../src/lottery/language';
import {lotteryLabel} from '../../../../../../src/lottery/copy';

export function WorkspaceSectionTabs<T extends string>({
  ariaLabel,
  tabs,
  activeTab,
  onSelect,
}: Readonly<{
  ariaLabel: string;
  tabs: ReadonlyArray<readonly [T, string]>;
  activeTab: T;
  onSelect: (tab: T) => void;
}>) {
  const language=useLotteryLanguage();
  return (
    <div
      className="lottery-workspace-tabs flex flex-wrap gap-2 pb-1"
      aria-label={ariaLabel}
    >
      {tabs.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={activeTab === value}
          onClick={() => onSelect(value)}
          className={`shrink-0 rounded-xl px-3 py-2 text-[10px] font-bold ${activeTab === value ? "bg-emerald-600 text-white" : "border border-emerald-100 bg-white text-slate-600"}`}
        >
          {lotteryLabel(language,label)}
        </button>
      ))}
    </div>
  );
}

