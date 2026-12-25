# CP38-E — Daily Ledger signed-in and isolated preview control evidence

Actual current local Chromium 153: 12 central mobile/desktop tests PASS; 12 selected isolated preview test/profile pairs PASS (mobile/tablet/desktop), including two new preview cases. Earlier preview test authoring failed due exact label and detail rendering assumptions; corrected against actual DOM and rerun. No product source edits. The preview controls are scoped to the existing isolated sample-data host, not claimed as signed-in or physical Android proof.

| Control | Scenarios | Actual assertion | Source blob |
|---|---|---|---|
| `src/daily-ledger/DailyLedger.tsx#5b22a69853bf9f67` | ledger-preview-legacy-category-person-savings-01 | Expand Opening balance panel, opens exact Cash control. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#c04e4a30adf18f0f` | ledger-preview-legacy-category-person-savings-01 | Select Cash opening, exact form opens, Cancel preserves ₹2,050.00. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#704efd271506856e` | ledger-preview-legacy-category-person-savings-01 | Set savings amount 20 after bank transfer; savings becomes ₹20 and overall stays ₹2,050. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#8f233ba6230e7528` | ledger-preview-legacy-category-person-savings-01 | Home BankSavings onSet opens correct entry, exact savings and no total change. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#dbbe0f53d9907bc6` | ledger-preview-legacy-category-person-savings-01 | Toggle Add category opens custom name field; submitted exact category. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#cac6166dcf5f45e1` | ledger-preview-legacy-category-person-savings-01 | Fill Fixture travel category name, exact history readback. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#805cd575cec850c9` | ledger-preview-legacy-category-person-savings-01 | Reopen expense and select freshly saved legacy category label, cancel leaves balance. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#fed99049797e3d4b` | ledger-preview-legacy-category-person-savings-01 | Legacy CustomCategoryFields onToggle, persisted label reused; scoped legacy path, master selector remains unproved. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#d7b36cddbd196aff` | ledger-preview-legacy-category-person-savings-01 | Select category other before exact expense save and history. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#ccdd6fcbc0e5010b` | ledger-preview-legacy-category-person-savings-01 | Choose bank not cash for 12.50 and check exact overall balance. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#7ac26cf3f0eee004` | ledger-preview-legacy-category-person-savings-01 | Type Fixture bus ride description and exact row amount/category readback. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#cc8f6c338987eab0` | ledger-preview-legacy-category-person-savings-01, central-daily-r3-home-modules | Create Fixture person and actual R3 Historical fixture, exact restored person identity. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#2e76815fbf32dd9e` | ledger-preview-legacy-category-person-savings-01 | Save sample telephone and reopen exact value. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#59173011276f9ad8` | ledger-preview-legacy-category-person-savings-01 | Save sample address and reopen exact value. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/HouseholdPanel.tsx#1996ffb1fa24f2e4` | ledger-preview-legacy-category-person-savings-01 | People Add person opens form, save and readback exact person name, phone and address. | `a87c53ea99bb9815fe1c831c31ecc81a36d4b7a8` |
| `src/daily-ledger/DailyLedger.tsx#734ab28b5299d1ec` | central-daily-r3-home-modules | Actual R3 opening source select openingReceivable, exact historical date and non-cash postings. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#8115a016c9e763f9` | central-daily-r3-home-modules | Actual R3 prior opening due 42.05, exact 4205 and receivable/openingEquity postings. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#0307024e6468546e` | ledger-preview-legacy-category-person-savings-01 | Reports All transactions opens exact Fixture bus ride row and category/amount. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#a93ac3d8a0acb088` | ledger-accounting-09 | Select 2025/2026 budgets; exact amounts 42.25/350 and yearly monthly drilldown. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#fe77641704af19d1` | ledger-accounting-09 | Month fill 2026-02 and 2025-12, exact active totals; restore January by drilldown. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#2058a10bbfc4d28c` | ledger-accounting-08 | Expand and collapse bill summary, exact outstanding 850; partial/full settlements reconcile. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#461e7a1f40a86acc` | ledger-preview-related-recharge-01 | Choose electricity Bill type; later exact mobileRecharge selected after related save. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#640dc222b4edbfc3` | ledger-preview-related-recharge-01 | Select exact existing electricity ID; cancel related modal preserves that ID. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#4cac71f76c62de5e` | ledger-preview-related-recharge-01 | BillPaymentPicker exact existing ID and newly created mobile bill selection. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#86d942a9ef55a31b` | ledger-preview-related-recharge-01 | Select Monthly bills from Payment category and exact obligation picker appears. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#4091b3b6e754ab8c` | ledger-preview-related-recharge-01 | Record bill opens related modal; cancel preserves parent selection, intentional save selects new bill. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#5a7de0591a91e4be` | ledger-preview-related-recharge-01, central-daily-r3-home-modules | Related EntryForm cancel/no mutation and committed bill/person returned to parent; exact related data. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#b19392e07df9c2ff` | ledger-preview-related-recharge-01 | Enter Fixture mobile name; exact masked description read back. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#61c8159d63a1bb71` | ledger-preview-related-recharge-01 | Enter last 4 digits 4321, exact masked readback and obligation. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#5b1377aceb268bcf` | ledger-preview-related-recharge-01, central-daily-budget-r3 | Exact 30 Nov mobile due date and R3 23 Dec bill dueDate persisted. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |

30 new mappings: 830/1044, 214 remaining (184 ordinary +30 native). Local mapping evidence only; native/real Play/production certification separate.
