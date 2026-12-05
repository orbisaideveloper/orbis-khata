# ORBIS Khata Unified Sync v2 archive continuation

5 December 2026 IST. This checkpoint continues the [previous handover](2026-12-05-ORBIS-KHATA-UNIFIED-SYNC-V2.md) on `feature/unified-sync-v2-completion`. Parent is `cea9f48fe2b28353963c4a5b0251ab67b8fb08f0` (tree `3f990ea4f0a5516e06331858ee68c2295aab046b`). Stable main is `fbfed7aaf8b009a833a1e2b2ca5572c718937a4d`.

## Recovery and new behavior

- Verified the uploaded handover manifest, both original recovery manifests, both Git bundles and their prerequisites in a private scratch repository. All 14 changed paths from local commits `9467548127edd8cbf9aed6ee272fb858c83bca10` and `bca7992b35f1a7873534614b56e9bf92ec69f57d` were reapplied as a reviewed delta. This kept the current Daily Ledger, session verification routes and workflow branch. Compared the separate final-seven checkpoint `4a8f93832984d825405c51df76af64a93ee9528a`; its SQL delta was already present. Retained the current CI/cron implementation and the richer combined-writer assertions from the two local commits.
- Matched all 103 dirty entries across 15 archived worktrees against current bytes: 48 exact matches, two private evidence files retained, 53 differing entries still requiring semantic classification. The private machine-readable comparison records path, original worktree HEAD, baseline and candidate hashes. The archived worktrees are preserved. Applying the older snapshots wholesale would mix incomplete writer drafts and unrelated UI/backup changes.
- The original company Edge entrypoint now supports bounded, trusted historical snapshot paging and typed voucher posting. The existing company Sync endpoint switch remains default off. Voucher posting additionally requires `KHATA_COMPANY_SYNC_V2_VOUCHER_WRITE=enabled` and existing trusted device/company authorization. There is no new pricing, tier or default device count.
- Android Lottery transport can be paused without diverting already enrolled operations to legacy posting. Enrolled payment still saves to its original atomic typed queue, transport stays stopped, and re-enabling drains the original operation once. The whole-Lottery legacy import is fenced when it could replace an enrolled projection. Unenrolled devices still use the existing legacy path. New unsupported operations for enrolled organizations are held by the existing command boundary.

## Evidence

- 243 targeted/critical Vitest cases passed, two environment-dependent skips. 53 Node evidence checks passed. TypeScript, lint, build/PWA, Knip, duplication, YAML and whitespace checks passed.
- Disposable PostgreSQL 17 combined writers reconciled 79 ordered events, 48 company projection rows and 29 Lottery rows after reopen, cash -621 minor units and stock 5,000,000 stored units. Historical snapshot restored 2,532 rows across 157 bounded pages and checked foreign/expired authority. Device fixture confirmed receipt lineage, rotation, revocation and mixed v1/v2 exact writes.
- Original Deno 2.9.6 Edge TypeScript, loopback HTTP and disposable PostgreSQL passed snapshot paging, stale cursor, wrong owner and revoked device rejection, concurrent same-operation retry and exactly one voucher/receipt/feed. Identity responses and database endpoint were test fixtures. No production activation.
- The prior exact GitHub SHA passed both isolated workflows ([Simulator](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47517005919) and [Final Five](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47517005921)). This checkpoint has local evidence and no hosted result of its own. Existing 64-gate independent certification remains 0/64.
- Mobile Chromium legacy Lottery lost-ACK and same-ID replay passed with Sync off. Full registered browser suite was not rerun on this checkpoint.

## Phase status and three-client acceptance

| Phase | Status | Remaining |
| --- | --- | --- |
| 2A | PARTIAL | Finish semantic dispositions and link every eligible current writer to its executable contract. |
| 2B | PARTIAL | The recovered snapshot/voucher route passed locally. Run exact candidate CI and obtain independent gate receipts. |
| 2C | PARTIAL | Lottery pause/save/reopen/replay tested using SQLite and synthetic native ports. Prove physical SQLCipher/Keystore, process restart and scheduling. |
| 2D | PARTIAL | Encrypted storage and projections exercised in fixtures. Complete the live Web/PWA writer, browser restart, migration and quota coverage. |
| 2E | PARTIAL | Voucher and Lottery payment slices exercised. Complete remaining company, Dairy, stock, Lottery/PWD and other eligible domain UI paths. Daily Ledger stays under its existing separate authority. |
| 2F | PARTIAL | Default-off, scoped enrollment and rotation exercised. Approved pricing/tier matrix, device/expiry/retention settings, scoped migration and rollback remain open. |
| 2G | PARTIAL | Targeted local tests complete for this slice. Current hosted/full browser and two real Android devices plus Web await separate acceptance. |

Use a disposable tenant and two distinct Android test devices with one Web session for the final acceptance. Record the server receipt, final cursor and same money/stock totals on all three for each test.

1. Enroll each client only with an approved synthetic multi-device capability. Check that another account and a revoked device cannot read or post.
2. Save on Android A with the connection off, restart it, then resume. Lose one server response deliberately and verify one accounting effect and one stable receipt on all three clients.
3. Post concurrently from Android A, Android B and Web. Check distinct same-amount payments, stock, receivables and one correction. A conflicting dependent mutation must not halt independent work.
4. Pause remote acceptance, save a supported local payment, reopen and verify the queue. Resume using the same operation ID. Downgrade or revoke authority and verify local records and export stay available while remote acceptance stops.
5. Restore an encrypted test backup on an isolated client and reconcile identities before replay. Check no old ambiguous operations are posted automatically.

Physical and rollout certification are BLOCKED pending devices, endpoint/tenant, remaining writer integration and finalized scope/entitlement decisions. Keep Sync off for customer accounts. No production writes, main merge or Play action authorized here. Preserve pre-test backup and receipts on rollback. The private recovery checkpoint includes a Git bundle, binary patch, logs and checksums. Raw uploaded records stay out of source control.
