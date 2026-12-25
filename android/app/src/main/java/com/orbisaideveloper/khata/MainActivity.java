package com.orbisaideveloper.khata;

import com.getcapacitor.BridgeActivity;
import com.google.android.play.core.install.model.ActivityResult;
import android.os.Bundle;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.contract.ActivityResultContracts;

public class MainActivity extends BridgeActivity {
    private PlayUpdates playUpdates;
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OrbisKhataKeyBridge.class);
        registerPlugin(OrbisKhataOfflineBridge.class);
        registerPlugin(OrbisDriveBridge.class);
        registerPlugin(OrbisGoogleIdentity.class);
        registerPlugin(OrbisLedgerPrint.class);
        registerPlugin(OrbisDocumentOpen.class);
        registerPlugin(OrbisLotteryPdf.class);
        super.onCreate(savedInstanceState);
        if (PlayUpdatePolicy.eligible(getPackageName(),
                (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0)) {
            playUpdates = new PlayUpdates(this, registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(), result -> {
                    if (result.getResultCode() == ActivityResult.RESULT_IN_APP_UPDATE_FAILED) {
                        playUpdates.reportPlayFailure();
                    }
                }));
        }
        // This listener owns system-bar and IME insets. Capacitor SystemBars inset handling is disabled.
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(Color.rgb(248, 250, 252));
        WindowCompat.getInsetsController(getWindow(), content).setAppearanceLightStatusBars(true);
        WindowCompat.getInsetsController(getWindow(), content).setAppearanceLightNavigationBars(true);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets safe = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets keyboard = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, keyboard.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(content);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null) {
                    moveTaskToBack(true);
                    return;
                }
                var webView = getBridge().getWebView();
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('orbis-native-back', {cancelable: true}))",
                    result -> {
                        if ("false".equals(result)) return;
                        if (webView.canGoBack()) webView.goBack();
                        else moveTaskToBack(true);
                    }
                );
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        if (playUpdates != null) playUpdates.resume();
    }

    @Override
    public void onPause() {
        if (playUpdates != null) playUpdates.pause();
        super.onPause();
    }
}
