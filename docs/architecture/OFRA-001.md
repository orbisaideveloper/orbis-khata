# OFRA-001 · Foundation register and evidence runbook

The versioned semantic source is [foundation.json](foundation.json), not the Drive summary. OLAB resolves each declared source anchor against the selected commit and projects it into B01–B10 without inferring deployment or runtime associations. Existing OMAIR, Test-with-Change, ADR and incident identities still govern their respective scopes.

| Approved priority | Reused evidence | Integrated locally | Remaining disposition |
| --- | --- | --- | --- |
| 1. Data and write ownership | SQL migrations, native runtime, Daily journal, relay and Central session guards | Source-linked owner/keys/units/transaction/reader register for the six domains; disposable schema dictionary | COMPLETED AND TESTED for named source-supported fields and writer witnesses; opaque legacy leaf shapes and deployed schema remain external |
| 2. API/native/DB compatibility | Edge validation, SQL RPCs, Java Capacitor bridges, Daily receipts, Customer View v1 | Source-linked wire boundaries, version and fail-closed notes | COMPLETED AND TESTED for selected source-supported shapes and version/owner rejection; installed bridge and deployed schema remain external |
| 3. Financial invariants | Khata settlement/reversal, warehouse/production/expense, Lottery split, Daily journal/SQL tests | Authority, amount units, replay and derived-report relationships linked to executable evidence | COMPLETED AND TESTED for named Khata/Lottery/Daily integer and replay witnesses; exhaustive cross-writer and real-device coverage are not certified |
| 4. Enforcement and mapping | Original OLAB parser, stable IDs, tombstones, diff/impact, cache; existing OMAIR | Reconciled with current base, exact mapping and OFRA stale-anchor check, cold verify; manual pilot verified; report-only push route published and enabled | VERIFIED EXISTING on #53/#54 for the baseline; hardening candidate is pending hosted acceptance; mandatory promotion not authorized |
| 5. Observability and errors | Existing native sanitized stages and gateway redaction tests | Strict allowlisted owner index, bounded metadata and structural status; existing scheduled connector and strict authenticated artifact adapter | VERIFIED EXISTING for sampled bounded diagnostics and genuine private readback; live provider logs are not inferred |
| 6. Capacity and resilience | Existing synthetic 20,000-party and financial/tenant/retry scenarios | Isolated timings and regression evidence, no limits or SLO changed | COMPLETED AND TESTED for isolated representative paths; not a production load benchmark |
| 7. Recovery, migration, permission review | LSRE/DRE and recovery tests, accounting holds and existing legal/operator handoffs | Exact-source recovery, migration replay, source-linked threats and Sync readiness | COMPLETED AND TESTED for synthetic recovery and ordered migration checks; owner-data and device/managed proof remain external |

## Local operational workflow

Use the exact base/head commands in [OLAB-002](OLAB-002.md). Work and stage in isolation; revise reviewed intent, commit locally, generate, independently verify without cache, and run pertinent tests before sealing. A stale OFRA reference produces explicit drift and a nonzero exit. No deployment, credential or customer data is needed.

```sh
npm run --silent architecture:schema-evidence > /tmp/khata-schema-evidence.json
node scripts/verify-phase2.mjs
```

The first command uses the same disposable ordered migration replay as the second and captures only selected product schema columns and key constraints. It excludes fixture Auth/Vault tables, tenant rows, defaults and provider data. SQLite remains annotated in the source-backed register; this is not a live DB inventory.

## Operator and reporting boundaries

- The LSRE report job keeps the original source export independent. The manual pilot and two baseline automatic push runs were verified separately. Verify the revised concurrency and consumer on approved future pushes. Never infer a successful report from overall workflow status.
- The private delivery and retry procedure is in [OLAB-002](OLAB-002.md). The report contains allowlisted metadata only, not source snippets, raw error messages, customer data, private credentials, or forecasts.
- A path with a changed Git blob, tampered artifact, inaccessible live grant, partially understood writer, or missing device proof is not verified by an otherwise green fixture.
- Sync V2 remains OFF and isolated; Business Collection remains HOLD. No migrations, release, deployment, or new retention policy.

