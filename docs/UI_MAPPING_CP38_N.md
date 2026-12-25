# CP38-N — standalone expense profile

Actual DEV-only isolated demo ledger, central mobile/desktop 2/2 PASS, 42/42 existing unit PASS. Initial locator waited for a collapsed manage-categories details after pending save remounted it; corrected test navigation to reopen after confirmed save, not runtime code or assertion. Zero external requests and actual in-memory expense report unchanged.

| Control | Exact assertion | Source blob |
|---|---|---|
| `src/expense-profiles/ExpenseProfiles.tsx#441290201d34512b` | Back returns to account list after all writes, no new state change. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |
| `src/expense-profiles/ExpenseProfiles.tsx#8c1c5cc8b678f67c` | Dismiss prompt no creation, explicit create two uniquely identified categories. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |
| `src/expense-profiles/ExpenseProfiles.tsx#903e07f454a2fb96` | Open Manage categories; reopen after pending save remount. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |
| `src/expense-profiles/ExpenseProfiles.tsx#6b318ef367bf463a` | Cancelled rename unchanged; confirmed Utilities→Power keeps ID. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |
| `src/expense-profiles/ExpenseProfiles.tsx#63d410988f3d03f7` | Used Power category disabled; second confirmation cancelled then only unused Salary removed. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |
| `src/expense-profiles/ExpenseProfiles.tsx#8aaacf9dd6e1f51c` | Cancelled name ignored; confirmed Power account exact name and ₹125.50 scheduled amount. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |
| `src/expense-profiles/ExpenseProfiles.tsx#e471b200d06ef916` | Explicit non-default category ID kept; no cash/expense postings before payment. | `3bf263de78abcc50d81c3b59cea02e4c12d04a22` |

7 additional mappings; 963/1044 (92.2%), 81 gaps (51 ordinary/standalone + 30 native). No business code changes.
