# CP38-M — flag-specific legacy demo master edit

Actual DEV-only isolated demo-mode Vite service on 4190, actual product components and in-memory demo store. Central mobile and desktop 2/2 PASS, existing tests 105/105 PASS. No external network or customer records. Dedicated test server only; compiled preview/normal central service unchanged. Shared create/edit fields have CP38-I actual create evidence and CP38-M actual edit evidence.

| Control | Exact assertion | Source blob |
|---|---|---|
| `src/accounting/Accounting.tsx#7be7381f53c2765b` | Demo-only edit opens target party. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#22a505dfd429509d` | Submit exact new name; same party ID and opening receivable. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#cc8f6c338987eab0` | Fill name twice; cancelled name never saved. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#1927bb45a8debc0d` | Confirmation changes name only; ₹900 retained. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/accounting/Accounting.tsx#352c1f964cb61a43` | Cancel retains party. | `944768e2924a1d38bfa69bb5c4aad31abe337dc6` |
| `src/inventory/Inventory.tsx#cc8f6c338987eab0` | Create (CP38-I) and demo edit (CP38-M) both exercised; cancellation and rename. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#86d8ac48f33bce3d` | Create and demo edit code; M-2 exact. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#ace9160816c90552` | Create and demo edit unit; ml exact. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#beaf7ef42fc0098f` | Submit complete exact master; item ID and rate unchanged. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#1927bb45a8debc0d` | Explicit save; readback same item ID and original rate. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#a44625a82be35812` | Cancel all proposed edits; original item retained. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/Inventory.tsx#df93729b0fbd247b` | Both item list and stock panel open exact selected ledger, Back restores each panel. | `1f162bd1af430bdd160c4f0e7c8e86df0083354c` |
| `src/inventory/StockTable.tsx#9d242322fd5330a8` | Demo-only edit action opens correct item. | `a905f89ece1d8b059f7182321d3f17c1716fd313` |

13 mappings; 956/1044 (91.6%), 88 gaps (58 ordinary/standalone + 30 native). No business source change.
