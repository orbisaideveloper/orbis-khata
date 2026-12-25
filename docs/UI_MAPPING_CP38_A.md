# CP38-A — Existing Lottery control evidence reconciliation (local only)
Exact CP37 candidate cf76bffd005e8d0caef33b2240d4b737b05494b5, remote Main 1c93f0ec9bd6f911de5038ca5a77169ae919592e. Reuse authenticated exact V37 Full Web #153, run 51594489498, isolated-browser job 159467672545; every selected registered case reports PASS in central-mobile and central-desktop. The V37-to-Main bot commit changed only public/lottery-results/documents.json; CP37 has no changes to these source/test files. No new product code or tests, no CI rerun. Mapping a control to its observed assertion does not prove every branch or real-device/provider operation.

| Exact UI control | Scenario | Existing executed assertion | Source blob |
|---|---|---|---|
| `src/lottery/CommissionStatement.tsx#08e938b74e4eb2f4` | `central-lottery-commission-ledger-01` | Back from commission overview returns to Dashboard | `741b4fed111f922de8ae099fbd0a05d9cd140b07` |
| `src/lottery/CommissionStatement.tsx#516e068639b1c67a` | `central-lottery-commission-ledger-01` | Seller and stockist names open actual dated details; both commission 40.00 | `741b4fed111f922de8ae099fbd0a05d9cd140b07` |
| `src/lottery/CommissionStatement.tsx#4040ef95035aa2a4` | `central-lottery-commission-ledger-01` | Seller and stockist commission amount buttons open detail and show missing seller | `741b4fed111f922de8ae099fbd0a05d9cd140b07` |
| `src/lottery/LotteryPreferences.tsx#3f1ea957f9370b74` | `central-lottery-settings-01` | Back after confirmed TDS and payment settings returns to workspace | `9babf590df52c161d54a0320f0e1dc6aee543a3e` |
| `src/lottery/LotteryPreferences.tsx#86a4d94376256691` | `central-lottery-settings-01` | TDS percentage 3 saved and effective date visible | `9babf590df52c161d54a0320f0e1dc6aee543a3e` |
| `src/lottery/SellerReceipt.tsx#c19e65b4b202cbcd` | `central-oqe-receipt-01` | Disabled invalid split, exact 90000 paise cash/PWD, retained value on fail; embedded no separate button | `58211b922badb6c776a047fd50764f412f69c10e` |
| `src/lottery/SellerRecoveryActions.tsx#9a3487b8419eb038` | `central-oqe-phone-recovery-01` | Confirm discard only after review; callback sequence retry then discard and result discarded | `a5e60ff530ce0f9b4b19b5f1d7cc839835a0d92f` |
| `src/lottery/SellerRecoveryActions.tsx#f579daa397f05990` | `central-oqe-phone-recovery-01` | Cancel archive confirmation before reopen; no discard callback until explicit confirm | `a5e60ff530ce0f9b4b19b5f1d7cc839835a0d92f` |

Mapped 743 / 1044 signatures; 301 remaining, including 30 native. Opening balance amount/date not counted here because current helper provides inputs but does not independently assert both persisted values. Keep as subsequent targeted test. Commission pagination and other recovery branches remain distinct from this observed assertion. No push, build, deployment or Sync v2 impact.

Additionally two inherited OMAIR stale test anchors were reconciled to actual split registered titles (LOT-ORG master/link and LOT-JOURNAL formula/receipt/reload). Three unrelated orphan control associations remain explicitly open.
