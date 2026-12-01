# ORBIS Daily Ledger — Phase 1 single-device offline-first candidate

Decision (2026-12-01 IST): one signed-in Android device is the authoritative Daily Ledger. All personal ledger entries, category records and their transaction links remain in the existing Android SQLCipher store. Multi-device automatic financial sync and the draft remote transport are intentionally deferred to a later subscription phase. The future transport interface remains in the source but is not exercised by the native Daily Ledger UI.

## Local encrypted backup, separate from synchronization

- Android Daily Ledger always displays the **Encrypted phone backup and restore** panel; it does not depend on a staging or Drive setting.
- Generate a cryptographically random 256-bit recovery code; the code is not stored by the UI. The owner must save it somewhere other than the same backup file. If lost, the encrypted archive is unrecoverable.
- After acknowledging code custody, export the existing authenticated AES-GCM Daily Ledger archive (journal + category catalog + stable-ID assignment links), re-verify it locally, and open the platform share sheet to save it to Files or secure removable storage. A share-sheet result is **not proof** that Files finished saving; the owner must check the destination.
- Restore by explicitly choosing the archived file and entering the matching recovery code, checking the preview and confirming. Preview validates the archive and verifies ledger history. The existing repository restores transactionally, rejecting mismatched history or category revisions; a fresh preview is checked before commit.
- This is a **manual backup flow**. Automatic scheduled local backups, full native file-provider selection, and recovery on a physical Android device are not certified. The staging-only Google Drive backup is untouched and is not part of this offline promise.

## Safety and release gates

- No change to accounting postings, old journal wire/digests, Khata and Admin remote authorization, PostgreSQL migrations, or multi-device sync transport.
- Existing Central login remains required for first enrollment; the device-local restore/reopen policy is unchanged.
- Existing 2026-12-01 two-repo Khata/Admin candidate remains the basis. This commit changes Khata Android UI and backup panel only.
- Relevant regression tests 58/58 pass (6 suites); typecheck, scoped Oxlint, production build and worker check, JSCPD zero clones pass. KNIP is blocked locally by `oxc-parser` `ArrayBuffer allocation failed` under Node 22.16; rerun in GitHub CI. Existing pinned dependencies could not be freshly installed in this Chat container; tests used the previously archived dependency tree (different lockfile), so exact-lockfile CI acceptance is still mandatory.
- No physical Android share-sheet or restore validation, AAB, Play, production migrations, deployments, GitHub push or official CI on this commit. Do not call this release certified. Before distributing to real users, verify new encrypted file + recovery-code custody + reinstall/restore with actual Android hardware; verify no data are lost if account owner switches.
