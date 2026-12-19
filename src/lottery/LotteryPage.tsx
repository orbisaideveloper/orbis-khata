import { OrbisTextMark } from "../brand/OrbisTextMark";
import type { ReactNode } from "react";
import { LotteryLanguage } from "./language";
import { ModulePicker, type ModuleTarget } from "../ModulePicker";
import { LotteryAccountingWorkspace } from "../../vendor/foundation-lottery/src/admin/dashboard/sections/LotteryAccountingWorkspace";
import type { Language } from "../i18n";
import { inLanguage } from "../localize";
import { androidLocalFirst } from "../native-local/route";
import "./lottery.css";
export default function LotteryPage({
  owner,
  language,
  onSelect,
  controls,
}: Readonly<{
  owner: string;
  language: Language;
  onSelect: (module: ModuleTarget) => void;
  controls?: ReactNode;
}>) {
  return (
    <section
      className="lottery-module"
      aria-label={inLanguage(
        language,
        "লটারি হিসাব",
        "लॉटरी हिसाब",
        "Lottery accounts",
      )}
    >
      <header className="module-heading">
        <div className="lottery-header-controls">{controls}</div>
        <h1 className="lottery-brand"><OrbisTextMark />{' '}<span>{inLanguage(language, "লটারি", "लॉटरी", "Lottery")}</span></h1>
        <ModulePicker
          language={language}
          active="lottery"
          onSelect={onSelect}
        />
      </header>
      <LotteryLanguage.Provider value={language}>
        <LotteryAccountingWorkspace
          key={owner}
          allowDeviceFinalize={androidLocalFirst()}
          autoPostSettledRows={androidLocalFirst() && import.meta.env.VITE_KHATA_SELLER_AUTOPOST_TEST === "true"}
          localScope={{ ownerKind: "PUBLIC_USER", ownerId: owner }}
        />
      </LotteryLanguage.Provider>
    </section>
  );
}
