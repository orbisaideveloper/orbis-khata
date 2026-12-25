# Play 28 to 33 external Android probe

Release remains on hold. The checked-in probes run without product changes,
instrumentation, test APK, injected session or cloud access. The CP29 host matrix
is a separate gate. The existing OQE ordinary-upgrade-preflight tests now exercise
the safety checks without an SDK. They cannot establish device acceptance.

## Private runner contract

Use a dedicated unprivileged disposable Linux VM, trusted SDK with platform-tools,
emulator, command-line tools latest, build tools 36.0.0, JDK, Python 3.11+, Node 24,
KVM and preinstalled system-images;android-35;google_apis;x86_64 with Pixel 6 profile.
Use an empty private HOME, trusted PATH, no mounted credentials, USB passthrough,
forwarding, shared ADB socket, network devices other than loopback, or other processes
listening on local services. A namespace check alone cannot attest VM provenance.
Use only the owner-held standalone ordinary Play APKs. Mount a read-only ephemeral
private volume containing 28.apk and 33.apk under /private/input. Transfer from
the owner-controlled source before isolation. Do not embed URLs, tokens, or APKs
in Git, Actions artifacts, caches, or logs. Keep /private/out external and empty.
Discard VM and volume after collecting the redacted receipts. If a future private
runner is separately approved, use the same offline transport on already-owned
capacity. No hosted dispatch or paid runner is needed or authorized. Public CI
must run only synthetic tests. The executable refuses CI device execution.

From the checkout, use fresh report paths for each invocation.

```sh
python3 -B scripts/oqe/play_upgrade.py probe --sdk /opt/android-sdk --report /private/out/probe.json
python3 -B scripts/oqe/play_upgrade.py inspect --sdk /opt/android-sdk --old /private/input/28.apk --new /private/input/33.apk --report /private/out/identity.json
python3 -B scripts/oqe/play_upgrade.py execute --sdk /opt/android-sdk --old /private/input/28.apk --new /private/input/33.apk --report /private/out/device.json
```

Only readiness and identity checks can return 0. A block returns 2. Even a complete
Daily Ledger observation returns 3, PARTIAL, release HOLD. Missing, malformed,
interrupted or stale output is never success. Do not continue past a failed check.
The SHA-256 pins are for codes 28 and 33 exclusively. Reuse requires new artifact
review. The existing preflight checks package, signer, standalone manifest and
alignment. Drive metadata hashes alone cannot establish signing or installation.

The runner creates its own AVD and checks the live process, random AVD name,
serial, device count and transport. It verifies installed APK bytes, version, UID
and first installation time. The second install uses replacement only. No app
data is cleared. A fresh English UI must expose a verified account and an empty
Daily Ledger. The normal controls record 500.01 received and 300.02 paid with
two unique synthetic notes. Every observed readback needs the same markers, row
amounts, running balances, totals and closing 19,999 paise. It requires old restart,
in-place upgrade and upgraded restart. Only hashes and synthetic amounts are
retained. Exact accessibility selectors derive from source and remain unverified
on both signed releases. Hidden, translated or ambiguous controls block the probe.

## Outstanding prerequisites

The reviewed source has a DEV-only guest route (src/App.tsx). src/auth/useAccount.ts
restores a previously enrolled identity or starts Central authentication.
src/auth/customer-session.ts sends a POST for login. A fresh emulator lacks an
enrolled database. Neither a read-only production login nor offline bootstrap
has been established for code 28. The source mapping for that code is still unknown.
The ordinary protected store also requires hardware-backed keys. An AVD is not
evidence of physical Keystore continuity. Stop on login, device protection or
hardware refusal. Never weaken the checks or preload app state.

AndroidLedgerLocalBackup supports legacy local-file recovery through the share
sheet and a separately saved recovery code. The automation deliberately refuses
foreign windows and does not read recovery codes. Device backup and second-profile
restore remain unverified. Cloud Drive backup is out of scope. Lottery books,
posting IDs, actual SQLCipher and Keystore continuity and physical installation
remain separate requirements. No scope here authorizes Main promotion.
