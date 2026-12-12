package com.orbisaideveloper.khata;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.IOException;

@CapacitorPlugin(name = "OrbisDocumentOpen")
public class OrbisDocumentOpen extends Plugin {
    private static final String PDF = "application/pdf";
    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    static String acceptedMime(String path, String mime) {
        if (path == null || !path.matches("shares/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/[\\p{L}\\p{M}\\p{N}._-]{1,114}"))
            return null;
        if (PDF.equals(mime) && path.endsWith(".pdf")) return PDF;
        if (XLSX.equals(mime) && path.endsWith(".xlsx")) return XLSX;
        return null;
    }

    @PluginMethod
    public void open(PluginCall call) {
        String path = call.getString("path");
        String mime = acceptedMime(path, call.getString("mime"));
        if (mime == null) {
            call.reject("DOCUMENT_TYPE_UNSUPPORTED");
            return;
        }
        try {
            File cache = getContext().getCacheDir().getCanonicalFile();
            File file = new File(cache, path).getCanonicalFile();
            if (!file.equals(new File(cache, path)) || !file.isFile()) {
                call.reject("DOCUMENT_FILE_UNAVAILABLE");
                return;
            }
            var uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, mime)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri("document", uri));
            getActivity().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (ActivityNotFoundException unavailable) {
            call.resolve(new JSObject().put("opened", false));
        } catch (IllegalArgumentException | IOException | SecurityException failure) {
            call.reject("DOCUMENT_OPEN_FAILED");
        }
    }
}
