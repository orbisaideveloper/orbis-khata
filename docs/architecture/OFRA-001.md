# OFRA-001 · Foundation register and evidence runbook

The versioned semantic source is [foundation.json](foundation.json), not the Drive summary. OLAB resolves each declared source anchor against the selected commit and projects it into B01–B10 without inferring deployment or runtime associations. Existing OMAIR, Test-with-Change, ADR and incident identities still govern their respective scopes.

| Approved priority | Reused evidence | Integrated locally | Remaining disposition |
| --- | --- | --- | --- |
| 1. Data and write ownership | SQL migrations, native runtime, Daily journal, relay and Central session guards | Source-linked owner/keys/units/transaction/reader register for the six domains; disposable schema dictionary | PARTIAL: historical JSON/SQLite per-field and all-operation provenance are not inferred, deployed schema not read back |
| 2. API/native/DB compatibility | Edge validation, SQL RPCs, Java Capacitor bridges, Daily receipts, Customer View v1 | Source-linked wire boundaries, version and fail-closed notes | PARTIAL: no exhaustive field-level bridge matrix or independently managed deployment checks |
| 3. Financial invariants | Khata settlement/reversal, warehouse/production/expense, Lottery split, Daily journal/SQL tests | Authority, amount units, replay and derived-report relationships linked to executable evidence | PARTIAL: does not certify each business operation or real-device acceptance |
| 4. Enforcement and mapping | Original OLAB parser, stable IDs, tombstones, diff/impact, cache; existing OMAIR | Reconciled with current base, exact mapping and OFRA stale-anchor check, cold verify; manual pilot verified; report-only push route published and enabled | First eligible automatic push job and separate export remain to verify; mandatory promotion not authorized |
| 5. Observability and errors | Existing native sanitized stages and gateway redaction tests | Strict allowlisted owner index, bounded metadata and structural status; existing scheduled connector and strict authenticated artifact adapter | Scheduled transport can write only after a genuine eligible push and private readback; no service telemetry changes |
| 6. Capacity and resilience | Existing synthetic 20,000-party and financial/tenant/retry scenarios | Isolated timings and regression evidence, no limits or SLO changed | PARTIAL: scope not a production load benchmark; device and managed workload evidence excluded |
| 7. Recovery, migration, permission review | LSRE/DRE and recovery tests, accounting holds and existing legal/operator handoffs | Exact-source recovery, migration replay, source-linked threats and Sync readiness | PARTIAL/BLOCKED: owner-data restore, external entitlement/provider audit and device acceptance; policy decisions remain owner-only |

## Local operational workflow

Use the exact base/head commands in [OLAB-002](OLAB-002.md). Work and stage in isolation; revise reviewed intent, commit locally, generate, independently verify without cache, and run pertinent tests before sealing. A stale OFRA reference produces explicit drift and a nonzero exit. No deployment, credential or customer data is needed.

```sh
npm run --silent architecture:schema-evidence > /tmp/khata-schema-evidence.json
node scripts/verify-phase2.mjs
```

The first command uses the same disposable ordered migration replay as the second and captures only selected product schema columns and key constraints. It excludes fixture Auth/Vault tables, tenant rows, defaults and provider data. SQLite remains annotated in the source-backed register; this is not a live DB inventory.

## Operator and reporting boundaries

- The LSRE report job keeps the original source export independent. The manual pilot was verified separately; verify the activated push lane against the next genuine approved push. Never infer a successful report from overall workflow status.
- The private delivery and retry procedure is in [OLAB-002](OLAB-002.md). The report contains allowlisted metadata only, not source snippets, raw error messages, customer data, private credentials, or forecasts.
- A path with a changed Git blob, tampered artifact, inaccessible live grant, partially understood writer, or missing device proof is not verified by an otherwise green fixture.
- Sync V2 remains OFF and isolated; Business Collection remains HOLD. No migrations, release, deployment, or new retention policy.

## Local completion extension

| Lane | Execute / inspect | Interpret |
| --- | --- | --- |
| Daily Ledger and offline primitive SQLite schemas | `npm run --silent architecture:sqlite-evidence -- "$HEAD"` against an exact committed SHA | In-memory SQLite opens the committed literal DDL twice, checks FKs and exports fields/keys. The offline primitive schema is not live. No SQLCipher, device keys or user data used. |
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
| OP-11 | All changed Git paths bound to reviewed blobs; advisory symbol/effect metadata, test trace and explicit unknowns | First eligible hosted proof, deployed/browser/managed/device behavioral gates |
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
