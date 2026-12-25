# CP38-G — actual scoped company management

Actual signed-in synthetic browser gateway; Chromium 153 mobile and desktop 2/2 PASS, application build passed. No live accounts, no product source change.

| Control | Exact assertion | Source blob |
|---|---|---|
| `src/accounting/Accounting.tsx#b213d0ed4df76069` | Read error displayed; Retry reloads company list. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#ffd648395fb25173` | Confirmed restore refreshes list and original ID becomes selectable. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#e2ae523f920e75ef` | Company change from first to second; subsequent created company selected by exact ID. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#4fae4343dbc9b4c8` | Open new company form, cancel then reopen. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#d92c17819de82a6f` | Create callback selects returned company ID and list includes trimmed new name. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#63435458783a62c9` | Submit create form with controlled synthetic actor; first failure and exact same retry payload. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#a25120c661fbc369` | Company name field entered and trimmed; disabled after failed command to prevent altering pending identity. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#109000fec8f5b4dd` | Create / Retry submits exact same command and creates once. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#2dde82d66d7415c2` | Cancel new company form without any create request. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/WorkspaceSettings.tsx#b63f7611f4bc1cb7` | Retirement requires two confirmations and typed exact name; wrong name causes no mutation. | `c907d48ab73a13338277299bbc564a9a8cef4e3d` |
| `src/accounting/WorkspaceSettings.tsx#7b8d4ba6aa94fdaf` | Open deleted companies disclosure and see exact expiry date. | `c907d48ab73a13338277299bbc564a9a8cef4e3d` |
| `src/accounting/WorkspaceSettings.tsx#e65a34b00dadbd13` | Restore dismissal causes no write, failed restoration stays visible, retry restores exact ID. | `c907d48ab73a13338277299bbc564a9a8cef4e3d` |
| `src/demo/DemoWorkspace.tsx#f9a42a5575907f2c` | Actual signed-in workspace routes to Accounting company page and selected ID flows back to Settings. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#47f90d9f5d144368` | Actual home Create / switch company entry opens company page. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |

14 new mapped controls, 856/1044 (82.0%), 188 gaps (158 ordinary, 30 native). Component-only and physical branches remain separate; no claim of real database certification.
