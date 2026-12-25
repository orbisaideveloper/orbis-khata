# CP38-B — Lottery opening/channel journeys and exact existing Khata assertions
No product runtime changes. Two new actual Chromium 153.0.8010.0 runs PASS on mobile and desktop, exact synthetic scoped service, no real ledger/customer writes. Existing unchanged bill/masters/production/reports/settlement scenarios reuse authenticated exact V37 Full Web #153, job 159467672545, both profiles PASS. The V37-to-remote base bot changed only the official PDF-link data file. CP37 and CP38-A did not modify these reused source/spec files. Mapping is an association to executed assertions, not a claim of all branches, deployed systems, or physical device acceptance.

| Control | Scenario | Assertion | Source blob |
|---|---|---|---|
| `src/lottery/PartyOpeningFields.tsx#442f00d999c809e4` | `central-lottery-opening-channels-01` | Change direction to advance and persist exact -12345 paise | `0fdd21361bb1076533b7df3cabe64522d731024b` |
| `src/lottery/PartyOpeningFields.tsx#f66c650a1e80232e` | `central-lottery-opening-channels-01` | Enter 123.45 and verify signed paise after save | `0fdd21361bb1076533b7df3cabe64522d731024b` |
| `src/lottery/PartyOpeningFields.tsx#1c9474dabe754590` | `central-lottery-opening-channels-01` | Persist exact opening date 2026-10-25 | `0fdd21361bb1076533b7df3cabe64522d731024b` |
| `src/lottery/LotteryPreferences.tsx#518f760d416866a7` | `central-lottery-opening-channels-01` | Enable Online/UPI and verify server setting | `9babf590df52c161d54a0320f0e1dc6aee543a3e` |
| `src/lottery/LotteryPreferences.tsx#d3b66aacad25afff` | `central-lottery-opening-channels-01` | Enable Cheque and verify server setting | `9babf590df52c161d54a0320f0e1dc6aee543a3e` |
| `src/lottery/LotteryCashDetails.tsx#d76744396899b212` | `central-lottery-opening-channels-01, central-lottery-money-period-01` | Back returns named bank, Bank, method list and closes; exact balance retained | `e0154aeb871eb57cc89dee11f8ddb3a2e5147c42` |
| `src/lottery/LotteryCashDetails.tsx#6199a8f368bbba13` | `central-lottery-opening-channels-01, central-lottery-money-period-01` | Open Cash/Bank methods and exact ₹50 Bank balance; older proof Cash ₹130 | `e0154aeb871eb57cc89dee11f8ddb3a2e5147c42` |
| `src/lottery/LotteryCashDetails.tsx#e03bc137d2838995` | `central-lottery-opening-channels-01` | Open UPI and Cheque; both show zero rows and return to ₹50 Bank | `e0154aeb871eb57cc89dee11f8ddb3a2e5147c42` |
| `src/lottery/LotteryCashDetails.tsx#4c4bfa7756b44218` | `central-lottery-opening-channels-01` | Open named Test folder; zero rows and restore Bank on Back | `e0154aeb871eb57cc89dee11f8ddb3a2e5147c42` |
| `src/lottery/CommissionStatement.tsx#6e3a88252b3f0985` | `central-lottery-opening-channels-01` | Tap dated commission row; exact Seller ₹40; both back levels verified | `741b4fed111f922de8ae099fbd0a05d9cd140b07` |
| `src/demo/InvoicePage.tsx#c166b56ff8b76c7e` | `central-production-01` | Send to production checked; invoice-save production true and no duplicate | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#673e985b56a93aa9` | `central-production-01` | Rate 50 entered; same purchase saved and produced unit cost ₹50/litre | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/Dashboard.tsx#ab3316eaee8b6aae` | `central-business-reports-01` | Home daily summary opens report and exact bill count/profit | `48c24da8fe730a6f6590b41568949979abb332b4` |
| `src/demo/Dashboard.tsx#464817c63da5a15f` | `central-bill-advance-01, central-production-01` | Sale and Purchase shortcuts open actual signed-in bill forms, verify exact saves | `48c24da8fe730a6f6590b41568949979abb332b4` |
| `src/demo/Dashboard.tsx#e3775cd956ba690b` | `central-masters-01` | Parties 0 opens correct company-scoped party page and creates test party | `48c24da8fe730a6f6590b41568949979abb332b4` |
| `src/demo/DemoWorkspace.tsx#24e3a4da271f5544` | `central-masters-01` | Select second company, reload retains same ID; item and party writes scoped to second | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#1205685f06f8ad20` | `central-masters-01` | Item save/edit refreshes list and exact rate after reload | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#b611cd0f04d3cbfe` | `central-masters-01` | Party save/edit/delete refreshes exact selected company list | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#3ae4c703a2ed3048` | `central-production-01` | Production output save refreshes exact cost and new history batch | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#d1d1e4e43893e966` | `central-production-01` | Save Settings toggles production availability, menu updates | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/accounting/RecordLines.tsx#b1d1ef52ea59eb9d` | `central-bill-share-01` | Historical line quantity 3 recalculates ₹150; Escape leaves original bill unchanged | `0e99650b5cadfd8a1637283aee2c5532d4ccc088` |
| `src/accounting/RecordSettlement.tsx#97595c42543be36b` | `central-bill-share-01` | Received/paid 40, exact remaining ₹105; Escape no correction | `006b9996b4b620e8ae3ddeb401bf8e76f2d48c6a` |

Added 22 mappings: 765/1044 distinct, 279 gaps (249 ordinary, 30 native). Three previous OMAIR unrelated orphan associations remain. Existing physical Android and actual Play update remain separately unverified. No application source changes in CP38-B; no new GitHub CI or signed APK.
