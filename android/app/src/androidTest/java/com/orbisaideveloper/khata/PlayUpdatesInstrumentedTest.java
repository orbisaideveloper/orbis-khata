package com.orbisaideveloper.khata;

import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.UiAutomation;
import android.os.SystemClock;
import android.widget.Button;
import java.util.concurrent.atomic.AtomicReference;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContract;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityOptionsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.android.play.core.appupdate.testing.FakeAppUpdateManager;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallErrorCode;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.click;
import static androidx.test.espresso.matcher.RootMatchers.isDialog;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.*;

/** Executes the actual PlayUpdates dialogs against Google's test-only fake, not Play Store. */
@RunWith(AndroidJUnit4.class)
public class PlayUpdatesInstrumentedTest {
    private static final int TEST_VERSION = 1000;
    private static final long WINDOW_TIMEOUT_MS = 5_000;
    private static final long ABSENCE_STABLE_MS = 300;
    private static final long WINDOW_POLL_MS = 50;
    private UiAutomation automation;
    private int originalAccessibilityFlags;
    private long now = 20_000;
    private ActivityScenario<MainActivity> scenario;
    private FakeAppUpdateManager fake;
    private PlayUpdates updates;

    @Before public void open() {
        automation = InstrumentationRegistry.getInstrumentation().getUiAutomation();
        AccessibilityServiceInfo info = automation.getServiceInfo();
        originalAccessibilityFlags = info.flags;
        info.flags |= AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
        automation.setServiceInfo(info);
        scenario = ActivityScenario.launch(MainActivity.class);
        scenario.onActivity(activity -> {
            fake = new FakeAppUpdateManager(activity);
            updates = new PlayUpdates(activity, new ActivityResultLauncher<IntentSenderRequest>() {
                @Override public void launch(IntentSenderRequest input, ActivityOptionsCompat options) {
                    throw new AssertionError("Fake Play test must not launch an actual Play intent");
                }
                @Override public void unregister() {}
                @Override public ActivityResultContract<IntentSenderRequest, ?> getContract() {
                    return new ActivityResultContracts.StartIntentSenderForResult();
                }
            }, fake, () -> now);
        });
    }

    @After public void close() {
        try {
            if (scenario != null) {
                scenario.onActivity(activity -> { if (updates != null) updates.pause(); });
                scenario.close();
            }
        } finally {
            if (automation != null) {
                AccessibilityServiceInfo info = automation.getServiceInfo();
                info.flags = originalAccessibilityFlags;
                automation.setServiceInfo(info);
            }
        }
    }

    private void main(Runnable action) {
        scenario.onActivity(activity -> action.run());
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
    }

    // API 35 TextView exports mTransformed to accessibility. A Material
    // button can expose UPDATE NOW while getText() still holds Update now.
    // Bind the exact resource to the visible dialog first, then read its
    // actual layout on the UI thread. Never guess casing or fold matches.
    private String renderedButtonText(int text) {
        AtomicReference<String> label = new AtomicReference<>();
        onView(withText(text)).inRoot(isDialog()).check((view, missing) -> {
            if (missing != null) throw missing;
            assertTrue("Expected a dialog button", view instanceof Button);
            Button button = (Button) view;
            assertTrue("Expected enabled button", button.isEnabled());
            assertNotNull("Expected laid out button", button.getLayout());
            String rendered = button.getLayout().getText().toString();
            assertFalse("Empty dialog button", rendered.isEmpty());
            label.set(rendered);
        });
        return label.get();
    }

    // Idle on the main looper does not mean an AlertDialog window is attached
    // and accessibility-visible. In run #324 Espresso chose BASE_APPLICATION
    // (the WebView), with no window focus, while checking dialog-only text.
    // Observe actual application windows before using Espresso's dialog root.
    private void awaitWindowText(int text, boolean present) {
        boolean button = text == R.string.update_now || text == R.string.update_later
                || text == R.string.update_install || text == android.R.string.ok;
        String expected = present && button ? renderedButtonText(text)
                : InstrumentationRegistry.getInstrumentation()
                .getTargetContext().getString(text);
        String appPackage = InstrumentationRegistry.getInstrumentation()
                .getTargetContext().getPackageName();
        long deadline = SystemClock.elapsedRealtime() + WINDOW_TIMEOUT_MS;
        long absentSince = -1;
        do {
            boolean appWindowSeen = false;
            boolean found = false;
            for (AccessibilityWindowInfo window : automation.getWindows()) {
                if (window.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                AccessibilityNodeInfo root = window.getRoot();
                if (root == null || !appPackage.contentEquals(
                        root.getPackageName() == null ? "" : root.getPackageName())) continue;
                appWindowSeen = true;
                for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByText(expected)) {
                    if (node.isVisibleToUser() && expected.contentEquals(
                            node.getText() == null ? "" : node.getText())) {
                        found = true;
                    }
                }
            }
            long observedAt = SystemClock.elapsedRealtime();
            if (present && found) return;
            if (!present && appWindowSeen && !found) {
                if (absentSince < 0) absentSince = observedAt;
                if (observedAt - absentSince >= ABSENCE_STABLE_MS) return;
            } else {
                absentSince = -1;
            }
            SystemClock.sleep(WINDOW_POLL_MS);
        } while (SystemClock.elapsedRealtime() < deadline);
        fail("Expected " + (present ? "visible" : "absent")
                + " dialog text across application windows: " + expected);
    }

