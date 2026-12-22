# CP23 — Scoped Khata Test corrections / 22 December 2026 IST

## Evidence baseline
CP22 remote 83c8d033d5ce4f746da7f434f88b6ea69a2ffb50, tree
fccf3b1098b3bc9884a944878f495890041e801a, 315/315 tests across 35
files, 10/10 local gates, CI run 50981720519. Test APK versionCode 9.
Owner report 63c1d95b-ca87-4a12-ba31-23722bb7e7ae, 11:12:17 IST:
10 synthetic PASS; native Receipt/provider and Cleanup FAIL; approved link HTTP
422; mapping PASS, release FAIL. Raw JSON attachment not available to this
execution scope; owner report summary and source/log evidence obtained separately.

## P0: SQLCipher global connection teardown
Pinned Capacitor Community SQLite provider implementation of
checkEncryptionSecret calls closeAllConnections **on every verification**.
Native QA lifecycle reopened source then opened/reopened restore, implicitly
closing source and possibly primary. Receipt write and following cleanup match
observed missing native handle. Static dependency check and multi-handle mock
with exact destructive provider behavior reproduce the hazard. Shared driver now
uses existing protected hardware wrapper, initialized native encrypted secret
comparison in UtilsSecret.getPassphrase (boolean proof only), no global
reconciliation, no stored key generation for QA, named owned handles only.
Retain ownership after partial open; cleanup/retry own handle only; foreign or
unknown same-name handle fails closed. Primary schema error closes owned handle;
rollback failure quarantines port. Receipt requires independent close/reopen,
stored digest and repository readback. Old partial QA records quarantined,
never deleted or promoted retrospectively. Corrected physical proof pending.

## P0: QA relay JSONB transport
Read-only Supabase logs in owner run window showed four P0001
SHARE_NOT_AVAILABLE events at statement_relay_v2 first binding SELECT RAISE line
21. Read-only exact singleton/consent aggregate: all identity, module, company,
party and display predicates 1/1, enabled, approved; QA revision/ACK both zero.
Deployed QA Edge v3 source matches old repository adapter. postgres.js 3.4.7
infers untyped text parameter from server OID; $1::jsonb infers 3802 and applies
JSON.stringify to already-stringified input, creating a JSON scalar string;
p->>'id' NULL produces identical P0001. The mandatory isolated HTTP test
uses actual pinned serializer and PGlite parameter inference/RPC to recreate the
exact error and confirm $1::text::jsonb sends object once. Sender/receiver
publish, pull, durable protocol ACK, foreign identity denial and rollback
tests pass in isolated PGlite; original statement and mailbox unchanged.
Main uses tx.json(object) already. Minimal private QA Edge fix changes only
`$1::jsonb` to `$1::text::jsonb` in isolated adapter; authoritative product
wire validation, identities, existing link and SQL function unchanged.
Deployment of the existing dedicated QA-only Edge endpoint requires the
owner's separate approval; no production or DB migration authorized.
Hosted authenticated physical readback/delivery remains pending until verified.

## OQE advancement
Eight registered seeded synthetic product oracles: Khata/customer reconciliation,
pricing precision, inventory, Daily Ledger, SBA, masters, workbook bytes and
Lottery commission/TDS, split receipt, duplicate rejection and simulated reconnect.
Prior immutable fixture history contract remains 10 cases. Independent integer
expected values compared with actual shared product functions. Real native isolated
Daily Ledger plus approved link read-only proof separate. Periodic bounded
CPU/PSS/Java-heap/thermal sample, measured peak not actual hardware peak,
no leak-freedom claim. Explicit actual execution vs catalogue vs external CI
receipt, missing/duplicate executable evidence fails closed; overall release
remains FAIL. Physical native all-module, PDF render/print, authenticated online
delivery, populated signed upgrade and complete feature acceptance are open.
No changes to actual customer ledger, production routes, permissions, main,
Play, Sync v2 or Game. No paid operations.
