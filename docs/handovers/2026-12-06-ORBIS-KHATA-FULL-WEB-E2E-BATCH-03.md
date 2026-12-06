# Khata Full Web E2E · Batch 03

6 December 2026 IST. Batch 02 main fast-forward moved from `fbfed7aaf8b009a833a1e2b2ca5572c718937a4d` to `fb920e391557e3de362d017db18c72e38a0d9ef7`, tree `fb24037ac081fca129cc29f93bf67dfd1693a386`. Main reported no active branch protection or rules. Verified the private input checksums and included exact-SHA Batch 02 browser/database evidence. Source and branch history were reviewed before the non-force fast-forward. The pinned version of this handover identifies the next verification candidate. Its recovery package records the exact SHA/tree, changed-file inventory and observed run IDs.

- [Batch 02 candidate CI](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47603078243) passed. Supplied artifacts report 92 browser passes, two documented skips, 12 Daily Ledger and one Khata PostgreSQL pass. Artifact IDs: 15968342264 browser diagnostics. The recovery delivery metadata includes the current Actions artifact IDs and expiry.
- [Batch 02 main E2E](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47606036228) and [main Quality](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47606036234) started automatically. [Batch 03 candidate checks](https://github.com/orbisaideveloper/orbis-khata/actions/workflows/full-web-e2e.yml?branch=feature%2Ffull-web-e2e-batch03) reuse Full Web workflow.

## Batch 03

- Test-with-Change now lives in AGENTS, the E2E runbook and the existing workflow. Push/PR/manual checks validate the actual Git range, per-source blob, behavior, mapped tests and Sync impact. New JSX fingerprints need a browser scenario association. Changed accounting logic requires a persisted case. API and integrity paths have additional executable test requirements. CI runs declared component tests, and the report fails on absent exact-SHA scope evidence or failed suite results. Acceptance, control and changed-scope checks reject stale or invented mappings and evidence. Nightly retains the existing 02:00 IST schedule and 96-operation matrix. This policy gives objective checks; the review still evaluates the relevance of assertions. No GitHub settings changed.
- Khata `DB-KHATA-02`: credit sale on December 31 has 37,035 paise receivable and zero cash. Partial receipt on January 2 leaves 23,335 paise receivable and 13,700 paise cash; a changed amount under the same ID is rejected; reversal restores 37,035 paise receivable and zero cash. The prior period is unchanged and three durable voucher IDs preserve reversal lineage. Local native PostgreSQL 16 and PGlite passed. The consolidated manifest requires this evidence alongside DB-KHATA-01.
- Mobile and desktop Chromium checked unpaid, partial and excess-payment preview during the existing bill journey. Seven invoice controls now have explicit executable mapping. Both projects passed locally. Gate/evidence self-tests 21/21. Build/typecheck, scoped SQL, lint, Knip, inventory and register passed. Browser register remains 45 IDs with 94 project cases. Database register has 14 IDs. Current inventory is 15 mapped, 737 individually unmapped and 40 native-only out of 792 fingerprints. Pending keys are in `scripts/web-e2e/control-register.json`.
- Sync impact **NONE**. No application source, writer contract, production SQL schema or migration was changed. Paused branch remains pinned to `170fa66e9260914226e54773903165edbafa0219`. No activation, production deployment or Play release was triggered by the task workflows.

| Gate | Status |
| --- | --- |
| P01 Full Web | Exact candidate, main and artifact outcomes recorded in delivery metadata |
| P02 Managed auth | PARTIAL, submitted provider and email acceptance pending |
| P03 Database | PARTIAL, Daily Ledger HTTP and Khata SQL proved in isolation |
| P04 Lottery | PARTIAL, PWD/bulk where implemented and pagination matrix pending |
| P05 Khata/Dairy | PARTIAL, add actual gateway browser settlement, then remaining advance/stock/delivery/cattle paths |
| P06 Daily Ledger | PARTIAL, monthly bills, categories, loans and recovery journeys remain |
| P07 Cross-device | BLOCKED, physical clients and approved isolated environment |
| P08 Recovery | PARTIAL, full restart/backup/restore matrix remains |
| P09 Responsive and accessible | PARTIAL, focus/contrast/approved visual baselines remain |
| P10 Physical Android | BLOCKED on actual devices |
| P11 Nightly | Baseline scheduled seed verified, schedule preserved |
| P12 Drive | BLOCKED, authorized scoped credentials required |
| P13 Notification | PARTIAL, annotations kept, external delivery unverified |
| P14 Release certification | BLOCKED pending required functional and external acceptance |

Next: extend the existing company/party test fixture into a browser-through-gateway partial receipt with reload and persisted IDs, then complete held Khata advance and correction controls before moving to Dairy and Inventory. Do not mark the whole product certified.
