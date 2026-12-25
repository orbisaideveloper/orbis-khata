# CP38-R — nested legacy Accounting controls

Actual DEV-only legacy Accounting with synthetic gateway, mobile/desktop 2/2 PASS; existing 79/79 unit PASS. Initial test expected child save message after parent reload remounted the child; corrected fixture to return exact saved expense row and assert readback and parent refresh. No runtime change or assertion weakened.

| Control | Assertion | Source blob |
|---|---|---|
| `src/accounting/Accounting.tsx#6d79580ba8231fc8` | Settings save once, actual browser navigation reload and saved preference readback. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#f723028bf5a09f83` | Inventory review locks company and nav; cancel no write, successful item exact and parent report reload. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#3587428ed7b798fe` | Ledger shortcut opens stock panel. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#47bd2e5bcc165fa2` | Stock shortcut returns to independent Ledger. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#3d775688e7a3380e` | Expense review locks company/navigation; exact ₹21.25 bank expense then parent report reload and unlock. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Expenses.tsx#564301577908e022` | Explicit retry after failed report, reads recovered and exact expense save. | `c7e962e75605d88bcbda995f5716821a547e114e` |

6 extra browser mappings: 987/1044 (94.5%); 57 original gaps = 27 ordinary and 30 physical native (separate host links); 1017/1044 test links (97.4%).
