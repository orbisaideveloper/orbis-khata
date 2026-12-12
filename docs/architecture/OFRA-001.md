# OFRA-001 · Foundation register and evidence runbook

The versioned semantic source is [foundation.json](foundation.json), not the Drive summary. OLAB resolves each declared source anchor against the selected commit and projects it into B01–B10 without inferring deployment or runtime associations. Existing OMAIR, Test-with-Change, ADR and incident identities still govern their respective scopes.

| Approved priority | Reused evidence | Integrated locally | Remaining disposition |
| --- | --- | --- | --- |
| 1. Data and write ownership | SQL migrations, native runtime, Daily journal, relay and Central session guards | Source-linked owner/keys/units/transaction/reader register for the six domains; disposable schema dictionary | PARTIAL: historical JSON/SQLite per-field and all-operation provenance are not inferred, deployed schema not read back |
| 2. API/native/DB compatibility | Edge validation, SQL RPCs, Java Capacitor bridges, Daily receipts, Customer View v1 | Source-linked wire boundaries, version and fail-closed notes | PARTIAL: no exhaustive field-level bridge matrix or independently managed deployment checks |
| 3. Financial invariants | Khata settlement/reversal, warehouse/production/expense, Lottery split, Daily journal/SQL tests | Authority, amount units, replay and derived-report relationships linked to executable evidence | PARTIAL: does not certify each business operation or real-device acceptance |
| 4. Enforcement and mapping | Original OLAB parser, stable IDs, tombstones, diff/impact, cache; existing OMAIR | Reconciled with current base, exact mapping and OFRA stale-anchor check, cold verify; manual hosted job remains opt-in | BLOCKED (hosted): exact publication and manual dispatch approval; automatic/mandatory promotion separate |
| 5. Observability and errors | Existing native sanitized stages and gateway redaction tests | Strict allowlisted owner index, bounded metadata and structural status; existing authorized connector handover | PARTIAL: no continuous Drive writer or service telemetry/alerts activated |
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

- The LSRE pilot keeps the original export job independent. Both generation and cache-free verification must pass; missing intent or a stale source anchor is not a successful run. After independent hosted evidence, a separate change may propose enabling a non-required push verifier. Do not change gate policy or add secrets to make this candidate run.
- `owner-index.json` is an allowlisted projection: exact source commit/tree/range, mapping status, counts, deterministic digest and review boundary. Raw source metadata stays in the evidence package. A hosted workflow must not infer Drive permission from local connector access. Manual or Dot connector delivery to the existing private location is supported; unattended writing is **not active**. If it is needed after hosted pilot, authorize only a connector action targeting the existing private folder and canonical index, with no broad Drive scope or permanent credential. Recovery link, test results and known limitations are appended by the operator after validating readback.
- Trust counterexamples: a Git blob can have the expected path but different content; a cache or report can be tampered; a live grant or dynamic writer is not proven by a source anchor; an installed device can behave differently from fixtures; provider/owner data is not valid test payload. Use exact blobs, cold rebuild, explicit unknowns, disposable evidence and independent acceptance rather than extending a production permission boundary.
- The compatibility foundation is published; this operations change is a separate candidate. Isolated branch observations are not implementation permission. Sync V2 OFF; Business Collection HOLD. No migration, merge of Sync branches, Play release or Render deployment.

## Local completion extension

| Lane | Execute / inspect | Interpret |
| --- | --- | --- |
| Daily Ledger and offline primitive SQLite schemas | `npm run --silent architecture:sqlite-evidence -- "$HEAD"` against an exact committed SHA | In-memory SQLite opens the committed literal DDL twice, checks FKs and exports fields/keys. The offline primitive schema is not live. No SQLCipher, device keys or user data used. |
| Current wire and native shapes | Generated B06 contract inventory; re-run OLAB clean against exact candidate | Candidate ranges report selected TypeScript object/union shapes, declared validator parameters, and native annotated method names. External declarations, unsupported signatures and dynamic JSON retain unknowns. |
| Historical and SQL compatibility | `architecture:schema-evidence` plus migration/retention and contract tests | Current ordered migrations, function input/result signatures, role execution as seen in fixture, old versions that must reject/upgrade, not effective production grants. |
| Resilience | Existing backup and restore suites, disposable PostgreSQL concurrency parity and SQLite no-device validation | Same fixture authorization/owner constraints. External provider permissions, true device and production scale are separate. |

Historical contracts remain anchored in current migration sources and tests, not guessed from active wrappers. See Lottery v1 store fail-closed and v2 idempotency, Daily v1 journal/outbox, owner-scoped schema fallback, financial backup legacy/current codecs, and Customer View revision resync. An archived format not exercised by a fixture is not certified. There are no changes under app or migration directories.

Published foundation acceptance and candidate rollout are distinct. Review this exact candidate before publication, and separately authorize the optional automatic push reporting setting. Manual opt-in remains available regardless of that setting. Run a separate reviewer check on the actual production/managed deployment and Android device using only approved test accounts/devices. Preserve existing thresholds and issue holds. No automated Drive writer is installed; the generated private allowlisted index can be written and independently read back with the existing owner connector. Adding an unattended writer scoped to this existing destination remains a separate authorization.

## Operational extension coverage

The current register adds eight operation-level ownership routes (invoice, correction/report, inventory, expenses, Daily Ledger, Lottery, Customer View and restore), linked to exact existing fixtures. B06 adds bounded direct validator action and field references; fields inside helpers, aliases with no body, and dynamically constructed payloads remain explicitly unresolved. OMAIR unchanged. The local operational adapter is tested with multi-ref, nonancestor, rename/deletion, corrupt, duplicate and interrupted cases. Without a successful independent hosted pilot, keep automatic GitHub activation staged only. Real device, managed credentials/permissions, unsupported historical data, and live capacity/restore are separate evidence. No architecture rule changes product accounting.