    private void shown(int text) {
        awaitWindowText(text, true);
        onView(withText(text)).inRoot(isDialog()).check(matches(isDisplayed()));
    }

    private void absent(int text) {
        // Never assert absence against the underlying Activity alone.
        awaitWindowText(text, false);
    }

    private void press(int text) {
        onView(withText(text)).inRoot(isDialog()).check(matches(isDisplayed()));
        awaitWindowText(text, true);
        onView(withText(text)).inRoot(isDialog()).perform(click());
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
    }

    private void reopen() {
        main(() -> { updates.pause(); updates.resume(); });
    }

    private void offerFlexible() {
        main(() -> { fake.setUpdateAvailable(TEST_VERSION, AppUpdateType.FLEXIBLE); updates.resume(); });
        shown(R.string.update_available);
    }

    private void acceptAndDownload() {
        press(R.string.update_now);
        main(() -> {
            assertTrue("Flexible Play confirmation should be invoked", fake.isConfirmationDialogVisible());
            fake.userAcceptsUpdate();
            fake.downloadStarts();
        });
        absent(R.string.update_downloaded);
    }

    @Test public void noUpdateOrImmediateOnlyNeverShowsFlexiblePrompt() {
        main(() -> { fake.setUpdateNotAvailable(); updates.resume(); });
        absent(R.string.update_available);
        main(() -> {
            updates.pause();
            fake.setUpdateAvailable(TEST_VERSION, AppUpdateType.IMMEDIATE);
            updates.resume();
        });
        absent(R.string.update_available);
    }

    @Test public void offerLaterThenDownloadWhilePausedThenInstallLaterAndComplete() {
        offerFlexible();
        press(R.string.update_later);
        main(() -> assertFalse(fake.isConfirmationDialogVisible()));
        reopen();
        absent(R.string.update_available);
        main(() -> now += PlayUpdatePolicy.REMINDER_DELAY_MS);
        reopen();
        shown(R.string.update_available);
        acceptAndDownload();

        main(() -> { updates.pause(); fake.downloadCompletes(); });
        absent(R.string.update_downloaded);
        main(updates::resume);
        shown(R.string.update_downloaded);
        press(R.string.update_later);
        main(() -> assertFalse(fake.isInstallSplashScreenVisible()));
        reopen();
        absent(R.string.update_downloaded);
        main(() -> now += PlayUpdatePolicy.REMINDER_DELAY_MS);
        reopen();
        shown(R.string.update_downloaded);
        press(R.string.update_install);
        main(() -> {
            assertTrue("completeUpdate must be invoked", fake.isInstallSplashScreenVisible());
            fake.installCompletes();
        });
        absent(R.string.update_downloaded);
    }

    @Test public void downloadFailureShowsRetryNotInstallAndClearsPromptOnPause() {
        offerFlexible();
        acceptAndDownload();
        main(fake::downloadFails);
        shown(R.string.update_retry);
        absent(R.string.update_downloaded);
        main(updates::pause);
        absent(R.string.update_retry);
    }

    @Test public void completeUpdateTaskFailureShowsRetryAndAllowsNextForegroundInstall() {
        offerFlexible();
        acceptAndDownload();
        main(fake::downloadCompletes);
        shown(R.string.update_downloaded);
        main(() -> fake.setInstallErrorCode(InstallErrorCode.ERROR_INTERNAL_ERROR));
        press(R.string.update_install);
        shown(R.string.update_retry);
        main(() -> assertFalse(fake.isInstallSplashScreenVisible()));
        press(android.R.string.ok);
        main(() -> fake.setInstallErrorCode(InstallErrorCode.NO_ERROR));
        reopen();
        shown(R.string.update_downloaded);
        press(R.string.update_install);
        main(() -> assertTrue(fake.isInstallSplashScreenVisible()));
    }

    @Test public void delayedInstallFailureShowsRetryAndLeavesNoInstallDialog() {
        offerFlexible();
        acceptAndDownload();
        main(fake::downloadCompletes);
        shown(R.string.update_downloaded);
        press(R.string.update_install);
        main(() -> {
            assertTrue(fake.isInstallSplashScreenVisible());
            fake.installFails();
        });
        shown(R.string.update_retry);
        absent(R.string.update_downloaded);
        press(android.R.string.ok);
        reopen();
        shown(R.string.update_available);
        press(R.string.update_now);
        main(() -> assertTrue(fake.isConfirmationDialogVisible()));
    }

    @Test public void lateProviderFailureReplacesStaleOfferButNotAlreadyVisibleRetry() {
        offerFlexible();
        main(updates::reportPlayFailure);
        absent(R.string.update_available);
        shown(R.string.update_retry);
        main(updates::reportPlayFailure);
        shown(R.string.update_retry);
        press(android.R.string.ok);
        reopen();
        shown(R.string.update_available);
    }
}
