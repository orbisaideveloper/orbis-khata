# CP38-S — standalone owner contacts, precise rates, print/share and recent bills

Actual DEV-only owner components: 4/4 Chromium mobile/desktop PASS and 29/29 unit PASS. Synthetic navigator contacts and share target, print intercepted at actual iframe boundary. No real contacts, dial, sharing, records or persistence; direct components not signed-in physical device proof. First run passed, final fixture type-aligned report structure and reran locally.

| Control | Assertion | Source blob |
|---|---|---|
| `src/demo/PartyPhone.tsx#7336872ded5e983a` | Invalid link suppressed, exact sanitized tel URL; click intercepted before dial. | `11a5ccac0c63e8cdb01869c0953c4669c65d3884` |
| `src/demo/PartyPhone.tsx#1ffa4303527f1452` | Mock browser contacts abort leaves value, explicit next selection exact number. | `11a5ccac0c63e8cdb01869c0953c4669c65d3884` |
| `src/lottery/PartyOpeningFields.tsx#bed5f1b9b7e877c0` | Browser contact chooser failure and retry callback exact second fixture number. | `0fdd21361bb1076533b7df3cabe64522d731024b` |
| `src/accounting/RecordLines.tsx#48af3475194ad2c9` | Rate focus exact 30.54054054, blur rounds display only, edit 31.125 and exact ₹1151.63. | `0e99650b5cadfd8a1637283aee2c5532d4ccc088` |
| `src/accounting/PartyLedger.tsx#fece7b0417068c21` | Actual generated PDF captured at mock browser share boundary, correct title and PDF magic. | `ff04d43062836cd0a97286739384903c9b8fdf75` |
| `src/accounting/PartyLedger.tsx#7087ab58c56393ef` | Actual print HTML captures exact scoped party, FIX-1 and ₹1130; iframe removed. | `ff04d43062836cd0a97286739384903c9b8fdf75` |
| `src/demo/PartyActivity.tsx#137296db04bff927` | Failed recent read and exact scoped retry offsets 0/0/50 finds active bill without writes. | `769f8640d4a10dfe1b7ffb73a940a8dc1b9b0e7d` |

7 extra browser mappings: 994/1044 (95.2%); 50 original gaps = 20 ordinary and 30 physical native (host mappings present); 1024/1044 total test links (98.1%).
