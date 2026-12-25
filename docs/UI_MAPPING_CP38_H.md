# CP38-H — isolated legacy Accounting component

Standalone actual React component in DEV-only fixture (not ordinary signed-in app routing, not physical Android, not production DB). No CSS override of product navigation; component is mounted directly as its existing standalone interface. Chromium 153 mobile/desktop 2/2 PASS. Canonical build passed before test-only locator corrections; prod dist excludes the harness. 49/49 targeted existing Accounting, boundaries and WorkspaceSettings tests PASS. First authoring attempts interrupted after recorded nested-label locator waits; corrected selectors by the exact existing input names, not financial assertions.

| Control | Feature | Exact assertion | Source blob |
|---|---|---|---|
| `src/accounting/Accounting.tsx#aed21623ee280be3` | KB-COMPANY | Review lock disables company switch, completion unlocks. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#15a2f7b9066ce871` | KB-REPORTS | Standalone Parties navigation and review lock disable nav. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#a395e747d1ff021d` | KB-REPORTS | Date range filters produce exact company/from/to and offset zero. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#9bb20ca115b948fb` | KB-REPORTS | Refresh reruns existing scoped report. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#2b3acc5a79421579` | KB-RECEIVE-PAY | Confirm and retry exact same receipt operation; success clears pending. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#b019c453d6830650` | KB-RECEIVE-PAY | Edit reviewed receipt restores exact amount before re-review. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#e53f66ebac5497a4` | KB-RECEIVE-PAY | Cancel review before mutation leaves post count zero. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#5e53a2f7288bddb3` | KB-RECEIVE-PAY | Receive money action opens eligible distinct customer entry. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#11e36d6ecc542fa0` | KB-RECEIVE-PAY | Review form sends exact paise and scoped payload only on confirmation. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#d0fbd5f5977c90a5` | KB-RECEIVE-PAY | Eligible customer dropdown excludes supplier. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#60f2a36f0f72eeb7` | KB-RECEIVE-PAY | Exact 1200.25 entry confirmed as 120025 paise. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#325b0c5441d1123b` | KB-RECEIVE-PAY | Date 2026-01-05 sent exactly. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#12e05c83e95230ed` | KB-RECEIVE-PAY | Bank selection reflected in exact payment command. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#2503d153010f114f` | KB-RECEIVE-PAY | Reference trimmed to R-1. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#023f0e3ba9088ddc` | KB-CORRECTION | Receipt note trimmed; reversal reason exact. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#2dc3d6357fcb309e` | KB-RECEIVE-PAY | Review displays amount, no posting before confirm. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#26effb53068e8242` | KB-RECEIVE-PAY | Cancel entered receipt before review produces no post. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#a9f2a523ad53dbc0` | KB-MASTERS | Standalone Add party opens RecordForm. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#471aca03de906ff5` | KB-MASTERS | Party creation callback rereads list and exact new party visible. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#fcd8e48739b795b6` | KB-MASTERS | Both-kind selection submitted exactly after same command retry. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#ca5c751d92909306` | KB-REPORTS | Customer click changes scoped party and returns to ledger. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#d75cb5aa0792eed8` | KB-REPORTS | Selector applies supplier filter then clears to all. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#c2e8e8ac52327e37` | KB-REPORTS | Historical ID disclosure exact original voucher identity. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#bb98428030c4240d` | KB-CORRECTION | Reverse uses exact original ID and amount, reason; no separate amount entry. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#ea587c6a4f02b798` | KB-REPORTS | Previous starts disabled and returns from offset 50 to 0. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#21cb36084f2336a6` | KB-REPORTS | Next goes to offset 50 and is disabled there. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |

26 new mappings; 882/1044 (84.5%), 162 gaps (132 ordinary/standalone and 30 native). Legacy product feature reachability itself not certified, no runtime behavior changes.
