package com.orbisaideveloper.khata;

import android.content.Context;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "OrbisLedgerPrint")
public final class OrbisLedgerPrint extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        String title = call.getString("title");
        String html = call.getString("html");
        if (title == null || title.isEmpty() || title.length() > 240 || html == null || html.length() > 4_000_000) {
            call.reject("Invalid print document");
            return;
        }
        getActivity().runOnUiThread(() -> printDocument(call, title, html));
    }

    private void printDocument(PluginCall call, String title, String html) {
        PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
        if (printer == null) {
            call.reject("Android printing is unavailable");
            return;
        }
        WebView document = new WebView(getActivity());
        document.getSettings().setBlockNetworkLoads(true);
        document.getSettings().setAllowFileAccess(false);
        document.getSettings().setAllowContentAccess(false);
        document.setWebViewClient(new WebViewClient() {
            private boolean submitted;
            @Override
            public void onPageFinished(WebView view, String url) {
                if (submitted) return;
                submitted = true;
                try {
                    PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(title);
                    printer.print(title, new PrintDocumentAdapter() {
                        @Override
                        public void onStart() { adapter.onStart(); }
                        @Override
                        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                CancellationSignal signal, LayoutResultCallback result, Bundle extras) {
                            adapter.onLayout(oldAttributes, newAttributes, signal, result, extras);
                        }
                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                                CancellationSignal signal, WriteResultCallback result) {
                            adapter.onWrite(pages, destination, signal, result);
                        }
                        @Override
                        public void onFinish() {
                            adapter.onFinish();
                            view.destroy();
                        }
                    }, null);
                    call.resolve();
                } catch (RuntimeException ignored) {
                    view.destroy();
                    call.reject("Could not start Android printing");
                }
            }
        });
        document.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }
}
