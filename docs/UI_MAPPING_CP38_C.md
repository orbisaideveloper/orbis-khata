# CP38-C — Exact unchanged UI journey reconciliation (24 December 2026 IST)

Source: authenticated V37 Full Web #153 job 159467672545, central-mobile and central-desktop PASS for each referenced case. Tests and target sources are exact same blobs as Main base 1c93f0e (the single intervening Gazette update does not touch these targets). No new browser run or new product code in CP38-C. This maps witnessed controls and observed branches only; not physical Android or full new runtime certification.

| Control | Scenario | Observed evidence | Source blob |
|---|---|---|---|
| `src/App.tsx#eba81c5a921d9239` | central-overview-01, central-dashboard-details-01, central-dashboard-details-02, central-dashboard-details-03 | Open Khata from actual Home card; exact company ID preserved. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#f807416e22e5165c` | central-overview-01, central-production-01 | Click header Home from cash details, exact summary restored; open menu closes. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#e4120e695954c30e` | central-overview-01 | Click Ledger/Bills and keyboard-select Home; exact aria-current and focus states. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#e15d7466baf3a61c` | central-production-01 | Enable/disable production settings, production menu appears/disappears and exact number of docs remains. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/demo/Dashboard.tsx#007050a71ea15e67` | central-overview-01 | Select To receive/To pay/Cash; scoped parties, amounts, cash filtering and return. | `48c24da8fe730a6f6590b41568949979abb332b4` |
| `src/demo/DemoWorkspace.tsx#b9ffc265bfe303d4` | central-overview-01, central-dashboard-details-01, central-dashboard-details-02, central-dashboard-details-03 | Dashboard drill-down transition and return, report shortcut exact amounts. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#61fb5901710cab3b` | central-overview-01 | Due lists, Cash / Bank drilldown and onBack restore At a glance. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#24a8d003901afdb2` | central-business-reports-01 | Today, Custom from/to; assert exact requested date ranges and restore Today. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#297948d52a1f4cd5` | central-payment-recovery-01 | Exact payment command, uncertain retry same payload, saved indication and pending storage cleared. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#58c4c6f4f7f865c9` | central-business-reports-01 | Open expense form, validation/cancel no writes, exact save and filtered refreshed statement. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#6da444c60b444565` | central-bill-share-01, central-production-01 | Purchase invoice review/save, one command, confirmed PDF and production routing. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#b1af4c913074bc9a` | central-stock-transfer-01, central-stock-transfer-02, central-stock-transfer-03 | Actual inventory wrapper exposes correct stock workspace; exact scoped godown transfers and stock totals. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#0bd3ccd4fab72fa1` | central-stock-transfer-01, central-stock-transfer-02, central-stock-transfer-03 | All ledgers shortcut Godown & stock opens inventory and exact ₹150 total. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/PartySection.tsx#90c2670f005f0e24` | central-masters-01 | Create/edit party, exact customer list, select Cloud customer, scoped statement; delete confirmation. | `fe862f68b16c6c03a2dececc2484f14ac10bfa0e` |
| `src/demo/PartySection.tsx#c60a7d3169f84c3f` | central-masters-01 | Select Cloud customer exact heading then Back to list restores party list. | `fe862f68b16c6c03a2dececc2484f14ac10bfa0e` |
| `src/demo/PartyPhone.tsx#c0f7f50f8c730a24` | central-masters-01 | Enter +919876543210, save then reload exact phone and tel href. | `11a5ccac0c63e8cdb01869c0953c4669c65d3884` |
| `src/theme.tsx#1f9d49ff99f4ce25` | central-masters-01 | Select Simple blue, exact data-theme after click and reload. | `d077c3812c97b6b4feb71fcb8e2d3d8b8e88fb02` |
| `src/demo/InvoicePage.tsx#88d5f84a9e114cb9` | central-bill-share-01 | Retry number after 503; same company/kind request and value 1, no write. | `9ca918acf28c079887ad8abe6b08ba587b901466` |
| `src/accounting/InvoiceNumberField.tsx#9a7aa1a82049aef2` | central-bill-share-01 | Automatic number empty on failure, then exact 1 and readonly after retry. Manual mode remains separately scoped. | `b9046c097219eea129fbc600448db6a54cdd2a97` |
| `src/accounting/BusinessReports.tsx#080ac4f39c8de776` | central-business-reports-01 | Sale voucher and receipt detail exact date/ID/amount, close and no filter change. | `35389e9813ac38f37cfd1e0a264d2aeae14463d7` |
| `src/accounting/BusinessReports.tsx#657cf5fcd9f2a006` | central-business-reports-01 | Open expense detail exact date, E1 and ₹5, close, exact scoped detail read. | `35389e9813ac38f37cfd1e0a264d2aeae14463d7` |
| `src/accounting/Expenses.tsx#83d2a5023f3f202d` | central-business-reports-01 | Hidden selected category serialized exact Salary › Permanent, invalid and cancelled commands produce no writes. | `c7e962e75605d88bcbda995f5716821a547e114e` |
| `src/accounting/Expenses.tsx#e9830b6e3fb7432f` | central-business-reports-01 | Hidden selected subcategory serialized Permanent in exact expense payload. | `c7e962e75605d88bcbda995f5716821a547e114e` |
| `src/accounting/Expenses.tsx#23116386a2f3523b` | central-business-reports-01 | Hidden selected payee serialized exact Arko; successful readback with single write. | `c7e962e75605d88bcbda995f5716821a547e114e` |

24 exact controls newly mapped; 789/1044, 255 remaining (225 ordinary + 30 native). No gate or runtime modifications; later exercise uncovered branches separately.
