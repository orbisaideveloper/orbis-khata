package com.orbisaideveloper.khata;

import android.app.UiAutomation;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import android.view.accessibility.AccessibilityNodeInfo;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.InputStream;
import java.io.IOException;

/** Failure-time evidence on a disposable CI emulator, never on an owner's device. */
final class ForegroundFailureDiagnostics {
    private static final String TAG = "OrbisForeground";
    private ForegroundFailureDiagnostics() {}
    static void capture(String label) {
        if (!"true".equals(InstrumentationRegistry.getArguments().getString("orbisCaptureForegroundDiagnostics"))) return;
        if (!"back".equals(label) && !"pdf".equals(label)) return;
        try {
            UiAutomation ui = InstrumentationRegistry.getInstrumentation().getUiAutomation();
            AccessibilityNodeInfo root = ui.getRootInActiveWindow();
            if (root != null) Log.i(TAG, label + " package=" + root.getPackageName()
                    + " class=" + root.getClassName() + " window=" + root.getWindowId());
            String prefix = "/data/local/tmp/orbis-foreground-" + label;
            // Shell-owned outputs persist even if the Gradle test runner uninstalls its APK.
            command(ui, "screencap -p " + prefix + ".png");
            command(ui, "sh -c 'dumpsys -t 5 window windows > " + prefix + "-window.txt'");
            command(ui, "sh -c 'dumpsys -t 5 activity activities > " + prefix + "-activity.txt'");
            command(ui, "sh -c 'logcat -d -b crash -t 200 > " + prefix + "-crash.txt'");
        } catch (RuntimeException | IOException failure) {
            Log.w(TAG, label + " diagnostic capture unavailable", failure);
        }
    }
    private static void command(UiAutomation ui, String command) throws IOException {
        try (InputStream stream = new ParcelFileDescriptor.AutoCloseInputStream(ui.executeShellCommand(command))) {
            // Wait for the shell command to finish before the activity is closed.
            byte[] buffer = new byte[4096];
            while (stream.read(buffer) != -1) { /* no shell content in ordinary test logs */ }
        }
    }
}
