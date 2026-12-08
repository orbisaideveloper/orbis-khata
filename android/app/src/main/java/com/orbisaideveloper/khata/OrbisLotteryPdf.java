package com.orbisaideveloper.khata;

import android.content.Intent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Opens only the validated, app-private Lottery result activity. */
@CapacitorPlugin(name = "OrbisLotteryPdf")
public final class OrbisLotteryPdf extends Plugin {
    @PluginMethod
    public void open(PluginCall call) {
        LotteryPdfRequest request;
        try {
            request = LotteryPdfRequest.from(call.getString("date"), call.getString("slot"),
                call.getString("source"), call.getString("url"));
        } catch (IllegalArgumentException invalid) {
            call.reject("Lottery PDF source is not valid for this draw", "LOTTERY_PDF_SOURCE_INVALID");
            return;
        }
        String language = call.getString("language");
        var activity = getActivity();
        if (activity == null) {
            rejectUnavailable(call);
            return;
        }
        activity.runOnUiThread(() -> launch(call, request, language));
    }

    private void launch(PluginCall call, LotteryPdfRequest request, String language) {
        var activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) {
            rejectUnavailable(call);
            return;
        }
        Intent intent = new Intent(activity, LotteryPdfActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra("date", request.date);
        intent.putExtra("slot", request.slot);
        intent.putExtra("source", request.source);
        if (request.postBody == null) intent.putExtra("url", request.uri.toASCIIString());
        intent.putExtra("language", "bn".equals(language) || "hi".equals(language) ? language : "en");
        try {
            activity.startActivity(intent);
            call.resolve();
        } catch (RuntimeException unavailable) {
            rejectUnavailable(call);
        }
    }

    private static void rejectUnavailable(PluginCall call) {
        call.reject("Lottery result viewer is unavailable", "LOTTERY_PDF_VIEWER_UNAVAILABLE");
    }
}
