package com.orbisaideveloper.khata;

import android.os.SystemClock;
import android.view.Gravity;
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
    private static final long REMINDER_DELAY_MS = 3_600_000;
    private final Activity activity;
    private final AppUpdateManager manager;
    private final ActivityResultLauncher<IntentSenderRequest> launcher;
    private final InstallStateUpdatedListener listener;
    private AlertDialog prompt;
    private int offeredVersion;
    private boolean foreground;
    private long offerAgainAt;
    private long installAgainAt;
    private boolean installRequested;
    private int resumeGeneration;

    PlayUpdates(Activity activity, ActivityResultLauncher<IntentSenderRequest> launcher) {
        this.activity = activity;
        this.launcher = launcher;
        manager = AppUpdateManagerFactory.create(activity);
        listener = state -> {
            if (state.installStatus() == InstallStatus.DOWNLOADED) showReady();
        };
    }

    void resume() {
        foreground = true;
        int generation = ++resumeGeneration;
        manager.registerListener(listener);
        manager.getAppUpdateInfo().addOnSuccessListener(info -> {
            if (!foreground || generation != resumeGeneration) return;
            if (info.installStatus() == InstallStatus.DOWNLOADED) {
                showReady();
            } else if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
                    && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
                    && (info.availableVersionCode() != offeredVersion || SystemClock.elapsedRealtime() >= offerAgainAt)
                    && info.installStatus() != InstallStatus.DOWNLOADING
                    && info.installStatus() != InstallStatus.PENDING) {
                offer(info);
            }
        });
    }

    void pause() {
        foreground = false;
        manager.unregisterListener(listener);
        dismissPrompt();
    }

    private void offer(AppUpdateInfo info) {
        if (prompt != null) return;
        offeredVersion = info.availableVersionCode();
        offerAgainAt = SystemClock.elapsedRealtime() + REMINDER_DELAY_MS;
        show(R.string.update_available, R.string.update_now, () -> {
            if (!manager.startUpdateFlowForResult(
                    info, launcher, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build())) {
                show(R.string.update_retry, android.R.string.ok, () -> {});
            }
        });
    }

    private void showReady() {
        if (installRequested || !foreground || SystemClock.elapsedRealtime() < installAgainAt) return;
        if (prompt != null) return;
        show(R.string.update_downloaded, R.string.update_install, () -> {
            installRequested = true;
            manager.completeUpdate().addOnFailureListener(error -> {
                installRequested = false;
                show(R.string.update_retry, android.R.string.ok, () -> {});
            });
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
        if (prompt != null || !foreground || activity.isFinishing() || activity.isDestroyed()) return;
        AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle(title)
                .setPositiveButton(actionLabel, (ignored, which) -> {
                    dismissPrompt();
                    action.run();
                })
                .setNegativeButton(R.string.update_later, null)
                .create();
        prompt = dialog;
        dialog.setOnDismissListener(ignored -> {
            if (prompt == dialog) prompt = null;
        });
        dialog.show();
        if (dialog.getWindow() != null) dialog.getWindow().setGravity(Gravity.TOP);
    }

    void reportPlayFailure() {
        show(R.string.update_retry, android.R.string.ok, () -> {});
    }

    private void deferInstall() {
        installAgainAt = SystemClock.elapsedRealtime() + REMINDER_DELAY_MS;
    }

    private void dismissPrompt() {
        if (prompt != null) prompt.dismiss();
        prompt = null;
    }
}
