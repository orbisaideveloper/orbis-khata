package com.orbisaideveloper.khata;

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
import static androidx.test.espresso.assertion.ViewAssertions.doesNotExist;
import static androidx.test.espresso.assertion.ViewAssertions.matches;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static androidx.test.espresso.matcher.ViewMatchers.withText;
import static org.junit.Assert.*;

/** Executes the actual PlayUpdates dialogs against Google's test-only fake, not Play Store. */
@RunWith(AndroidJUnit4.class)
public class PlayUpdatesInstrumentedTest {
    private static final int TEST_VERSION = 1000;
    private long now = 20_000;
    private ActivityScenario<MainActivity> scenario;
    private FakeAppUpdateManager fake;
    private PlayUpdates updates;

    @Before public void open() {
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
        if (scenario != null) {
            scenario.onActivity(activity -> { if (updates != null) updates.pause(); });
            scenario.close();
        }
    }

    private void main(Runnable action) {
        scenario.onActivity(activity -> action.run());
        InstrumentationRegistry.getInstrumentation().waitForIdleSync();
    }

    private void shown(int text) {
        onView(withText(text)).check(matches(isDisplayed()));
    }

    private void absent(int text) {
        onView(withText(text)).check(doesNotExist());
    }

    private void press(int text) {
        onView(withText(text)).perform(click());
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
