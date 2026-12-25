# Play in-app update acceptance (private testing, no production release)

The ordinary non-debuggable app (`com.orbisaideveloper.khata`) owns the Play Core
flexible in-app prompt. The debug and `com.orbisaideveloper.khata.tablettest`
packages deliberately do **not** initialize Play updates. A manually pressed
Play Store Update is valuable upgrade evidence, but not evidence of the
application's own Update Now / Later / Downloaded / Install journey.

## Repeatable pre-release checks

1. Native policy host checks (JDK 21, Android SDK not needed):

   ```sh
   output=$(mktemp -d)
   java -m jdk.compiler/com.sun.tools.javac.Main -d "$output" \
     android/app/src/main/java/com/orbisaideveloper/khata/PlayUpdatePolicy.java \
     android/app/src/test/java/com/orbisaideveloper/khata/PlayUpdatePolicyHostChecks.java
   java -cp "$output" com.orbisaideveloper.khata.PlayUpdatePolicyHostChecks
   rm -rf "$output"
   ```

   These five groups check distribution, stale foreground generation, offer
   deferral/version change, one-hour installation deferral and failure recovery.
   They execute actual Java policy, not Android UI, download or installation.
2. Existing Android Candidate workflow: `testDebugUnitTest` delegates to the
   same checks. Existing `connectedDebugAndroidTest` discovers
   `PlayUpdatesInstrumentedTest` and exercises the real dialog controller with
   Google's `FakeAppUpdateManager` only inside Android test source.
   The instrumented dialog assertions wait for the exact text in the actual
   visible application window (bounded to five seconds), and use Espresso's
   explicit dialog root for displayed-text checks and clicks. Absence is
   checked across all application windows and must remain stable for 300 ms;
   a missing/unobservable application window is not a passing absence check.
   This prevents false misses on the underlying WebView during dialog attachment.
   Run #325 reached the offer title and timed out before clicking mixed-case
   buttons. Android 15 TextView exposes transformed text to accessibility.
   Check the exact resource in the visible dialog, read the enabled button’s
   rendered layout on the UI thread and require that exact accessible label
   before the resource-matched click. No case folding or longer timeout.
   The failed report lacks a node dump. Confirm the diagnosis on API 35.
   Cases: no update / immediate-only, Later and one-hour deadline, Update Now
   and simulated consent/download, background completion/resume, install
   deferral/complete, download failure, completion task failure and delayed
   installation failure and replacement of a stale offer by a late failure. All provider states are synthetic. The ordinary
   debug APK continues to reject real Play initialization; no fake/test
   activity or in-app action is exposed in either distributed application.
3. Existing Test-with-Change, Android registry and full quality certification
   remain mandatory. SDK/emulator absence blocks actual Android instrumentation
   rather than turning a host check into Android PASS.

Official references:
- https://developer.android.com/guide/playcore/in-app-updates/test
- https://developer.android.com/reference/com/google/android/play/core/appupdate/testing/FakeAppUpdateManager
- https://developer.android.com/guide/playcore/in-app-updates/kotlin-java

## Physical Play managed update (separate release acceptance)

- Use only the already retained isolated tablet test account; never the owner's
  working phone, never real customer data. Record installed package, current
  versionCode/versionName, Play installer provenance/eligible tester and
  release identity, and a minimal encrypted backup/baseline of test-account
  accounting/history. Confirm no uninstall, clear data or downgrade.
- Confirm a **lower** installed ordinary Play-signed version with the in-app
  updater and the **higher** same-application-ID and Play-signing-certificate
  candidate available exclusively to authorized Internal/Closed testers in
  Play. No new upload or track mutation without separate permission. If the
  tablet already has the newest version, wait on the next authorized candidate;
  don't uninstall or downgrade to create a test. Google also documents the
  dedicated Internal App Sharing path: it requires a baseline installed through
  that same sharing channel and matching signer; do not replace the retained
  ordinary installed fixture with an IAS differently signed artifact.
- Do not press Update in the Play Store. Start existing app from launcher,
  observe its update prompt and tap Later once; confirm app still usable, data
  unchanged, and no installation initiated. On reopening within the same
  running process before one hour the same-version offer is deferred; document
  process recreation separately because reminders are in-memory only. When the
  existing deferral expires, Update Now should invoke Play confirmation.
- Agree only to the isolated candidate. Observe download and change away/back;
  when ready, the downloaded prompt permits Later, then Install on reopening
  after the in-process defer interval. No forced install. Check Play finishes,
  relaunches without data clearing, and verify installed higher version,
  unchanged test identity, retained records, independent balance difference
  zero, backup access and no canceled/duplicated payment operations.
- Capture status/timestamp (IST), installed source and destination versions,
  signer/provenance evidence, exact sequence/result, and minimal before/after
  test balance; sanitize credentials/identifiers. A real Play provider failure,
  loss of data, missing prompt/incorrect version or duplicate posting stays
  BLOCKED/FAIL. Do not release to Production to make the test work.
- An older V37 → higher V38 update runs the **V37** updater during that journey.
  Verifying changed updater code on a physical Play path requires installing
  the candidate first and a later authorized higher-version target. Both
  receipts must identify which running source controlled the update. The
  host/class instrumentation can test newer code before any Play upload, but
  cannot claim the live Play integration is verified.

Local policy/Android simulation is distinct from signed-package upgrade,
Play provenance, actual provider and populated database retention evidence.
