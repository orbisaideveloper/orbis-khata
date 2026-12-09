# OMAIR-005 report-only infrastructure

This pilot observes architecture, financial recovery and visual evidence. It does
not replace Test-with-Change, coverage, Sonar, or any browser, database, security
or release gate. A valid registry means the recorded references resolve, not
that the product, a physical device, or a previously known defect passes.

- Run `npm run omair:architecture -- scripts/omair/registry.json omair-architecture.json [BASE HEAD]`.
  Use raw full commit IDs with both arguments; `-` for BASE performs a committed
  snapshot without a delta. Without arguments after the output, it checks the
  local worktree against HEAD. Static scope is file-level, with literal anchors,
  IDs from the existing browser registry, verified controls where recorded, and
  an independent Test-with-Change link check on changed product files. Names
  cannot establish runtime reachability. Keep a missing or deferred link visible
  rather than inventing an anchor.
- Run `npm run omair:recovery -- VITEST_JSON OP01_JSON DATABASE_EVIDENCE_JSON`.
  Use `-` for unavailable inputs. For a local synthetic OP-01 run use a new,
  disposable absolute observation path in
  `OMAIR_SYNTHETIC_RECOVERY_OBSERVATION` and run `tests/omair/financial-recovery-observation.test.ts`
  with the two existing recovery suites. The observation must stay distinct
  from passing regression assertions. The temporary SQLite database and fixture
  codec are not Android SQLCipher or live financial evidence.
- See [visual.md](visual.md) for the visual fixture, immutable archive pins and
  exact prerequisites. No reference images are regenerated from app output.

Workflow ownership: Quality runs the additive tool self-tests and existing
coverage once, emitting financial observations separately. The durable OP-01 assertion now fails on any second posting for one intent; the historical defect remains separately linked. Full Web E2E reuses
the locked Chromium already present in the browser job and its existing
artifact upload; its database job reads, but does not replace, exact registered
PostgreSQL evidence. The opt-in private diagnostic is an optional final job of Full Web E2E; see visual.md. The final-report job has scoped actions:read for exact-SHA Quality metadata only. It never reruns tests or replaces the existing evidence or Drive step.

Before any strict promotion: reproduce the same reports on the target hosted
runner at least three times; compare exact event base and candidate provenance;
resolve or explicitly document every scoped report gap; separately approve the
stable control scopes, authorized reference access, matching states and limits.
Do not require report-only steps as GitHub status checks. Revert only these
pilot additions if needed; preserve independent quality and security controls.

## Replaying linked financial evidence without rerunning a suite

The final report selects the exact-SHA push run from the Quality workflow.
An in-progress Quality run can already have an immutable financial artifact:
coverage and observation finish before downstream Chromium and Sonar. Only
completed regression assertions with the expected run/attempt and input
digests can contribute. A missing artifact, ambiguous or newer unmatched
attempt, or mismatched source stays blocked, not passed. This does not certify
Quality, Sonar, a financial release, or any later run.

For retrospective reconciliation, verify the exact GitHub workflow IDs, run
attempts and artifact archive digests, then extract the individual
`omair-recovery.json` from each verified archive. Invoke the existing join with
`GITHUB_SHA`, `GITHUB_RUN_ID` and `GITHUB_RUN_ATTEMPT` set to the Full Web run,
and `OMAIR_QUALITY_RUN_ID` and `OMAIR_QUALITY_RUN_ATTEMPT` set to the Quality run.
Compare the two joined report input digests and source digests to the verified
records. Keep OP-01 synthetic acceptance separate from rollout and physical
acceptance. Do not rerun expensive tests just to join compatible archives.
