# Khata Boi Android release

Owner-approved preparation, 6 November 2026. Base main:
`d26981d389f3f5ca727a56eb769e1bda70f0b150`. Not release certification.

## Architecture and identity

- App: Khata Boi; developer: Orbis AI Developer.
- Application ID: com.orbisaideveloper.khata, matching the owner's Console draft.
- Capacitor 8 packages the existing React dist assets. Web/Render remains separate.
- No remote server.url, alternate accounting engine, production demo, native HTTP
  authorization bypass or new database. Existing financial documents stay intact.
- Android origin is https://localhost. Central Admin and Khata Edge must explicitly
  allow this exact origin AND retain live session/company authorization. CORS is
  not authorization. Do not use wildcard origins or disable authentication.
- Android and web have separate local sessions/pending state, using the same cloud
  books after secure login. No token copying or automatic financial resubmission.
- Android skips Service Worker registration. Bundled screens are not offline books
  or offline posting. Online identity verification remains required.
- Recovery links finish on the existing HTTPS web app; sign in again on Android.
  Automatic verified App Links are not implemented.
- PDF/XLSX use the Android share chooser, cache-only FileProvider grants and private
  temporary files. Files remain until Android clears cache because recipients may
  read after chooser return. Backup/device transfer are disabled. Uninstall loses
  local pending state; finish uncertain operations first. Cloud data is not a backup.
- No contacts, camera, microphone or broad-storage permission added.

## One runner

Prerequisites: Node24, locked npm dependencies, JDK21+, Android SDK36 with compatible
build tools. The owner reviews/accepts applicable SDK terms in their environment.
Native Android SDK tools are not guaranteed on Termux ARM64; GitHub Ubuntu is the
planned build host. No new wrappers/installers.

Set public build variables VITE_ORBIS_CUSTOMER_API_URL and VITE_KHATA_DATA_URL to
reviewed existing deployment addresses. Never put service-role keys/tokens in VITE
variables. VITE_KHATA_DEMO, VITE_KHATA_GUEST_UI and VITE_KHATA_PREVIEW must be absent
or false. Missing endpoints/guest flags fail closed in the runner.

`python3 scripts/khata.py test android`

Builds web, syncs plugins/assets, runs Android lint and creates a debug APK.

Android app and activity labels are localized alongside the update prompts.
Keep any new native display strings complete for both supported Android
locales (Bangla and Hindi). Package names and URL schemes are fixed
identifiers and must be marked non-translatable.
Template 2+2 JVM tests were removed. No JVM-test PASS is claimed for NO-SOURCE.
The real PackageSafetyTest needs an emulator/device: :app:connectedDebugAndroidTest.

GitHub workflow: Khata Android candidate runs on relevant main pushes or manual
dispatch. It uses the reviewed existing public API addresses, with repository
Variables available as overrides; workflow uses JDK21 and installed SDK36. It creates an exact-SHA debug APK artifact. It never publishes, uses upload
keys, migrates or deploys. No execution is claimed before a successful exact-SHA run.

`python3 scripts/khata.py test android-release`

Requires owner-controlled environment: KHATA_UPLOAD_STORE_FILE (absolute path),
KHATA_UPLOAD_STORE_PASSWORD, KHATA_UPLOAD_KEY_ALIAS, KHATA_UPLOAD_KEY_PASSWORD,
KHATA_ANDROID_VERSION_CODE and KHATA_ANDROID_VERSION_NAME. Release Gradle tasks
also reject missing signing/version configuration. Never use the debug key.
Keep upload key and recoverable backup outside git, chat, screenshots and shell
history. No key has been generated. Verify AAB signature/certificate, package and
version before upload. Only a successful release build creates:
android/app/build/outputs/bundle/release/app-release.aab.

## Mandatory release order

1. Reviewed canonical mobile/desktop preview and owner approval.
2. Separate approval for exact Android-origin backend configuration; re-test both
   API preflights, invalid sessions and company isolation. No migration assumed.
3. Real compile/lint, install APK, instrumented package safety test and BN/HI/EN
   phone checks: login/recovery, company switch, saves/retries, keyboard/insets,
   background/resume, Android Back, PDF/XLSX share and interrupted connection.
   Financial test writes use approved disposable accounts only.
4. Review security, deletion/recovery, actual backup/restore and data declarations.
   Review Lottery against current Play policies; bookkeeping scope does not itself
   establish gambling-policy permission. No policy approval is assumed.
5. Owner-requested final certification, approved push, exact-SHA Actions/Sonar.
6. Owner signing and signature-verified AAB, existing Draft -> Internal testing.
7. Complete Privacy Policy URL, accurate Data Safety, reviewer login access,
   account deletion, ads/audience/content rating, store icon/screenshots/text.
8. Console-required Closed testing and production-access review, then explicit
   owner approval for public rollout. Draft/bundle upload is not public release.

## Future updates

Same repo, application ID and signing continuity; increase versionCode each Play
update. Review main SHA -> tests -> signed new AAB -> Internal test -> approved
rollout. Play receives the bundle, not the repository. Web has separate Render
deploys. Render updates do not replace bundled native screens. Backend changes
must remain compatible with older installed versions. No old accounting entry
is replaced by an Android app update.

## Verified first-slice blockers

Live OPTIONS from https://localhost returned403 CUSTOMER_ORIGIN_DENIED at Central
Admin and403 KHATA_ORIGIN_DENIED at Khata Edge. No live setting was changed.
Local JDK17 does not meet JDK21; no Android SDK/emulator or signed AAB verified.
Playwright official browser download returned truncated archives; web preview is
not certified. Targeted adapter tests are separate from native-device evidence.
Record current exact outcomes in PROJECT_STATUS.md and the single latest report.

