# ORBIS Khata · Next 21 · Setup 01

6 December 2026 IST. Base main `ca8b77cf783fc7a0085fbc07bab03f6ccc47a83f`, tree `5843995004bd48818bd5f12eb527307c45d1a3dc`. The prior exact main E2E and Quality runs 47607109629 and 47607109549 passed. No Batch 04 commit, handover or branch was present in the checked history/refs. The pinned handover URL identifies this candidate. Package manifests and all three image checksums matched. Private source references and synthetic screenshots are excluded from Git history.

| # | Status | Result |
| --- | --- | --- |
| 1 | PARTIAL | Android build already forwards the Daily Ledger flag. Availability tests pass. Actions variable read returned 403; SDK/device build and actual APK entry not verified. |
| 2 | PARTIAL | Existing Google flow preserved, provider-mock and password/profile regressions exercised. Managed Google / physical Android remain NOT TESTED. |
| 3 | BLOCKED | Current Khata Central profile returns contact email, not a verified linked-identity list. Never display a contact address as verified Google identity. |
| 4 | PARTIAL | Account & Settings now renders menu left, title centered and back right, in that keyboard order. Appearance-specific header still pending. Navigation stack unchanged. |
| 5 | PARTIAL | Profile menu viewport width and max-height bounded; mobile/desktop test passed. Tablet, zoom and physical safe-area matrix pending. |
| 6 | PASS, scoped | Profile summary shows an avatar initial, Your Profile and real profile/account values. Existing accessible Edit profile control and save/reload preserved. |
| 7 | NOT TESTED | Google button appearance remains as before; no approved provider-button styling added. |
| 8 | PARTIAL | Khata Home already has route-based aria-current. Lottery highlight/back acceptance still pending. |
| 9 | BLOCKED | Needs authorized Central endpoint returning per-provider verified identities and safe actions. |
| 10 | BLOCKED | Current link flow verifies a same-account exchange; multi-link enumeration, secure unlink and account switching are not certified by the current Admin contract. No Admin changes. |
| 11 | PARTIAL | Added requested profile header/summary and separators. Full linked-account rows, action ordering and screenshot fidelity remain incomplete. |
| 12 | PARTIAL | Existing legal links and deletion explanation pass the browser case. Separate settings sections and final approved ordering remain incomplete. |
| 13 | PARTIAL | Shared optional Lottery Classic monospace and Khata Classic Georgia/serif stacks, Bengali/Devanagari fallbacks, tabular numbers. Native render and print font matrix pending. |
| 14 | PASS, scoped | Font preference persists on the device/browser without changing the theme. Existing appearance preserved until a choice. |
| 15 | PASS, scoped | Font name left, type right, live multilingual balance sample. Both browser profiles passed; synthetic screenshots in private package. |
| 16 | NOT IMPLEMENTED | Existing hints preserved. Step-by-step accessible tutorial, replay and translations pending. |
| 17 | PARTIAL | Existing independent Customer View and safe invitation preserved; added server reservation rule. No billing or owner-sync activation. |
| 18 | PARTIAL | Khata refresh wakes foreground exchange and coalesces follow-up during an in-flight exchange. Lifecycle poll/reconnect remain. Atomic writer outbox and immediate Lottery writer hooks pending. |
| 19 | PASS, isolated scope | Existing 30-day expiry, fresh reset and late-ACK safety preserved and exercised. Oversize pagination and physical durability acceptance pending. |
| 20 | PASS, isolated scope | Owner-wide 20 distinct ORBIS recipients; both pending and accepted reserve a slot. Same recipient may have multiple scopes. Revoked entries do not reserve. Old over-limit rows remain. No pricing/payment change. |
| 21 | PARTIAL | SQL, native PostgreSQL concurrency, relay protocol and browser fixtures exercised. Two physical Android clients and live deployment acceptance pending. |

## Technical delivery

- Customer View quota is additive migration `20261206123000_customer_sharing_free_limit.sql`, after `20261121182053_customer_statement_relay.sql`. Trigger covers current relay and the older Lottery permission bridge. It serializes new reservations with the existing per-owner lock and compares the canonical recipient display ID across scopes. Existing 100-row transport guard stays separate. Table is private and RLS-enabled. No Edge contract or credentials changed. Before release, separately approve the migrations, verify the current Edge relay version and test two synthetic devices. Roll back the new policy by disabling/removing the quota trigger under a reviewed migration; preserve all permission, statement and financial rows. Reverting the frontend restores previous presentation.
- Sync v2 remains paused at `170fa66e9260914226e54773903165edbafa0219`. App/header/profile/font changes are **NONE** for financial operations. The reservation and foreground hooks are **COMPATIBLE** as separate read-only delivery. Invite IDs and per-link revisions remain the same. No financial operation IDs, child identities, receipts, unified feed, posting, balances or projection schema changed. Future durable publishing intent must be reconciled with the frozen owner writer/outbox architecture before adding new financial hooks.
- Executed provider-mock/unit, profile/mobile-desktop, font/theme mobile-desktop, foreground coalescing, PGlite policy/relay and native PostgreSQL concurrency. Test-with-Change maps the changed source blobs and executes the foreground regression. Added DB-RELAY-01 and a mandatory result artifact to the existing Full Web workflow. New selector duplicates: zero in changed and inspected shared stylesheets. Existing duplicate counts are documented in the private evidence log and remain separate. No full local coverage or release certification.
- Android parity is verified only for shared React source and Chromium layouts. No signed APK/AAB, real Google exchange, physical Android or production relay verification. Exact main SHA/tree, CI metadata, commands and recovery instructions are in the private package. Stop after authorized push under Setup 01.