## Local completion extension

| Lane | Execute / inspect | Interpret |
| --- | --- | --- |
| Daily Ledger and offline primitive SQLite schemas | `npm run --silent architecture:sqlite-evidence -- "$HEAD"` against an exact committed SHA | In-memory SQLite opens the committed literal DDL twice, checks FKs and exports fields/keys. The harness is in-memory. Native source initializes this schema and uses encrypted local snapshots and eligible Khata draft events; it does not prove a deployed build or an active remote outbox consumer. No SQLCipher, device keys or user data used. |
| Current wire and native shapes | Generated B06 contract inventory; re-run OLAB clean against exact candidate | Candidate ranges report selected TypeScript object/union shapes, declared validator parameters, and native annotated method names. External declarations, unsupported signatures and dynamic JSON retain unknowns. |
| Historical and SQL compatibility | `architecture:schema-evidence` plus migration/retention and contract tests | Current ordered migrations, function input/result signatures, role execution as seen in fixture, old versions that must reject/upgrade, not effective production grants. |
| Resilience | Existing backup and restore suites, disposable PostgreSQL concurrency parity and SQLite no-device validation | Same fixture authorization/owner constraints. External provider permissions, true device and production scale are separate. |

Historical contracts remain anchored in current migration sources and tests, not guessed from active wrappers. See Lottery v1 store fail-closed and v2 idempotency, Daily v1 journal/outbox, owner-scoped schema fallback, financial backup legacy/current codecs, and Customer View revision resync. An archived format not exercised by a fixture is not certified. There are no changes under app or migration directories.

## OMAIR residuals and future adaptations

| Existing identity | Verified architecture boundary | Still separate |
| --- | --- | --- |
| OP-04 | Actor-scoped archive validity, separate recovery points, backup continuation/retry, selected restore atomicity | Cross-archive atomic checkpoint is a separate policy; managed provider and actual owner-data restore remain external |
| OP-05 | Named integer-money/persistence witnesses and explicitly different SQLite/PostgreSQL storage shapes | Exhaustive per-writer/adapter parity and real encrypted Android storage are not certified |
| OP-07 | Current bounded Lottery v1 response; compact workspace is not bulk export | Larger snapshots/pagination/export policy and device/provider load |
| OP-11 | All changed Git paths bound to reviewed blobs; advisory symbol/effect metadata, test trace and explicit unknowns | New concurrency/consumer acceptance after publication; deployed/browser/managed/device behavioral gates |
| OP-08 / OP-09 | Existing dormant draft policy and protected visual requirements preserved | Unified Sync V2 policy and protected visual track remain deferred |

The [foundation register](foundation.json) adds six source-linked rows for these boundaries, privacy diagnostics and dormant Sync readiness. The local SQL witnesses do not certify production permissions, provider schemas, latency or capacity. Device operation and protected visual acceptance remain out of scope.

### Unified Sync V2 readiness (no implementation)

| Boundary | Current source | Later integration decision or proof |
| --- | --- | --- |
| Identity and authority | Owner/company scope and immutable operation receipts are verified locally. Web and Android have separate authoritative writers today. | Confirm the authoritative writer for each approved operation; old-client behavior and compatibility remain explicit. |
| Command and outbox | Existing device encrypted queue and Daily Ledger journal primitives; approved fixture replay rejects changed digest. | Use an atomic command/data/outbox adapter, not parallel writers. Re-test interruption and lost acknowledgement with exact same IDs. |
| Server receipt | Current protocol validates company plus operation identity; success variants distinguish initial commit from replay. | Verify the approved server receipt transaction and replay with every adapter. |
| Ordered change feed | Local cursor primitives exist. Daily Ledger does not acquire a unified feed from this tooling. | Establish server cursor ordering, catch-up, ownership and retention before enabling anything. |
| Recovery and financial invariants | Current completed fixtures preserve protected owner/amount semantics and the existing backup formats. | Define conflict resolution, retention, recovery objectives and device compatibility separately. Physical and managed evidence remains outstanding. |

## Closure receipts, provenance and scope boundaries

