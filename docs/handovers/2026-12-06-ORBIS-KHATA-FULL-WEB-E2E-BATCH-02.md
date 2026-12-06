# Khata Full Web E2E · Batch 02

6 December 2026 IST. Review branch `feature/full-web-e2e-completion`. Parent baseline `fbfed7aaf8b009a833a1e2b2ca5572c718937a4d` with tree `229b0a6233cc3cf7715e609b272787b083bc90b3`. The pinned GitHub URL identifies the candidate. The recovery ZIP records its exact commit/tree and CI results.

## Scope and evidence

Verified the input archive manifest and the previous Batch 01 nested manifest. Compared all 13 Batch 01 changed paths with current main. The older test/evidence sources have been superseded or relocated, including the Google fixture and acceptance register. Kept the current main implementation. Verified the [previous nightly run](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47595169028) at the baseline SHA. The supplied manifest records seed 20261206, 91 browser passes, two documented skips and 12 Daily Ledger DB passes.

- Registered `smoke-smoke-03`, keyboard focus and activation through guest welcome, sign-in and workspace, including disabled credential fields. Existing tests remain. New totals are 45 browser scenario IDs and 94 project cases, including two existing non-applicable skips.
- Added a per-control disposition gate using source path, fingerprint and occurrence count. It checks mapped IDs against the executable acceptance register and fails on new unregistered candidates or stale records even when regenerating the inventory. Eight distinct guest control fingerprints map to three real browser scenarios. Baseline gaps are tracked explicitly: 744 source fingerprints without an individual scenario and 40 native-only fingerprints that require physical acceptance. The 792 fingerprints cover 807 JSX occurrences across 81 files. Current discovery covers the checked-in `src` JSX tree. Vendor/internal controls, state-dependent reachability and cross-page equivalence still require review; a grouped feature test does not certify every control.
- Added `DB-KHATA-01` to the existing isolated database job. A separate empty PostgreSQL database runs the existing production SQL fixture. Reconciles a routed purchase's cash delta of -100000 paise and payable delta of -2400000 paise against independent integer arithmetic, then asserts zero net delta after correction. Own-milk output has no cash posting, and 500000000 scaled quantity units persist after retry. Fixture also checks rejection, rollback, lineage and write-off controls. The final workflow manifest requires this structured result. The existing 12 Daily Ledger DB IDs and nightly seed calculations are preserved.
- Local guest smoke 3/3, evidence self-tests 17/17, typecheck/build/worker, lint and Knip passed; PostgreSQL 16 and existing PGlite production fixture passed. The branch CI covers the full browser case matrix.

## Status and next action

| Gate | Status |
| --- | --- |
| P01 Full hosted E2E | Branch workflow evidence, baseline nightly verified |
| P02 Auth | PARTIAL, managed provider, email recovery and real isolated account pending |
| P03 Isolated DB | PARTIAL, Daily Ledger HTTP and Khata SQL covered, more live gateway writer journeys pending |
| P04 Lottery | PARTIAL, PWD, corrections, pagination and implemented bulk/duplicate paths need browser-to-backend mapping |
| P05 Khata/Dairy | PARTIAL, native production oracle added, remaining masters, advance and backdated flows need individual maps |
| P06 Daily Ledger | PARTIAL, remaining budgets/categories/bills/savings/loans UI flows pending |
| P07 Cross-device | BLOCKED on physical clients and approved isolated sync test environment |
| P08 Recovery | PARTIAL, live backup/restore and interrupted transfer acceptance pending |
| P09 UI/a11y | PARTIAL, guest keyboard flow added, contrast/focus and approved visual baselines pending |
| P10 Android | BLOCKED on real installed candidate and devices |
| P11 Nightly | Baseline scheduled run verified with seed 20261206. Existing 02:00 IST schedule retained |
| P12 Drive | BLOCKED on approved credential provisioning. Branch workflow keeps evidence in GitHub |
| P13 Notifications | PARTIAL, existing annotations remain; external delivery and dedupe unverified |
| P14 Certification | BLOCKED pending all applicable acceptance and release-candidate review |

Sync v2 impact **NONE**. Changes touch test infrastructure and acceptance records. Sync branch `170fa66e9260914226e54773903165edbafa0219` stays paused. No deployment, production migration or activation. Next batch should expand individual Khata controls and reuse the disposable backend to cover partial settlement and backdated reversal, then move to Lottery PWD and history pagination. Exact outstanding control keys are in `scripts/web-e2e/control-register.json`.

### Evidence registration correction

The first [branch run](https://github.com/orbisaideveloper/orbis-khata/actions/runs/47602425707) passed the browser execution step and the database job, then failed browser result reconciliation. The new guest test ID had been copied with Google suite metadata. Reproduced the missing/extra case using the current smoke JSON and historical JSON for preserved suites. Corrected the guest suite, spec, project and evidence fields. The check now rejects a suite/ID namespace mismatch and incorrect evidence filename. Full hosted CI was dispatched again at the corrected SHA.
