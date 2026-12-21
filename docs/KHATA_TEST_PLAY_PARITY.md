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
