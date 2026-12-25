# CP38-L — seller recovery comparison dialog

Actual DEV-only components and product lottery CSS, synthetic recovery callback boundary, Chromium central mobile/desktop 2/2 PASS; 61/61 targeted existing recovery/UI/phone-store tests PASS. First fixture lacked production lottery CSS and long raw test audit JSON expanded mobile viewport; corrected only DEV fixture CSS/diagnostic wrapping. No assertion weakening, no product change or real recovery.

| Control | Exact assertion | Source blob |
|---|---|---|
| `src/lottery/SellerRecoveryActions.tsx#19d2522e553f2a5e` | Keep phone values visible only for reviewed unposted target; posted target suppresses action. | `a5e60ff530ce0f9b4b19b5f1d7cc839835a0d92f` |
| `src/lottery/SellerRecoveryActions.tsx#9aacfbb2efef1b54` | Confirm exact original row, draft ID, business date and revision 17, no automatic calls. | `a5e60ff530ce0f9b4b19b5f1d7cc839835a0d92f` |
| `src/lottery/SellerRecoveryActions.tsx#b067e680ee70e06e` | Cancel keep-local comparison with no callback. | `a5e60ff530ce0f9b4b19b5f1d7cc839835a0d92f` |
| `src/lottery/LotterySyncDetails.tsx#48a4088c3c0eb88a` | Pending trigger opens actual portal dialog with scoped party/date and safe conflict reason. | `af0d6a2bf2aeaa9750ee45ac0a2488949b1ec22f` |
| `src/lottery/LotterySyncDetails.tsx#a8eeda654702a5d5` | Escape dismisses actual modal without automatic recovery. | `af0d6a2bf2aeaa9750ee45ac0a2488949b1ec22f` |
| `src/lottery/LotterySyncDetails.tsx#8084336f24a92340` | Explicit Close dismisses and reopen restores scoped comparison. | `af0d6a2bf2aeaa9750ee45ac0a2488949b1ec22f` |
| `src/lottery/LotterySyncDetails.tsx#15c3c706516ce18d` | Only cloud comparison result reported; local-only record does not offer server recovery. | `af0d6a2bf2aeaa9750ee45ac0a2488949b1ec22f` |
| `src/lottery/LotterySyncDetails.tsx#831a8729febc792e` | Review exact row blocked first time, retained modal; second explicit successful review closes. | `af0d6a2bf2aeaa9750ee45ac0a2488949b1ec22f` |

8 further mappings, 943/1044 (90.3%), 101 gaps (71 ordinary/standalone +30 native). Cloud/phone recovery real physical and production acceptance not certified.
