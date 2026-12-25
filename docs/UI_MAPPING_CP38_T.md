# CP38-T — remaining Daily Ledger legacy controls

Actual DEV-only DailyLedger with isolated sample store; 2/2 Chromium mobile/desktop and 82/82 existing unit PASS. Exact amounts/IDs confirmed, failed refresh and share callbacks deliberately synthetic, zero external traffic, no real records or native acceptance.

| Control | Assertion | Source blob |
|---|---|---|
| `src/daily-ledger/DailyLedger.tsx#0a9dca013b485e78` | Actual stable ID category selected, exact ₹15 transaction and assignment retained. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#45096e9e52673373` | Escape closes actual entry modal without write and balance remains ₹2050. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#2371c54054e56f42` | History opens exact person, atomic edit ₹150→₹100, cancelled deletion retains borrow; confirmed delete and Back to history, wallet ₹1935. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#12ec147a92f2ca17` | Monthly share callback failure then retry, exact date/effective entries, journal unchanged. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |
| `src/daily-ledger/DailyLedger.tsx#4e006637be13a015` | Failed refresh after confirmed categorized save shows prior/confirmed entries; explicit refresh exact same persisted entries and links without duplicate. | `a66e6c794dadfd7e8fd3a974d60e55cb05b56b2a` |

5 extra browser mappings: 999/1044 (95.7%); 45 original gaps = 15 ordinary +30 physical native independently host-linked. 1029/1044 total test links (98.6%). DailyLedger.tsx has no remaining ordinary UI gap.
