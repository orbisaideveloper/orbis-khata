# CP38-J — invoice entry and isolated expense invoice paper

Actual signed-in UI 2/2 and direct DEV-only expense component 2/2 pass Chromium 153 central profiles; 31/31 targeted existing tests PASS. No runtime change or new production route. Earlier test authoring ambiguity (two Back buttons and Sales invoice vs Sale label) corrected to observed actual UI; no financial assertion weakened. Standalone expenses not ordinary expense route.

| Control | Scenario | Exact assertion | Source blob |
|---|---|---|---|
| `src/demo/InvoicePage.tsx#459148a7ad312830` | central-invoice-row-controls-01 | Both review and edit Back cancel, no bill request before final confirmation. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#52d885e00414cfd0` | central-invoice-row-controls-01 | Actual PartyMaster cancel returns to invoice without write; successful party saved and selected by exact ID. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#66f7c34926e15490` | central-invoice-row-controls-01 | Add party opens inline creation in actual signed-in invoice. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#016a5af8534970b6` | central-invoice-row-controls-01, central-legacy-expense-invoice-01 | Historical date triggers same-day inventory and number request, exact date posted. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#03b4e5fb78a906a4` | central-invoice-row-controls-01 | Select second warehouse, posted line exact warehouse ID. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#9084a51912d8434c` | central-legacy-expense-invoice-01 | Standalone expense category field exact Rent fixture. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#a128309a595a46e8` | central-legacy-expense-invoice-01 | Standalone expense bank payment exact method. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#cc242d72ae2b4494` | central-legacy-expense-invoice-01 | Standalone expense description Workshop rent stored exactly. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#fd3b9674638c8359` | central-invoice-row-controls-01, central-legacy-expense-invoice-01 | Amount 125.50 divided by quantity 2 produces exact rate 6275 paise; exact subtotal. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#9ff59af0433447c0` | central-invoice-row-controls-01 | Last row disabled, cancel removal retains two rows, double-confirm removes second. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#a90177deee335956` | central-invoice-row-controls-01 | Add row creates second distinct input. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#0e93c6194cda8bb9` | central-invoice-row-controls-01 | Bank chosen for 2550 paise receipt, exact account in bill save. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#99bd2a65670c23db` | central-invoice-row-controls-01 | Notes disclosure opens, text visible in review. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/InvoicePage.tsx#26a6522a56a7ce72` | central-invoice-row-controls-01 | Exact invoice note sent once. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/demo/DemoWorkspace.tsx#e9be1a84a946e8d8` | central-invoice-row-controls-01 | Actual Bills page Sales invoice button opens edit form. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/billing/BillShare.tsx#add92dd48d213a20` | central-legacy-expense-invoice-01 | Actual print button emits paper HTML with exact description/amount and no UI controls; no duplicate accounting write. | `05f9184262c24017d4f47f47a7fba8028df3d521` |

16 additional signatures; 923/1044 (88.4%); 121 remain (91 ordinary/standalone +30 native).
