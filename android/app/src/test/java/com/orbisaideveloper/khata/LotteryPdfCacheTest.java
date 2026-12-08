package com.orbisaideveloper.khata;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.CookieHandler;
import java.net.CookieManager;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class LotteryPdfCacheTest {
    private static final String DATE = "2026-11-21";
    private static final String DRAW = "https://sambad.com/api-files/lottery-sambad-8pm-21-11-2026-sample.pdf";
    private static final String CORRECTION = DRAW.replace("sample", "corrected");
    private static final byte[] V1 = pdf("publisher-original");
    private static final byte[] V2 = pdf("publisher-correction");
    @Rule public TemporaryFolder folder = new TemporaryFolder();

    @Test public void coldConditionalCorrectedAndOfflineKeepExactBytes() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        Fake first = new Fake(200, V1).header("ETag", "\"one\"");
        Fake hit = new Fake(304, null);
        Fake updated = new Fake(200, V2).header("ETag", "\"two\"");
        steps.add(first);
        steps.add(hit);
        steps.add(updated);
        steps.add(new UnknownHostException());
        var request = sambad(DRAW);
        var v1 = load(storage, steps, request);
        assertFalse(v1.stale);
        assertArrayEquals(V1, Files.readAllBytes(v1.file.toPath()));
        assertNull(first.getRequestProperty("If-None-Match"));
        var v1Hit = load(storage, steps, request);
        assertEquals(v1.file, v1Hit.file);
        assertFalse(v1Hit.stale);
        assertFalse(hit.opened);
        assertEquals("\"one\"", hit.getRequestProperty("If-None-Match"));
        var v2 = load(storage, steps, request);
        assertNotEquals(v1.file, v2.file);
        assertArrayEquals(V2, Files.readAllBytes(v2.file.toPath()));
        assertEquals("\"one\"", updated.getRequestProperty("If-None-Match"));
        var offline = load(storage, steps, request);
        assertTrue(offline.stale);
        assertEquals(v2.file, offline.file);
        assertArrayEquals(V2, Files.readAllBytes(offline.file.toPath()));
        steps.add(new UnknownHostException());
        assertCode("offline", () -> load(storage, steps, sambad(CORRECTION)));
    }

    @Test public void pendingAndInvalidReplacementsCannotBeRepurposedAsOfflineResults() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        steps.add(new Fake(404, null));
        steps.add(new Fake(200, V1).header("ETag", "\"one\""));
        steps.add(new Fake(200, "html returned instead".getBytes(StandardCharsets.UTF_8)).header("Content-Type", "text/html"));
        steps.add(new UnknownHostException());
        assertCode("pending", () -> load(storage, steps, sambad(DRAW)));
        assertArrayEquals(V1, Files.readAllBytes(load(storage, steps, sambad(DRAW)).file.toPath()));
        assertCode("invalid", () -> load(storage, steps, sambad(DRAW)));
        assertCode("offline", () -> load(storage, steps, sambad(DRAW)));
    }

    @Test public void postRequiresSameDrawGazetteNameAndDoesNotRevalidateOrRedirect() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        Fake same = new Fake(200, V1).header("Content-Disposition", "attachment; filename=DN211126.PDF")
            .header("ETag", "\"saved\"");
        Fake mismatch = new Fake(200, V1).header("Content-Disposition", "attachment; filename=DN201126.PDF");
        steps.add(same);
        steps.add(mismatch);
        steps.add(new Fake(302, null).header("Location", "/old_result.php"));
        var request = LotteryPdfRequest.from(DATE, "6pm", "sikkim-gazette", null);
        assertArrayEquals(V1, Files.readAllBytes(load(storage, steps, request).file.toPath()));
        assertEquals("POST", same.getRequestMethod());
        assertEquals("deardbpdf=21%2F11%2F2026&deardb_pdf_btn=Download", same.sent.toString("US-ASCII"));
        assertCode("invalid", () -> load(storage, steps, request));
        assertNull(mismatch.getRequestProperty("If-None-Match"));
        assertFalse(mismatch.opened);
        assertCode("invalid", () -> load(storage, steps, request));
    }

    @Test public void oversizedTruncatedAndCancelledDownloadsNeverBecomeCached() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        Fake large = new Fake(200, V1).header("Content-Length", Long.toString(LotteryPdfCache.MAX_PDF_BYTES + 1));
        Fake noEof = new Fake(200, "%PDF-1.4\nnot complete".getBytes(StandardCharsets.US_ASCII));
        steps.add(large);
        steps.add(noEof);
        steps.add(new Fake(200, V1).header("Content-Length", String.valueOf(V1.length + 9)));
        steps.add(new SocketTimeoutException());
        for (int i = 0; i < 3; i++) assertCode("invalid", () -> load(storage, steps, sambad(DRAW)));
        assertCode("offline", () -> load(storage, steps, sambad(DRAW)));
        assertFalse(large.opened);
        assertEquals(0, Objects.requireNonNull(storage.listFiles()).length);
        var cancel = new AtomicBoolean(true);
        assertCode("cancelled", () -> new LotteryPdfCache(storage, uri -> {
            throw new AssertionError("Pre-cancelled request used network");
        }).load(sambad(DRAW), cancel));
    }

    @Test public void viewerTransportRejectsAnInheritedWebViewCookieJarBeforeNetwork() throws Exception {
        File storage = folder.newFolder();
        CookieHandler before = CookieHandler.getDefault();
        try {
            CookieHandler.setDefault(new CookieManager());
            assertCode("unavailable", () -> new LotteryPdfCache(storage).load(sambad(DRAW), new AtomicBoolean()));
        } finally {
            CookieHandler.setDefault(before);
        }
        assertEquals(0, Objects.requireNonNull(storage.listFiles()).length);
    }

    @Test public void rejectsOversizedUnannouncedContentAndMidStreamCancellation() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        steps.add(new Fake(200, null) {
            @Override public InputStream getInputStream() {
                return new InputStream() {
                    long remaining = LotteryPdfCache.MAX_PDF_BYTES + 1;
                    @Override public int read() { throw new AssertionError("Expected bounded bulk reads"); }
                    @Override public int read(byte[] bytes, int offset, int length) {
                        if (remaining == 0) return -1;
                        int chunk = (int) Math.min(length, remaining);
                        remaining -= chunk;
                        return chunk;
                    }
                };
            }
        }.header("Content-Type", "application/pdf"));
        assertCode("invalid", () -> load(storage, steps, sambad(DRAW)));
        var cancel = new AtomicBoolean();
        var interrupted = new Fake(200, V1) {
            @Override public InputStream getInputStream() {
                return new ByteArrayInputStream(V1) {
                    @Override public synchronized int read(byte[] bytes, int offset, int length) {
                        cancel.set(true);
                        return super.read(bytes, offset, length);
                    }
                };
            }
        };
        assertCode("cancelled", () -> new LotteryPdfCache(storage, uri -> interrupted).load(sambad(DRAW), cancel));
        assertEquals(0, Objects.requireNonNull(storage.listFiles()).length);
    }

    @Test public void validatesRedirectBeforeMakingASecondConnection() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        steps.add(new Fake(302, null).header("Location", CORRECTION));
        steps.add(new Fake(200, V2).header("ETag", "\"corrected\""));
        steps.add(new Fake(302, null).header("Location", CORRECTION));
        Fake notModified = new Fake(304, null);
        steps.add(notModified);
        steps.add(new Fake(302, null).header("Location", CORRECTION.replace("sambad.com", "untrusted.invalid")));
        assertArrayEquals(V2, Files.readAllBytes(load(storage, steps, sambad(DRAW)).file.toPath()));
        assertFalse(load(storage, steps, sambad(DRAW)).stale);
        assertEquals("\"corrected\"", notModified.getRequestProperty("If-None-Match"));
        assertCode("invalid", () -> load(storage, steps, sambad(DRAW)));
        assertEquals(0, steps.size());
    }

    @Test public void cacheHasBoundedFileCountAndNoDanglingMetadata() throws Exception {
        File storage = folder.newFolder();
        Deque<Object> steps = new ArrayDeque<>();
        for (int i = 0; i < 17; i++) {
            steps.add(new Fake(200, V1));
            load(storage, steps, sambad(DRAW.replace("sample", "copy" + i)));
        }
        assertEquals(12, Objects.requireNonNull(storage.list((dir, name) -> name.endsWith(".pdf"))).length);
        assertEquals(12, Objects.requireNonNull(storage.list((dir, name) -> name.endsWith(".meta"))).length);
    }

    private static LotteryPdfRequest sambad(String url) {
        return LotteryPdfRequest.from(DATE, "8pm", "sambad", url);
    }

    private static LotteryPdfCache.Result load(File dir, Deque<Object> steps, LotteryPdfRequest req) throws IOException {
        return new LotteryPdfCache(dir, uri -> {
            Object next = steps.remove();
            if (next instanceof IOException) throw (IOException) next;
            return (Fake) next;
        }).load(req, new AtomicBoolean());
    }

    private static void assertCode(String code, org.junit.function.ThrowingRunnable task) {
        assertEquals(code, assertThrows(LotteryPdfCache.Failure.class, task).code);
    }

    private static byte[] pdf(String marker) {
        return ("%PDF-1.4\n" + marker + "\n%%EOF\r\n").getBytes(StandardCharsets.US_ASCII);
    }

    private static class Fake extends HttpURLConnection {
        final Map<String, String> headers = new HashMap<>();
        final byte[] bytes;
        final ByteArrayOutputStream sent = new ByteArrayOutputStream();
        final int status;
        boolean opened;

        Fake(int status, byte[] bytes) throws IOException {
            super(URI.create(DRAW).toURL());
            this.status = status;
            this.bytes = bytes;
            if (bytes != null) {
                header("Content-Type", "application/pdf");
                header("Content-Length", String.valueOf(bytes.length));
            }
        }

        Fake header(String name, String value) {
            headers.put(name.toLowerCase(Locale.ROOT), value);
            return this;
        }

        @Override public String getHeaderField(String key) { return headers.get(key.toLowerCase(Locale.ROOT)); }
        @Override public int getResponseCode() { return status; }
        @Override public InputStream getInputStream() { opened = true; return new ByteArrayInputStream(bytes); }
        @Override public OutputStream getOutputStream() { return sent; }
        @Override public void connect() { /* no real network */ }
        @Override public void disconnect() { /* no real network */ }
        @Override public boolean usingProxy() { return false; }
    }
}