Use the corresponding rows in [foundation.json](foundation.json) rather than a second dictionary. Anchors bind to committed source; source anchors are not runtime certification.

| Domain | Authoritative operation and behavior | Persisted shape, compatibility and reporting |
| --- | --- | --- |
| Khata Boi | Invoice and payment UI bind stable company/party/operation IDs and hand off to the gateway; PostgreSQL writes vouchers and derived effects in the scoped transaction. Native validates actor and dispatches its separate local writer. | Positive integer minor units, explicit date/reversal and company-party constraints; ledger and cash/bank outputs are derived. Encrypted native snapshot chunks/digest and applicable local draft events share a commit; v1 device export checks container and top-level version, not every opaque historical leaf. Uncertain native commit restores the persisted state or locks the actor. |
| Lottery accounting | Scoped v2 command writer with durable receipts; v1 compatibility fails closed for invalid/retired data. Local getWorkspace may materialize recurrences only with guarded change. Results and inspection are not money writes. | Tenant/model/ID, ordering and bounded JSON format; preserve cash, bank and non-cash PWD independently. Opaque old snapshots or future paged transfer are not inferred. |
| Daily Ledger | UI/native or Web command adapter chooses validated journal commands; distinct Web SQL and encrypted local journal. Assignment and bill/loan settlement bind same-owner obligations; reports project integer signed postings. | SQL owner+operation uniqueness, owner+revision and same-owner reversal; local journal/outbox formats are distinct. Versioned Web receipt and paging evidence; snapshot compatibility limited to existing decoder and tested archive versions. |
| Customer View | Sender and recipient scope, revision and permission drive push/pull/ack of a statement projection, not a posting. | Link UUID and module/company/party scope; bounded revision-ordered mailbox and current declared server expiry; partial/offline out-of-order cases require verified reset/resync, not overwriting ledger data. |
| Identity / configuration / infrastructure | Central verifies identity; app derives workspace/tenant scope, Daily DB role and config have an explicit fail-closed boundary. Private OLAB write is exact-revision, allowlisted evidence only. | No direct auth vault or managed DB schema readback. Source-supported validation and grants are not deployed permissions. No new service or telemetry. |

- **OP-05:** fresh disposable Khata and Lottery SQL witnesses preserve accounting/tenant/operation invariants and source SQLite fixture validates duplicate IDs, cross-owner reversal and failed-outbox rollback. Reuse prior paired Web/PostgreSQL ↔ SQLite fixture evidence; distinguish this execution's PGlite from an independently instrumented physical SQLCipher runtime. No broad parity claim.
- **OP-04/07:** fresh recovery fixtures verify encrypted archive/owner checks and distinct independent restore points. Instrumented bounded Lottery v1 fixture preserved 1,501 IDs and 3,000/0/500 cash/bank/PWD paise, rejected 6,001-party over-limit payload. Median parse 8.25 ms, staging 195.35 ms and reject 3.55 ms over six iterations; cumulative worker RSS 329,084 KiB, not Android RAM or capacity certification. SLO, larger export protocol and cross-archive atomicity unchanged.
- **OP-11:** no identities removed; exact-path mapping and source anchors are the structural lane, not certification of physical/managed behavior. Preserve original 23 OP dispositions and addenda; named local evidence above supplements OP-04/05/07/11, not a silent closure. OP-08 and OP-21 remain deferred with Sync V2 OFF; OP-09 protected visuals and PERF-R8-01 live/device obligations remain.
- **Unified Sync V2 readiness:** isolated `develop/sync-v2` (`dfcc6a8`) and `feature/unified-sync-v2-completion` (`170fa66`) objects inspected without branch mutation. Candidate must not enable either. Proceed only after per-operation capture and authoritative writer parity, atomic command/data/outbox, exact receipt and ordered scoped feed, cursor/snapshot compatibility, and old-client reject/upgrade + restore/rollback fixtures. Separate owner policy is still needed for genuine conflicts, device/session revocation, version support, receipt/tombstone retention and RPO/RTO. Real secure storage, managed grants, and authorized device evidence remain separate. Architecture review is not Sync implementation approval.
