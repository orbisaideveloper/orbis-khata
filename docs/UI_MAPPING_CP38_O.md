# CP38-O — Daily Ledger preview bill, budget and history controls

Actual compiled isolated preview browser mobile/tablet/desktop: 9/9 PASS, 111/111 existing unit PASS. The initial loan test tried to select an already automatically selected party using an exact label; reviewed actual trace and verified selected option instead, used real Back to history label. No runtime changes or weakened financial assertions.

| Control | Scenario | Exact assertion | Source blob |
|---|---|---|---|
| `src/daily-ledger/DailyLedger.tsx#8f2ca9c76477ea17` | ledger-preview-budget-recurring-correction-01 | Cancelled custom budget ignored; confirmed label and limit ₹123.45. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#ad630c90d25e1c4e` | ledger-preview-budget-recurring-correction-01 | Add category opens correct budget form. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#a6582f6afe7944a0` | ledger-preview-budget-recurring-correction-01 | Recurring monthly day 31 saved and shown. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/HouseholdPanel.tsx#742099171a78341e` | ledger-preview-budget-recurring-correction-01 | Cancel keeps occurrence unissued; explicit create once consumes action and cash unchanged. | `a87c53ea99bb9815fe1c831c31ecc81a36d4b7a8` |
| `src/daily-ledger/HouseholdPanel.tsx#32dd70bb09dbeedf` | ledger-preview-budget-recurring-correction-01 | Reverse original ₹100 then exact corrected ₹75, remaining ₹775. | `a87c53ea99bb9815fe1c831c31ecc81a36d4b7a8` |
| `src/daily-ledger/DailyLedger.tsx#fa554f4b67fb197b` | ledger-preview-budget-recurring-correction-01 | Expand actual entry details and verify stable UUID and exact amount. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#1996ffb1fa24f2e4` | ledger-preview-loan-history-deletion-01 | Non-quick loan Add person opens related dialog; cancelled person absent; saved person automatically selected. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#fb236f242ce9f045` | ledger-preview-loan-history-deletion-01 | Escape keeps nested dialog open and explicit cancel leaves original party choices. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#357816efd3f154c0` | ledger-preview-loan-history-deletion-01 | Hidden delete date locked to original on cancel and confirm. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#95010f5d7dc62ae9` | ledger-preview-loan-history-deletion-01 | Click ₹45 linked amount and open exact person; back restores journal. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#3115a7c4533f3096` | ledger-preview-loan-history-deletion-01 | History onPerson and onDelete proven; onEdit previously exercised by ledger-accounting-04. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/HouseholdPanel.tsx#5bf95ffd1462f7d2` | ledger-preview-unpaid-bill-correction-01 | Unpaid bill reversal explicit and off-wallet; cancel preserves bill. | `a87c53ea99bb9815fe1c831c31ecc81a36d4b7a8` |
| `src/daily-ledger/HouseholdPanel.tsx#880e1e73a57b35b9` | ledger-preview-unpaid-bill-correction-01 | Correct reversed ₹850 bill to ₹800, no second correction and cash unchanged. | `a87c53ea99bb9815fe1c831c31ecc81a36d4b7a8` |

13 further controls; 976/1044 (93.5%), 68 gaps (38 ordinary/standalone +30 native). Preview sample ledger only. No production or Android device claim.
