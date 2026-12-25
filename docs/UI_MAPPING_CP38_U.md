# CP38-U — final 15 ordinary control mappings

Actual local browser receipts: profile/production 4/4, web Google link 2/2, compiled preview party and expense correction 6/6, isolated demo workspace reports 2/2, guest smoke 1/1, App recovery/native simulation/lottery 6/6. Existing unit receipts 91/91 and 57/57 (Google component file overlaps, do not sum as unique). No real auth, physical Android or customer data. App shared callback placement conditional as explained below.

| Control | Scenarios | Assertion | Source blob |
|---|---|---|---|
| `src/App.tsx#c1af9135c358845f` | central-lottery-module-customer-route-01 | Actual LotteryPage module picker opens Customer View for same fixture actor. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#c0a7ae50a1ea62af` | central-native-identity-hint-google-recovery-01 | Actual unavailable retry reload rejects invalid hint again; no hint deletion. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#79833c073f1b3270` | central-native-identity-hint-google-recovery-01 | Explicit sign-in again online after simulated identity error. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#7ec441284d826d58` | central-account-05, central-native-identity-hint-google-recovery-01, central-profile-read-recovery-01 | Ordinary, manual and recovery AccountForm placements exercised; shared onRecovered called by actual reset flow only, other placements carry same setter but do not enter reset mode. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#bf92004dc7529097` | smoke-guest-locked-actions-back-01 | Public login and guest Khata Back route verified. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#0bcb888f3185d376` | central-lottery-module-customer-route-01 | Actual LotteryScene forwards module selection. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#31431da32ae0d3d9` | central-lottery-module-customer-route-01 | Actual header Customer View shortcut after returning to Lottery. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/App.tsx#baa33cb10247978c` | smoke-guest-locked-actions-back-01 | All four guest accounting actions disabled plus empty balances, no posting. | `114cb984b5b70ddb0978a71aaa7306e4f96ba7cf` |
| `src/auth/GoogleAccountButton.tsx#d128f0a2ee2183bf` | central-native-identity-hint-google-recovery-01 | Simulated native chooser cancellation, fresh exact challenge and rejected synthetic credential; no live sign-in. | `012787c688ea684e3de34a871f7d5b6107ef3582` |
| `src/auth/GoogleAccountButton.tsx#5c05d67ee103ae48` | google-account-03 | Actual web link action explicit; exact signed-in bearer binding and no second link control. | `012787c688ea684e3de34a871f7d5b6107ef3582` |
| `src/demo/DemoWorkspace.tsx#7d1645e2c5781562` | central-demo-workspace-report-corrections-01 | Explicit inner legacy nav opens Reports/Bills and Home; ordinary app hides it. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/demo/DemoWorkspace.tsx#e863ce80e512c0a9` | central-demo-workspace-report-corrections-01 | Both BusinessReports placements call parent refresh after exact demo corrections; ₹350→₹250→₹0. | `720b507aec6f1f17e9511aa61e87bd2e30391e80` |
| `src/accounting/LedgerExplorer.tsx#8fa9bcca7dd0a307` | central-khata-correction-01, central-khata-expense-correction-01 | Actual compiled party and expense ledger correction callbacks both exact scoped edit/delete and refreshed history. | `668ee96ccbf214f480c8bd7b6477b3f9a83f9947` |
| `src/production/Production.tsx#ea39744e46df2957` | central-production-read-recovery-01 | Failed production report retry exact stock choices, no write. | `95c8c829464e8fdaba31f5ac679be727f8070972` |
| `src/profile/CommonAccountProfile.tsx#946d30e7ec5efddf` | central-profile-read-recovery-01 | Profile unavailable then explicit reload returns same ID with zero profile update. | `5024b26e8c0853759087990ba7ba9baf9da7b8f5` |

All 1044 distinct UI signatures now have exact test links: 1014 browser-mapped controls (97.1%), 30 native physical gaps separately mapped to passing host tests in CP38-P. Ordinary unmapped = 0. Physical Android / actual Play, Google Drive and real native platform acceptance remains pending; mapping completion is not universal release certification. No product runtime changes in CP38.
