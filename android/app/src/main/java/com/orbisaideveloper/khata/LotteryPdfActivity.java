package com.orbisaideveloper.khata;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class LotteryPdfActivity extends AppCompatActivity implements LotteryPdfRenderer.Listener {
    private static final String STATE_PAGE = "page";
    private static final int INK = 0xff152342;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ActivityResultLauncher<String> createDocument = registerForActivityResult(
            new ActivityResultContracts.CreateDocument("application/pdf"), this::saveTo);
    private Context copy;
    private LotteryPdfRequest request;
    private LotteryPdfRenderer renderer;
    private AtomicBoolean session = new AtomicBoolean();
    private LotteryPdfPageView canvas;
    private TextView status;
    private TextView title;
    private TextView indicator;
    private Button retry;
    private Button previous;
    private Button next;
    private Button zoomIn;
    private Button zoomOut;
    private Button share;
    private Button download;
    private File pinned;
    private boolean cached;
    private boolean pageReady;
    private boolean rendering;
    private boolean exporting;
    private int page;
    private int total;
    private int requestedWidth;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent intent = getIntent();
        copy = languageContext(intent.getStringExtra("language"));
        page = state == null ? 0 : Math.max(0, state.getInt(STATE_PAGE));
        makeLayout();
        try {
            request = LotteryPdfRequest.from(intent.getStringExtra("date"), intent.getStringExtra("slot"),
                    intent.getStringExtra("source"), intent.getStringExtra("url"));
            setTitle(request.filename);
            int sourceLabel = "sambad".equals(intent.getStringExtra("source")) ? R.string.lottery_pdf_sambad : R.string.lottery_pdf_gazette;
            title.setText(copy.getText(sourceLabel) + "\n" + copy.getString(R.string.lottery_pdf_draw,
                    request.date, copy.getText(slotLabel(request.slot))));
            load();
        } catch (IllegalArgumentException ex) {
            setStatus(R.string.lottery_pdf_invalid);
        }
    }

    private static int slotLabel(String slot) {
        if ("1pm".equals(slot)) return R.string.lottery_pdf_slot1;
        if ("6pm".equals(slot)) return R.string.lottery_pdf_slot6;
        return R.string.lottery_pdf_slot8;
    }

    private Context languageContext(String language) {
        Locale locale;
        if ("bn".equals(language)) locale = Locale.forLanguageTag("bn");
        else if ("hi".equals(language)) locale = Locale.forLanguageTag("hi");
        else locale = Locale.ENGLISH;
        Configuration cfg = new Configuration(getResources().getConfiguration());
        cfg.setLocale(locale);
        return createConfigurationContext(cfg);
    }

    @SuppressWarnings("deprecation") // Explicit system bar colors are for API 24–34 only.
    private void makeLayout() {
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Build.VERSION.SDK_INT < 26 ? INK : Color.TRANSPARENT);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(true);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets safe = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return windowInsets;
        });
        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        Button back = makeButton(R.string.lottery_pdf_back, this::finish);
        top.addView(back);
        title = makeText(16);
        title.setText(copy.getText(R.string.lottery_pdf_title));
        ViewCompat.setAccessibilityHeading(title, true);
        top.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        root.addView(top);
        status = makeText(14);
        status.setGravity(Gravity.CENTER);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(status);
        retry = makeButton(R.string.lottery_pdf_retry, this::load);
        retry.setVisibility(View.GONE);
        root.addView(retry);
        canvas = new LotteryPdfPageView(this, this::zoomChanged);
        canvas.setBackgroundColor(0xffeef0f4);
        root.addView(canvas, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(pageActions());
        root.addView(exportActions());
        setContentView(root);
        updateControls();
    }

    private LinearLayout pageActions() {
        LinearLayout controls = new LinearLayout(this);
        controls.setGravity(Gravity.CENTER);
        previous = makeButton(R.string.lottery_pdf_previous, () -> changePage(-1));
        next = makeButton(R.string.lottery_pdf_next, () -> changePage(1));
        indicator = makeText(14);
        indicator.setGravity(Gravity.CENTER);
        indicator.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        controls.addView(previous, weighted());
        controls.addView(indicator, weighted());
        controls.addView(next, weighted());
        return controls;
    }

    private LinearLayout exportActions() {
        LinearLayout controls = new LinearLayout(this);
        zoomOut = makeButton(R.string.lottery_pdf_zoom_out, () -> canvas.changeZoom(0.75f));
        zoomIn = makeButton(R.string.lottery_pdf_zoom_in, () -> canvas.changeZoom(1.35f));
        // Symbols keep buttons readable on narrow Android screens; translated accessibility descriptions stay intact.
        zoomOut.setContentDescription(copy.getText(R.string.lottery_pdf_zoom_out));
        zoomIn.setContentDescription(copy.getText(R.string.lottery_pdf_zoom_in));
        zoomOut.setText("−");
        zoomIn.setText("+");
        download = makeButton(R.string.lottery_pdf_save, this::chooseDownload);
        share = makeButton(R.string.lottery_pdf_share, this::shareOriginal);
        controls.addView(zoomOut, weighted());
        controls.addView(zoomIn, weighted());
        controls.addView(download, new LinearLayout.LayoutParams(0, -2, 1.65f));
        controls.addView(share, new LinearLayout.LayoutParams(0, -2, 1.65f));
        return controls;
    }

    private static LinearLayout.LayoutParams weighted() { return new LinearLayout.LayoutParams(0, -2, 1); }

    private TextView makeText(int size) {
        TextView text = new TextView(this);
        text.setTextColor(INK);
        text.setTextSize(size);
        int padding = (int) (8 * getResources().getDisplayMetrics().density);
        text.setPadding(padding, padding, padding, padding);
        return text;
    }

    private Button makeButton(int label, Runnable click) {
        Button button = new Button(this);
        button.setText(copy.getText(label));
        button.setAllCaps(false);
        button.setOnClickListener(view -> click.run());
        return button;
    }

    private void load() {
        if (request == null) return;
        clearSession();
        total = 0;
        requestedWidth = 0;
        pageReady = false;
        rendering = false;
        exporting = false;
        cached = false;
        retry.setVisibility(View.GONE);
        canvas.display(null, true);
        setStatus(R.string.lottery_pdf_loading);
        updateControls();
        AtomicBoolean cancel = new AtomicBoolean();
        session = cancel;
        LotteryPdfRequest target = request;
        File root = getCacheDir();
        io.execute(() -> fetchAndPin(target, root, cancel));
    }

    private void fetchAndPin(LotteryPdfRequest target, File destination, AtomicBoolean cancel) {
        File original = null;
        int error = 0;
        boolean isCached = false;
        try {
            LotteryPdfCache.Result result = new LotteryPdfCache(new File(destination, LotteryPdfFiles.CACHE_DIR)).load(target, cancel);
            original = LotteryPdfFiles.pin(destination, result.file, cancel);
            isCached = result.stale;
        } catch (LotteryPdfCache.Failure e) {
            error = sourceError(e.code);
        } catch (IOException | RuntimeException e) {
            error = R.string.lottery_pdf_failed;
        }
        File received = original;
        int resource = error;
        boolean stale = isCached;
        runOnUiThread(() -> useOriginal(cancel, received, stale, resource));
    }

    private static int sourceError(String code) {
        if ("offline".equals(code)) return R.string.lottery_pdf_offline;
        if ("pending".equals(code)) return R.string.lottery_pdf_pending;
        if ("invalid".equals(code)) return R.string.lottery_pdf_invalid;
        return R.string.lottery_pdf_failed;
    }

    private void useOriginal(AtomicBoolean cancel, File file, boolean stale, int error) {
        if (!current(cancel)) {
            LotteryPdfFiles.discard(file);
            return;
        }
        if (file == null) {
            sourceFailed(error);
            return;
        }
        pinned = file;
        cached = stale;
        renderer = new LotteryPdfRenderer(this, io, this);
        renderer.open(file);
    }

    private void sourceFailed(int message) {
        setStatus(message == 0 ? R.string.lottery_pdf_failed : message);
        retry.setVisibility(View.VISIBLE);
        updateControls();
    }

    @Override public void opened(int count) {
        total = count;
        page = Math.min(page, count - 1);
        canvas.post(() -> {
            if (!isFinishing() && total > 0) renderPage();
        });
    }

    private void changePage(int offset) {
        int newPage = page + offset;
        if (rendering || newPage < 0 || newPage >= total) return;
        page = newPage;
        pageReady = false;
        canvas.display(null, true);
        renderPage();
    }

    private void zoomChanged() {
        if (rendering || !pageReady || canvas.requestedWidth() <= requestedWidth) return;
        renderPage();
    }

    private void renderPage() {
        if (renderer == null || rendering) return;
        rendering = true;
        requestedWidth = canvas.requestedWidth();
        if (!pageReady && !cached) setStatus(R.string.lottery_pdf_loading);
        updateControls();
        renderer.render(page, requestedWidth);
    }

    @Override public void frame(Bitmap bitmap) {
        canvas.display(bitmap, !pageReady);
        pageReady = true;
        rendering = false;
        restingStatus();
        updateControls();
        zoomChanged();
    }

    @Override public void failed() {
        rendering = false;
        pageReady = false;
        total = 0;
        canvas.display(null, true);
        sourceFailed(R.string.lottery_pdf_render_failed);
    }

    private void updateControls() {
        boolean usable = pageReady && !rendering;
        previous.setEnabled(usable && page > 0);
        next.setEnabled(usable && page + 1 < total);
        zoomIn.setEnabled(usable);
        zoomOut.setEnabled(usable);
        share.setEnabled(usable && !exporting);
        download.setEnabled(usable && !exporting);
        if (total > 0) {
            String label = copy.getString(R.string.lottery_pdf_page, page + 1, total);
            indicator.setText(label);
            canvas.setContentDescription(label);
        } else {
            indicator.setText("");
            canvas.setContentDescription(null);
        }
    }

    private void chooseDownload() {
        if (!pageReady || pinned == null || exporting) return;
        try {
            createDocument.launch(request.filename);
        } catch (RuntimeException unavailable) {
            exportComplete(session, R.string.lottery_pdf_save_failed);
        }
    }

    private void saveTo(Uri uri) {
        if (uri == null) return;
        if (pinned == null || !"content".equals(uri.getScheme())) {
            exportComplete(session, R.string.lottery_pdf_save_failed);
            return;
        }
        final File file = pinned;
        final AtomicBoolean token = session;
        exporting = true;
        setStatus(R.string.lottery_pdf_saving);
        updateControls();
        io.execute(() -> {
            boolean success;
            try (OutputStream output = getContentResolver().openOutputStream(uri, "w")) {
                if (output == null) throw new IOException("Save location unavailable");
                LotteryPdfFiles.copy(file, output, token);
                success = true;
            } catch (IOException | RuntimeException error) {
                success = false;
            }
            final boolean saved = success;
            runOnUiThread(() -> exportComplete(token, saved ? R.string.lottery_pdf_saved : R.string.lottery_pdf_save_failed));
        });
    }

    private void shareOriginal() {
        if (pinned == null || exporting) return;
        final File file = pinned;
        final AtomicBoolean token = session;
        exporting = true;
        updateControls();
        io.execute(() -> {
            File shared = null;
            try {
                shared = LotteryPdfFiles.share(getCacheDir(), file, token);
            } catch (IOException | RuntimeException ignored) { /* alternate action: save */ }
            final File ready = shared;
            runOnUiThread(() -> offerShare(token, ready));
        });
    }

    private void offerShare(AtomicBoolean token, File entry) {
        if (!current(token)) {
            LotteryPdfFiles.discard(entry);
            return;
        }
        if (entry == null) {
            exportComplete(token, R.string.lottery_pdf_share_failed);
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".lotterypdf", entry, request.filename);
            Intent intent = new Intent(Intent.ACTION_SEND)
                    .setType("application/pdf")
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri(request.filename, uri));
            startActivity(Intent.createChooser(intent, copy.getText(R.string.lottery_pdf_share)));
            exportComplete(token, 0);
        } catch (RuntimeException error) {
            LotteryPdfFiles.discard(entry);
            exportComplete(token, R.string.lottery_pdf_share_failed);
        }
    }

    private void exportComplete(AtomicBoolean token, int label) {
        if (!current(token)) return;
        exporting = false;
        if (label == 0 || cached) {
            restingStatus();
            if (label != 0) status.announceForAccessibility(copy.getText(label));
        } else setStatus(label);
        updateControls();
    }

    private void restingStatus() { setStatus(cached ? R.string.lottery_pdf_cached : 0); }

    private void setStatus(int label) {
        status.setText(label == 0 ? "" : copy.getText(label));
        status.setVisibility(label == 0 ? View.GONE : View.VISIBLE);
    }

    private boolean current(AtomicBoolean token) { return session == token && !token.get() && !isFinishing() && !isDestroyed(); }

    private void clearSession() {
        session.set(true);
        if (renderer != null) {
            renderer.close();
            renderer = null;
        }
        LotteryPdfFiles.discard(pinned);
        pinned = null;
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putInt(STATE_PAGE, page);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        clearSession();
        io.shutdownNow();
        super.onDestroy();
    }
}
