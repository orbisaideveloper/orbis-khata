# CP38-D — Browser audit history and commission paging

Actual Chromium 153.0.8010.0 mobile/desktop 2/2 PASS (3.4s, 3.3s), scoped component/domain tests 5/5 PASS in 3 files, TypeScript + Vite/PWA build PASS. Authenticated owner simulated in isolated fixture (actual bundled UI + real transport, synthetic cloud history replies using existing response contract); do not claim live PostgreSQL/real data proof. Posted accounting remains unchanged. No runtime modifications.

Scenario: `central-lottery-history-pagination-01`.

| Control | Assertion | Source blob |
|---|---|---|
| `src/lottery/LotteryWorkspaceHistory.tsx#e7c21435daa86311` | Open Audit and ledger history summary via actual Ledger tab. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#910c11104c34e9db` | Submit search exact query and organization; first-page reset. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#03a9615dc50098d2` | Change to ledger resets old audit rows and export; exact next request kind. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#2f6f027d7d3549c0` | Enter payment query; all five exact scoped reads use it. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#0a59931fa9e60828` | Search opens first page, toggled kind search opens exact ledger. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#a6a40dddf7bcb75c` | Stale revision fails closed; retry resets to first page. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#9ec90d0dbc514922` | Expand audit row and assert exact JSON content. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#539ede6a480e7d74` | Actual download name and parsed selected second-page JSON exact. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/LotteryWorkspaceHistory.tsx#32d7bb7b8cf7df17` | Click Next; exact revision/ordinal then stale protection and exhausted next absent. | `35ebeca13a86548f17adb0d3d724410f67c2fa96` |
| `src/lottery/CommissionStatement.tsx#7d09a5d07f030680` | Previous from 10-row second page restores exact first 50 dates and disables at start. | `741b4fed111f922de8ae099fbd0a05d9cd140b07` |
| `src/lottery/CommissionStatement.tsx#f4ee319fcfbc4b13` | Next shows exact final ten dates, disables at end, full totals unchanged. | `741b4fed111f922de8ae099fbd0a05d9cd140b07` |

11 additional mapped; 800/1044, 244 remaining (214 ordinary, 30 native).
