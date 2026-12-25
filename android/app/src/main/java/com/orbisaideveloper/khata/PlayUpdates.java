package com.orbisaideveloper.khata;

import android.os.SystemClock;
import android.view.Gravity;
import java.util.function.LongSupplier;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import android.app.Activity;
import android.app.AlertDialog;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

final class PlayUpdates {
    private final Activity activity;
    private final AppUpdateManager manager;
    private final ActivityResultLauncher<IntentSenderRequest> launcher;
    private final InstallStateUpdatedListener listener;
    private final LongSupplier clock;
    private final PlayUpdatePolicy policy = new PlayUpdatePolicy();
    private AlertDialog prompt;
    private int promptTitle;

    PlayUpdates(Activity activity, ActivityResultLauncher<IntentSenderRequest> launcher) {
        this(activity, launcher, AppUpdateManagerFactory.create(activity), SystemClock::elapsedRealtime);
    }

    // Package-private injection supports the Android test-only Play Core fake.
    PlayUpdates(Activity activity, ActivityResultLauncher<IntentSenderRequest> launcher,
            AppUpdateManager manager, LongSupplier clock) {
        this.activity = activity;
        this.launcher = launcher;
        this.manager = manager;
        this.clock = clock;
        listener = state -> {
            if (state.installStatus() == InstallStatus.DOWNLOADED) {
                showReady();
            } else if (state.installStatus() == InstallStatus.FAILED) {
                reportPlayFailure();
            }
        };
    }

    void resume() {
        int generation = policy.resume();
        manager.registerListener(listener);
        manager.getAppUpdateInfo().addOnSuccessListener(info -> {
            if (!policy.current(generation)) return;
            if (info.installStatus() == InstallStatus.FAILED) {
                // Failure may have occurred while this activity was paused. Do not
                // retain the install lock or show a permanent error on every resume.
                policy.installFailed();
            }
            if (info.installStatus() == InstallStatus.DOWNLOADED) {
                showReady();
            } else if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
                    && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
                    && policy.canOffer(info.availableVersionCode(), clock.getAsLong())
                    && info.installStatus() != InstallStatus.DOWNLOADING
                    && info.installStatus() != InstallStatus.PENDING) {
                offer(info);
            }
        });
    }

    void pause() {
        policy.pause();
        manager.unregisterListener(listener);
        dismissPrompt();
    }

    private void offer(AppUpdateInfo info) {
        if (prompt != null) return;
        policy.offered(info.availableVersionCode(), clock.getAsLong());
        show(R.string.update_available, R.string.update_now, () -> {
            if (!manager.startUpdateFlowForResult(
                    info, launcher, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build())) {
                reportPlayFailure();
            }
        });
    }

    private void showReady() {
        if (!policy.canInstall(clock.getAsLong())) return;
        if (prompt != null) return;
        show(R.string.update_downloaded, R.string.update_install, () -> {
            policy.requestInstall();
            manager.completeUpdate().addOnFailureListener(error -> reportPlayFailure());
        });
        if (prompt != null) {
            prompt.setOnCancelListener(dialog -> deferInstall());
            prompt.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(view -> {
                deferInstall();
                dismissPrompt();
            });
        }
    }

    private void show(int title, int actionLabel, Runnable action) {
        if (prompt != null || !policy.foreground() || activity.isFinishing() || activity.isDestroyed()) return;
        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(title)
                .setPositiveButton(actionLabel, (ignored, which) -> {
                    dismissPrompt();
                    action.run();
                })
                .setNegativeButton(R.string.update_later, null)
                .create();
        prompt = dialog;
        promptTitle = title;
        dialog.setOnDismissListener(ignored -> {
            if (prompt == dialog) prompt = null;
        });
        dialog.show();
        if (dialog.getWindow() != null) dialog.getWindow().setGravity(Gravity.TOP);
    }

    void reportPlayFailure() {
        policy.installFailed();
        if (prompt != null && promptTitle == R.string.update_retry) return;
        // A late provider failure invalidates an offer/ready prompt already on screen.
        dismissPrompt();
        show(R.string.update_retry, android.R.string.ok, () -> {});
    }

    private void deferInstall() {
        policy.deferInstall(clock.getAsLong());
    }

    private void dismissPrompt() {
        if (prompt != null) prompt.dismiss();
        prompt = null;
    }
}
