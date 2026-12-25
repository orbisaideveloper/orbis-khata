# CP38-Q — ordinary signed-in read recovery and report shortcut

Actual ordinary central app with isolated synthetic read gateway, mobile/desktop 2/2 PASS for initial case and extended 2/2 PASS covering both LedgerExplorer retry occurrences. Existing 18/18 unit PASS. Exact scoped dates, company, party and no writes; no live or native acceptance.

| Control | Assertion | Source blob |
|---|---|---|
| `src/demo/Dashboard.tsx#01ecf44f8ee7e21a` | Retry dashboard read after synthetic failure; no stale amount, exact same company and range. | `48c24da8fe730a6f6590b41568949979abb332b4` |
| `src/demo/DemoWorkspace.tsx#9be9abb2b8e03415` | Failed overview Yesterday read retry sends exact scoped request and restores selected due list. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#1ad96c5e2bb5b25e` | Home from failed Today overview restores dashboard with no stale amounts. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#dd770482de2c522a` | Actual scoped all-ledgers report shortcut opens Business Reports. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/accounting/LedgerExplorer.tsx#3c826329a7d045d0` | Both failed list and party-specific read retry; exact party/company and ₹80 shown. | `668ee96ccbf214f480c8bd7b6477b3f9a83f9947` |

5 extra browser mappings: 981/1044 (94.0%), 63 original gaps (33 ordinary and 30 physical native with separately verified host-test links); 1011/1044 total test links (96.8%).