## Connected emulator checks

The same runner also supports `python3 scripts/khata.py test android-device`.
It repeats the guarded build and runs :app:connectedDebugAndroidTest against an already
running emulator/device. CI uses a commit-pinned emulator action on API35 x86_64,
restricted access to the disposable runner's KVM node, two real instrumented tests
(package backup/cleartext flags and bundled React startup), plus a welcome screenshot.
No customer account is used and no financial posting occurs. A passing emulator is
not real-phone, native-login, recovery, PDF target-app or signing certification.

`AndroidPublicFlowsTest#legacyOnboardingLeavesHindiLoginQuietAndAndroidBackReturnsToWelcome`
verifies the legacy automatic preference does not open a guide at Hindi sign-in
and the real Android Back key returns to Welcome without a language reset.
Manual guide launch and active-guide dismissal remain covered by
`central-account-07` / `central-account-12` and `HighlightTour.test.tsx`.
Authenticated reviewer instrumentation is intentionally skipped in debug
candidate when reviewer credentials are absent; its separate owner-approved
`android-real-user.yml` dispatch runs with a dedicated test identity.

Observed CI:3423cc5 and b68d161 Android debug compile/lint passed; JVM tests were
NO-SOURCE and are not counted as executed unit tests. First source56e97c7 was
blocked by canonical GitHub remote formatting; corrected without loosening repo
identity. Quality exposed ledger AbortError compatibility, corrected with26 focused
tests and100% new-helper scoped coverage. New instrumentation needs its own CI proof.

## Owner first upload signing setup — 6 November 2026

Owner generated and reopened the private PKCS12 upload key on their Termux phone.
The certificate SHA256 is
64899AF7336772B762E6A5177A077E7193741F0B532EB395499C7F705205091D.
The owner verified a GPG AES256 backup against the original bytes; only that
ciphertext was copied into the private Drive signing-backup folder. This is NOT
a financial/database backup. Passwords and original private key were not shared.
Owner CLI receipts confirm the four repository Actions Secrets: upload keystore
base64, store password, alias, and key password. Secret values were not read.

Manual Khata Android candidate dispatch can opt into signed_release, version_code
and version_name. Push runs remain debug-only. Emulator checks precede signing.
The same runner decodes key material into a mode0600 temporary file, removes it
on success/failure, builds the bundle and rejects an unverified/wrong certificate.
Pinned checksum-verified bundletool1.18.2 validates the actual AAB and checks its
manifest package, requested versions, no debug, no backup and no cleartext flags.
Artifacts contain only the verified signed AAB and public report, never a key.
No Play credentials or publishing operation are included. Increase version code
for every later Console upload; automatic first-release publication is forbidden.

Pending evidence: owner-approved corrective commit/push, exact-SHA quality and
Android runs, manual signed run and artifact verification, real phone workflows,
Play declarations/Internal testing. Local runner self-test does not certify AAB.

### Drive backup legacy-link repair — 23 November 2026

Local repair on main source ecf9db2 adds an explicit Confirm backup recovery link action after authenticated archive preview. It rechecks the latest archive and Google account, uses the existing immutable account recovery link and encrypted device key storage, and does not invoke restore. Legacy archives with no accessible linked/device key still require their old key once. Normal subsequent backups use the linked recovery record. Auto-backup exposes missing-sign-in/recovery-link and generic failure status, retries after five minutes or reconnect, and validates an existing archive before upload. Last verified updates only after upload/read-back success. Schedule is foreground noon/midnight with catch-up. Rebuild the Android app for these UI/runtime changes. Canonical backup P0 Drive task records test evidence and remaining device acceptance.

23 November CI follow-up for a71b59b — Quality45144790173 passed all232test suites, then failed JSCPD on a58-token repeated hook setup in auto-drive-backup.test.tsx. Extracted the shared test mount helper. Targeted15tests, TypeScript, whitespace and final JSCPD0clones pass. Android45144790181 succeeded. Step One Evidence First/Root Cause/Senior Architect/Killer Critic/QA remains the owner-required working method for ORBIS tasks.


### Native symbol coverage and signed artifact checksums

The signed candidate inspects the exact AAB, including any AGP-embedded
metadata, and validates an AGP separate ZIP at
`android/app/build/outputs/native-debug-symbols/release/native-debug-symbols.zip`
if one is produced. A separate archive is preserved only after the same
ABI/build-ID/function-table checks succeed. `INVALID` blocks the signed
artifact upload; `MISSING` or `PARTIAL` means an explicit release limitation,
not that Play's warning is fixed. Read the native-symbol JSON before any
owner-approved Play upload. `release-SHA256SUMS.txt` covers the AAB, mapping,
build report, native-symbol JSON and any verified separate ZIP. Gather those
files in one folder and run `sha256sum -c release-SHA256SUMS.txt`.

An AAB already carries its verified embedded symbols; do not re-upload
another archive unnecessarily. If a matching separate ZIP is required, use
the corresponding version in Play Console's App Bundle Explorer. Never
upload a ZIP from a different AAB, or the R8 mapping as native symbols.
Pre-stripped vendor binaries cannot be restored by switching AGP from
`SYMBOL_TABLE` to `FULL`; obtain exact matching vendor symbols or separately
approve and qualify a replacement native build. Never rebuild only the
symbols and pair them with the old vendor binaries.
