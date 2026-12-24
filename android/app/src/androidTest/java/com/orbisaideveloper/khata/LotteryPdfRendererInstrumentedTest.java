package com.orbisaideveloper.khata;

import android.app.Instrumentation;
import android.app.UiAutomation;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.pdf.PdfDocument;
import android.os.SystemClock;
import android.util.Log;
import android.view.accessibility.AccessibilityNodeInfo;

import androidx.core.content.FileProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public final class LotteryPdfRendererInstrumentedTest {
    @Test public void rendersTwoOriginalPagesThroughPrivateIsolatedService() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        ServiceInfo info = context.getPackageManager().getServiceInfo(new ComponentName(context, LotteryPdfRenderService.class), 0);
        assertFalse(info.exported);
        assertTrue((info.flags & ServiceInfo.FLAG_ISOLATED_PROCESS) != 0);
        ActivityInfo viewer = context.getPackageManager().getActivityInfo(
                new ComponentName(context, LotteryPdfActivity.class), 0);
        assertFalse(viewer.exported);
        assertTrue(viewer.processName.endsWith(":lotteryPdfViewer"));
        assertTrue(info.processName.endsWith(":lotteryPdfRender"));
        File file = File.createTempFile("pdf-render-fixture-", ".pdf", context.getCacheDir());
        try {
            writeFixture(file);
            byte[] original = readBytes(file);
            int[] colors = new int[2];
            assertEquals(2, exercise(context, file, colors));
            assertEquals(Color.RED, colors[0]);
            assertEquals(Color.BLUE, colors[1]);
            assertArrayEquals(original, readBytes(file));
        } finally {
            file.delete();
        }
    }

    @Test public void pinnedSourceAndSharedResultAreExactOriginalBytes() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File cache = new File(context.getCacheDir(), LotteryPdfFiles.CACHE_DIR);
        assertTrue(cache.isDirectory() || cache.mkdir());
        File source = File.createTempFile("pdf-export-fixture-", ".pdf", cache);
        File pin = null;
        File shared = null;
        AtomicBoolean active = new AtomicBoolean();
        try {
            writeFixture(source);
            byte[] original = readBytes(source);
            pin = LotteryPdfFiles.pin(context.getCacheDir(), source, active);
            assertTrue(source.delete());
            try (ByteArrayOutputStream save = new ByteArrayOutputStream()) {
                LotteryPdfFiles.copy(pin, save, active);
                assertArrayEquals(original, save.toByteArray());
            }
            shared = LotteryPdfFiles.share(context.getCacheDir(), pin, active);
            assertArrayEquals(original, readBytes(shared));
            assertEquals("content", FileProvider.getUriForFile(context, context.getPackageName() + ".lotterypdf",
                    shared, "orbis-result-fixture.pdf").getScheme());
            try {
                FileProvider.getUriForFile(context, context.getPackageName() + ".lotterypdf", pin);
                throw new AssertionError("Private viewer snapshot escaped the share root");
            } catch (IllegalArgumentException expected) { /* provider stays confined to explicit share files */ }
        } finally {
            LotteryPdfFiles.discard(source);
            LotteryPdfFiles.discard(pin);
            LotteryPdfFiles.discard(shared);
        }
    }

    @Test public void viewerOffersShareButNoDownloadOrExternalFallback() throws Exception {
        Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
        Context context = instrumentation.getTargetContext();
        UiAutomation ui = instrumentation.getUiAutomation();
        // No source supplied: exercise the real cross-process toolbar without publisher network access.
        Intent viewer = new Intent(context, LotteryPdfActivity.class).putExtra("language", "en")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(viewer);
        // A window-state event (or idle event stream) doesn't mean that window
        // has become active. Require the actual in-app toolbar in the active window.
        AccessibilityNodeInfo screen = awaitForegroundViewer(ui, context.getPackageName());
        try {
            assertFalse(screen.findAccessibilityNodeInfosByText("Share").isEmpty());
            assertTrue(screen.findAccessibilityNodeInfosByText("Download").isEmpty());
        } finally {
            // Close this viewer, not whichever other app/system window may have focus.
            for (AccessibilityNodeInfo back : screen.findAccessibilityNodeInfosByText("Back")) {
                if ("Back".equals(String.valueOf(back.getText())) && back.isClickable()) {
                    back.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    break;
                }
            }
        }
    }

    private static AccessibilityNodeInfo awaitForegroundViewer(UiAutomation ui, String packageName)
            throws InterruptedException {
        String owner = "no active window";
        long deadline = SystemClock.elapsedRealtime() + 10_000;
        do {
            AccessibilityNodeInfo root = ui.getRootInActiveWindow();
            if (root != null) {
                owner = String.valueOf(root.getPackageName());
                if (packageName.equals(owner)
                        && !root.findAccessibilityNodeInfosByText("Lottery result PDF").isEmpty()
                        && !root.findAccessibilityNodeInfosByText("Back").isEmpty()) return root;
            }
            Thread.sleep(100);
        } while (SystemClock.elapsedRealtime() < deadline);
        ForegroundFailureDiagnostics.capture("pdf");
        throw new AssertionError("Native PDF toolbar never became active; last window package: " + owner);
    }

    @Test public void corruptDocumentNeverReturnsRenderedPages() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File file = File.createTempFile("pdf-render-corrupt-", ".pdf", context.getCacheDir());
        try {
            try (FileOutputStream output = new FileOutputStream(file)) {
                output.write("%PDF-1.7\nthis is not a PDF\n%%EOF\n".getBytes(StandardCharsets.US_ASCII));
            }
            assertEquals(-1, exercise(context, file, new int[2]));
        } finally {
            file.delete();
        }
    }

    private static void writeFixture(File file) throws Exception {
        PdfDocument pdf = new PdfDocument();
        try (FileOutputStream output = new FileOutputStream(file)) {
            Paint ink = new Paint();
            for (int i = 0; i < 2; i++) {
                PdfDocument.Page page = pdf.startPage(new PdfDocument.PageInfo.Builder(240, 300, i + 1).create());
                ink.setColor(i == 0 ? Color.RED : Color.BLUE);
                page.getCanvas().drawRect(50, 50, 190, 250, ink);
                pdf.finishPage(page);
            }
            pdf.writeTo(output);
        } finally {
            pdf.close();
        }
    }

    private static byte[] readBytes(File file) throws Exception {
        try (FileInputStream input = new FileInputStream(file); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[4096];
            for (int count; (count = input.read(chunk)) != -1;) output.write(chunk, 0, count);
            return output.toByteArray();
        }
    }

    private static int exercise(Context context, File file, int[] colors) throws Exception {
        ExecutorService executor = Executors.newSingleThreadExecutor();
        CountDownLatch done = new CountDownLatch(1);
        AtomicInteger received = new AtomicInteger();
        AtomicReference<LotteryPdfRenderer> renderer = new AtomicReference<>();
        AtomicInteger outcome = new AtomicInteger();
        AtomicReference<AssertionError> failure = new AtomicReference<>();
        long started = SystemClock.elapsedRealtime();
        try {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                renderer.set(new LotteryPdfRenderer(context, executor, new LotteryPdfRenderer.Listener() {
                    @Override public void opened(int count) {
                        if (count != 2) {
                            failure.set(new AssertionError("Unexpected PDF page count: " + count));
                            done.countDown();
                            return;
                        }
                        renderer.get().render(0, 480);
                    }
                    @Override public void frame(Bitmap bitmap) {
                        int page = received.getAndIncrement();
                        Log.i("OrbisPdfTest", "Synthetic PDF isolated render page " + (page + 1) + " at "
                                + (SystemClock.elapsedRealtime() - started) + " ms from bind request");
                        try {
                            assertEquals(480, bitmap.getWidth());
                            assertEquals(600, bitmap.getHeight());
                            colors[page] = bitmap.getPixel(240, 300);
                        } catch (AssertionError error) {
                            failure.set(error);
                            done.countDown();
                            return;
                        } finally {
                            bitmap.recycle();
                        }
                        if (page == 0) renderer.get().render(1, 480);
                        else {
                            outcome.set(2);
                            done.countDown();
                        }
                    }
                    @Override public void failed() {
                        outcome.set(-1);
                        done.countDown();
                    }
                }));
                renderer.get().open(file);
            });
            assertTrue("Isolated renderer callback timed out", done.await(20, TimeUnit.SECONDS));
            if (failure.get() != null) throw failure.get();
            return outcome.get();
        } finally {
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
                if (renderer.get() != null) renderer.get().close();
            });
            executor.shutdownNow();
        }
    }
}
