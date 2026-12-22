# Khata Test: Play parity and delivery evidence

First anchor the candidate to the exact signed source for the active target Play
track. The 21 December 2026 owner Console showed Khata Boi 1.0.31 (32) serving
Closed and Internal testing. Android CI run 50503913274 published the signed
versionCode 32 AAB for 3706ce849d6266d9ea8fd40ebe7b703cc5d710bb. Do not call that
the public production track or assume its device rollout. Recheck the intended
track for later releases. Use the existing signed Khata Test app as the
**upgraded package**, never the Play app: isolation relies on separate package
storage, a persistent QA certificate and the already-approved isolated link.

| Gate | Evidence required before parity is claimed |
| --- | --- |
| Build and menus | Document exact Play SHA and candidate tree. Compare routes, controls and statements in the same Android configuration. Enumerate approved product changes and test-only differences. |
| Local account flows | Run `bash scripts/verify-khata-apk-parity.sh <verified-Play-SHA>`. It requires the scoped host and Chromium tests to actually pass. |
| Signed upgrade | Verify package, signer and increasing version code. On an authorized emulator or test device, install the previous signed Test APK, write synthetic entries, replace with the candidate without uninstalling, and compare reopened books and identity. Do not substitute a fresh install. |
| Lottery | Compare older posted bills, distinct receipts, and corrected entries in Daily Entry, Seller Ledger (one-day and wider date filters), PDF and the test Customer View. Assert amount, running balance, exact party and no duplicates. |
| Khata Boi | Compare the same seeded account/party across local entry, ledger and PDF; verify reopen preserves IDs and amounts. Do not reinterpret the existing Lottery-only live QA relay as authorization for a Khata Boi hosted link. |
| Online | Use only the pre-approved test sender/recipient link. Verify disconnected/retry and recipient persisted acknowledgement; no new invitation, changes to account scope or writes to live financial books. |
| Final evidence | Separate synthetic browser, emulator, hosted-account and owner observations. In-memory fixtures do not certify a signed upgrade or live delivery. Missing mandatory evidence blocks the parity verdict. |

## CP22 permanent Owner workflow — 22 December 2026 IST

One canonical product, not two accounting apps. The verified Play target
3706ce849d6266d9ea8fd40ebe7b703cc5d710bb is an ancestor of both the previous QA
head 61b11e50ac053d8dde50cce9481f566db3cea8d1 and the fetched main
e64b37eece4ba78ce9e16318f04cd7a60bfc66d0. Their merge base is
6aa9c88b7b36ffd1fbe0ecd9bc73650a941475f7; main was one commit ahead (official
lottery PDF links), test nine commits ahead. The main-only commit has been
merged into the local test branch, preserving CP19–22 and leaving main unchanged.

Mandatory sequence: exact main baseline → isolated test branch → same product
implementation → local OQE / changed regression / existing regression → signed
test APK → owner physical acceptance → separately approved main merge →
separately approved release. No reimplementation for main. Review database
migration compatibility, source diff, dependency and QA-only package boundaries
before merge. Retain QA test sources; normal releases disable QA menus, synthetic
test data, diagnostic bridges and private QA transport.

Product logic uses platform capability, not the QA flag; Seller recovery now
uses the phone-local route on both Android packages (web remains online).
Approved QA-only differences: package/signer/storage, diagnostic menu, read-only
existing-link discovery and scoped relay transport, no invite/revoke/other links.
The private relay shares the client statement contract but is a deliberately
different server endpoint; hosted delivery parity is NOT certified. Do not remove
its containment or route QA writes to production without a verified safer design.
No auth session or user token was read from the owner's device; exact authenticated
HTTP failure remains unknown. CP22 adds sanitized boundary diagnostics.

The parity script enforces pinned ancestry and detects new unreviewed QA flag
locations; it is not a semantic equivalence proof. An independent source review,
real persisted upgrade, browser and actual approved link delivery remain gates.
