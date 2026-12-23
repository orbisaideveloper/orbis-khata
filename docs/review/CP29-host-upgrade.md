# CP29 populated host upgrade gate

Use a clean full-history checkout of Main descended from c47229e with the complete CP28 historical ref (cp28-verify/20261222, 2a8da3d) available locally, Node 24 and locked dependencies.
Run `node scripts/oqe/upgrade-matrix.mjs /absolute/fresh/path/outside/checkout.json`.
The existing local OQE plan writes the same receipt with suffix `.upgrade.json`.
Khata Quality archives it and ordinary Android requires it before building. No secrets
or connected services are needed. Missing history blocks this gate. CP28 is a read-only fixture.
The isolated CP28 signing exception is excluded from Main.

## Evidence boundary

The frozen anchor is 2a8da3d42221c56477e64fc6d10ece79b28ca11c. The receipt maps
each inventoried path and exact Git blob to every reachable anchor commit. A null
path is absence. Five distinct schema, SQLite repository and financial archive
tuples select reviewed representatives. They exercise real SQL creation, reopen,
idempotency, conflicting replay, owner isolation, rollback readback and, where
present, archive interoperability. The earliest opaque outbox fixtures do not
claim financial snapshot support. 125 commits lack those paths. Other path maps
are inventory only. Blob equality alone never establishes APK provenance.

The existing critical regression tests/lottery/host-populated-upgrade.test.ts
runs seed, candidate verify and old rollback on Play code 32 source 3706ce8,
CP28 source 2a8da3d and Play code 28 source 2fdb662. It checks synthetic owner and party IDs, two equal receipts,
stockist and seller balances, combined posting replay, Daily Ledger income and
transfer, journal counts, nonzero balances, fresh restore twice, authenticated
reopen, actor isolation, corrupt archives and corrupt or missing state. The host
uses Node SQLite and software AES. Device lock, SQLCipher and Keystore are mocked.
Archived receipts contain no keys, plaintext snapshots or customer rows.

## Change control

Changes to watched storage paths stop the gate. For a persisted change, inventory
its exact source and new blob, add a populated transition fixture or document and
pin independently reviewed unchanged-format evidence, then revise the gate with
negative tests in the same review. Keep earlier representatives. Review new
persistence outside watched modules explicitly. A squash without the trusted
anchor history requires provenance review. Do not substitute a nearby commit.
The Test-with-Change product mapping remains unchanged because these are test and
workflow files. The existing regression registry and registry-self-test own the
fixture and gate negatives. Sync v2 remains paused.

## Play 28 mapping

Run 49956008266 artifact 17071572603 maps code 28 to
2fdb662f26a8b35d4929df63e5ac52ffb2015473, tree 53ecaea7476ab92a042ca0febe5d2cd447282c14.
The signed AAB SHA256 is 863981435463e5066743922a9f323a983938ced16aed073a7324bb629d6bdf2a.
The private comparison with Play APK 08be075cd59ce3227e92622466196e7e9a12e75c0b2916fa4107207a81993cd2
matched 168 assets and four native libraries. DEX differs. OQE checks the pinned
source and its b1f37cd adapter group, then exercises the exact source separately.
The gate uses no private binaries and cannot verify physical installation.

## Device evidence still required

Keep Play 15 unresolved until exact source or trusted artifacts are linked.
Signer agreement between Play 28 and 33 is identity evidence only. Earlier Daily
Ledger formats are inventoried but lack populated cross-version execution.
Keep the existing release blocks. No hosted or physical result follows from this gate.

For a separately authorized device runner, require an allowlisted wiped disposable
AVD and verified artifact SHA, ordinary package, complete splits, signer and
increasing codes via ordinary-upgrade-preflight.mjs before any installation.
Reject unsupported split sets. Use an isolated synthetic account and deny production
network access. Drive an external UI harness through old save, force-stop, offline
readback and backup, then install in place without clearing data, restart and
reconcile the same IDs, paise, statements and restore on a second disposable profile.
Reject missing evidence, mock bridges, lost keys or unexpected network access.
Keep UI receipts private and destroy only the disposable profiles. This is a design,
not an executed Android runner. The release app needs a proven isolated login/seed
route and a separate hardware device check.
