package com.orbisaideveloper.khata;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.ConnectException;
import java.net.CookieHandler;
import java.net.HttpURLConnection;
import java.net.NoRouteToHostException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Locale;
import java.util.Properties;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Pattern;

/** A separate app-private, exact-source cache. The renderer receives only a read-only file. */
final class LotteryPdfCache {
    static final long MAX_PDF_BYTES = 20L * 1024 * 1024;
    private static final long MAX_CACHE_BYTES = 60L * 1024 * 1024;
    private static final long MAX_STALE_AGE_MS = TimeUnit.HOURS.toMillis(24);
    private static final long MAX_CACHE_AGE_MS = TimeUnit.DAYS.toMillis(7);
    private static final int MAX_CACHE_FILES = 12;
    private static final int DEADLINE_MS = 25_000;
    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 12_000;
    private static final int MAX_REDIRECTS = 3;
    private static final int META_MAX = 4096;
    private static final byte[] PDF_MAGIC = "%PDF-".getBytes(StandardCharsets.US_ASCII);
    private static final String PDF_END = "%%EOF";
    private static final Pattern SHA256 = Pattern.compile("[a-f0-9]{64}");
    private static final Pattern ENTRY = Pattern.compile("[a-f0-9]{64}-[a-f0-9]{64}\\.pdf");
    private static final Pattern MARKER = Pattern.compile("[a-f0-9]{64}\\.meta");
    private static final ReentrantLock LOCK = new ReentrantLock();
    private static final ScheduledExecutorService TIMER = Executors.newSingleThreadScheduledExecutor(run -> {
        Thread worker = new Thread(run, "orbis-pdf-deadline");
        worker.setDaemon(true);
        return worker;
    });

    interface Transport {
        HttpURLConnection connect(URI uri) throws IOException;
    }

    static final class Result {
        final File file;
        final boolean stale;
        Result(File file, boolean stale) {
            this.file = file;
            this.stale = stale;
        }
    }

    static final class Failure extends IOException {
        private static final long serialVersionUID = 1L;
        final String code;
        Failure(String code) {
            super("LOTTERY_PDF_" + code.toUpperCase(Locale.ROOT));
            this.code = code;
        }
    }

    private static final class Cached {
        final File file;
        final String hash;
        final String finalUrl;
        final String etag;
        final String modified;
        final long checked;
        Cached(File file, String hash, String finalUrl, String etag, String modified, long checked) {
            this.file = file;
            this.hash = hash;
            this.finalUrl = finalUrl;
            this.etag = etag;
            this.modified = modified;
            this.checked = checked;
        }
        boolean canRevalidate(URI url) {
            return finalUrl.equals(url.toASCIIString()) && (!etag.isEmpty() || !modified.isEmpty());
        }
    }

    private final File root;
    private final Transport transport;

    LotteryPdfCache(File root) {
        this(root, uri -> {
            // The private viewer process must not share the Capacitor WebView's
            // global CookieHandler with these credential-free publisher requests.
            if (CookieHandler.getDefault() != null) throw new Failure("unavailable");
            return (HttpURLConnection) uri.toURL().openConnection();
        });
    }

    LotteryPdfCache(File root, Transport transport) {
        this.root = root;
        this.transport = transport;
    }

    Result load(LotteryPdfRequest request, AtomicBoolean cancelled) throws IOException {
        lock(cancelled);
        try {
            checkCancelled(cancelled);
            if (!root.isDirectory() && !root.mkdirs()) throw new IOException("PDF cache is unavailable");
            String key = hex(sha256().digest(request.identity().getBytes(StandardCharsets.UTF_8)));
            File meta = new File(root, key + ".meta");
            Cached cache = read(meta, key);
            prune(cache == null ? null : cache.file, MAX_CACHE_BYTES, MAX_CACHE_FILES);
            try {
                return retrieve(request, key, meta, cache, cancelled);
            } catch (IOException cause) {
                checkCancelled(cancelled);
                if (!offline(cause)) {
                    // A supplier's explicit withdrawal or an invalid replacement makes
                    // this older result ineligible even for a later offline fallback.
                    if (cause instanceof Failure && ("pending".equals(((Failure) cause).code)
                        || "invalid".equals(((Failure) cause).code))) delete(meta);
                    throw cause;
                }
                if (cache == null || age(cache.checked) > MAX_STALE_AGE_MS) throw new Failure("offline");
                cache.file.setLastModified(System.currentTimeMillis());
                return new Result(cache.file, true);
            }
        } finally {
            LOCK.unlock();
        }
    }

    private static void lock(AtomicBoolean cancelled) throws Failure {
        try {
            while (!LOCK.tryLock(100, TimeUnit.MILLISECONDS)) checkCancelled(cancelled);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new Failure("cancelled");
        }
    }

    private Result retrieve(LotteryPdfRequest request, String key, File meta, Cached cache,
                            AtomicBoolean cancelled) throws IOException {
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(DEADLINE_MS);
        AtomicReference<HttpURLConnection> active = new AtomicReference<>();
        var budget = TIMER.scheduleAtFixedRate(() -> {
            if (!cancelled.get() && System.nanoTime() < deadline) return;
            HttpURLConnection connection = active.get();
            if (connection != null) connection.disconnect();
        }, 100, 100, TimeUnit.MILLISECONDS);
        try {
            URI uri = request.uri;
            for (int index = 0; index <= MAX_REDIRECTS; index++) {
                checkBudget(cancelled, deadline);
                HttpURLConnection connection = transport.connect(uri);
                active.set(connection);
                try {
                    boolean revalidate = request.postBody == null && cache != null && cache.canRevalidate(uri);
                    prepare(connection, request, cache, revalidate);
                    int status = connection.getResponseCode();
                    checkBudget(cancelled, deadline);
                    if (!redirectCode(status)) {
                        return consume(request, key, meta, cache, uri, connection, status, revalidate,
                            cancelled, deadline);
                    }
                    if (index == MAX_REDIRECTS) throw new Failure("invalid");
                    uri = request.redirect(uri, connection.getHeaderField("Location"));
                } catch (IllegalArgumentException invalid) {
                    throw new Failure("invalid");
                } finally {
                    active.compareAndSet(connection, null);
                    connection.disconnect();
                }
            }
            throw new Failure("invalid");
        } finally {
            budget.cancel(false);
        }
    }

    private static void prepare(HttpURLConnection connection, LotteryPdfRequest request, Cached cache,
                                boolean revalidate) throws IOException {
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
        connection.setReadTimeout(READ_TIMEOUT_MS);
        connection.setUseCaches(false);
        connection.setRequestProperty("Accept", "application/pdf");
        connection.setRequestProperty("Accept-Encoding", "identity");
        connection.setRequestProperty("Cache-Control", "no-cache");
        connection.setRequestProperty("User-Agent", "ORBIS-Result-Reader/1.0");
        if (revalidate) {
            if (!cache.etag.isEmpty()) connection.setRequestProperty("If-None-Match", cache.etag);
            if (!cache.modified.isEmpty()) connection.setRequestProperty("If-Modified-Since", cache.modified);
        }
        if (request.postBody != null) {
            byte[] body = request.postBody.getBytes(StandardCharsets.US_ASCII);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            connection.setFixedLengthStreamingMode(body.length);
            try (var output = connection.getOutputStream()) {
                output.write(body);
            }
        }
    }

    private Result consume(LotteryPdfRequest request, String key, File meta, Cached cache, URI url,
                           HttpURLConnection connection, int status, boolean revalidated,
                           AtomicBoolean cancelled, long deadline) throws IOException {
        long checked = System.currentTimeMillis();
        if (status == HttpURLConnection.HTTP_NOT_MODIFIED) {
            if (!revalidated) throw new Failure("invalid");
            write(meta, renewed(cache, checked));
            cache.file.setLastModified(checked);
            return new Result(cache.file, false);
        }
        if (status == 404 || status == 410) throw new Failure("pending");
        if (status != HttpURLConnection.HTTP_OK) throw new Failure("unavailable");
        String type = connection.getContentType();
        String encoding = connection.getContentEncoding();
        if (!expectedType(type, request.postBody != null)
            || (encoding != null && !"identity".equalsIgnoreCase(encoding))
            || !request.expectedAttachment(connection.getHeaderField("Content-Disposition"))) {
            throw new Failure("invalid");
        }
        long length = verifiedLength(connection.getHeaderField("Content-Length"));
        // Reserve space for a bounded temporary object, preserving the prior valid
        // copy until the replacement validates. Do not evict on a cached 304.
        long reservation = length < 0 ? MAX_PDF_BYTES : length;
        prune(cache == null ? null : cache.file, MAX_CACHE_BYTES - reservation, MAX_CACHE_FILES - 1);
        File temp = File.createTempFile("incoming-", ".pdf.part", root);
        try {
            String hash;
            try (InputStream input = connection.getInputStream()) {
                hash = store(input, temp, length, cancelled, deadline);
            }
            checkBudget(cancelled, deadline);
            if (!pdfEnvelope(temp)) throw new Failure("invalid");
            File destination = new File(root, key + "-" + hash + ".pdf");
            if (!temp.renameTo(destination)) throw new IOException("PDF cache could not retain download");
            write(meta, new Cached(destination, hash, url.toASCIIString(), safeHeader(connection.getHeaderField("ETag"), 512),
                safeHeader(connection.getHeaderField("Last-Modified"), 128), checked));
            destination.setLastModified(checked);
            prune(destination, MAX_CACHE_BYTES, MAX_CACHE_FILES);
            return new Result(destination, false);
        } finally {
            temp.delete();
        }
    }

    private static Cached renewed(Cached cached, long checked) {
        return new Cached(cached.file, cached.hash, cached.finalUrl, cached.etag, cached.modified, checked);
    }

    private static String store(InputStream input, File temp, long declared, AtomicBoolean cancelled,
                                long deadline) throws IOException {
        byte[] buffer = new byte[16 * 1024];
        long received = 0;
        MessageDigest digest = sha256();
        try (FileOutputStream output = new FileOutputStream(temp)) {
            int size;
            while ((size = input.read(buffer)) != -1) {
                checkBudget(cancelled, deadline);
                received += size;
                if (received > MAX_PDF_BYTES || (declared >= 0 && received > declared)) throw new Failure("invalid");
                output.write(buffer, 0, size);
                digest.update(buffer, 0, size);
            }
        }
        if (declared >= 0 && declared != received) throw new Failure("invalid");
        return hex(digest.digest());
    }

    private Cached read(File meta, String key) {
        if (meta.length() < 1 || meta.length() > META_MAX) return null;
        try (FileInputStream input = new FileInputStream(meta)) {
            Properties p = new Properties();
            p.load(input);
            String hash = p.getProperty("sha256", "");
            long checked = Long.parseLong(p.getProperty("checked", ""));
            if (!SHA256.matcher(hash).matches() || age(checked) > MAX_CACHE_AGE_MS) return null;
            File file = new File(root, key + "-" + hash + ".pdf");
            if (file.length() != Long.parseLong(p.getProperty("size", "")) || !pdfEnvelope(file)) return null;
            return new Cached(file, hash, p.getProperty("url", ""), safeHeader(p.getProperty("etag"), 512),
                safeHeader(p.getProperty("modified"), 128), checked);
        } catch (IOException | IllegalArgumentException invalid) {
            return null;
        }
    }

    private void write(File meta, Cached record) throws IOException {
        Properties props = new Properties();
        props.setProperty("sha256", record.hash);
        props.setProperty("size", Long.toString(record.file.length()));
        props.setProperty("url", record.finalUrl);
        props.setProperty("etag", record.etag);
        props.setProperty("modified", record.modified);
        props.setProperty("checked", Long.toString(record.checked));
        File temp = File.createTempFile("incoming-", ".meta.part", root);
        try {
            try (FileOutputStream output = new FileOutputStream(temp)) {
                props.store(output, null);
            }
            if (!temp.renameTo(meta)) throw new IOException("PDF cache metadata unavailable");
        } finally {
            temp.delete();
        }
    }

    private void prune(File keep, long byteLimit, int countLimit) throws IOException {
        File[] files = root.listFiles();
        if (files == null) throw new IOException("PDF cache cannot be enumerated");
        Arrays.sort(files, Comparator.comparingLong(File::lastModified).reversed());
        long bytes = keep == null ? 0 : keep.length();
        int count = keep == null ? 0 : 1;
        for (File file : files) {
            if (file.equals(keep)) continue;
            String name = file.getName();
            if (name.startsWith("incoming-") && name.endsWith(".part")) {
                delete(file);
            } else if (ENTRY.matcher(name).matches()) {
                long len = file.length();
                if (len < 1 || len > MAX_PDF_BYTES || age(file.lastModified()) > MAX_CACHE_AGE_MS
                    || bytes + len > byteLimit || count >= countLimit) {
                    delete(file);
                } else {
                    bytes += len;
                    count++;
                }
            }
        }
        for (File file : files) {
            String name = file.getName();
            if (MARKER.matcher(name).matches() && read(file, name.substring(0, 64)) == null) delete(file);
        }
    }

    private static void delete(File file) throws IOException {
        if (file.exists() && !file.delete()) throw new IOException("PDF cache cannot be bounded");
    }

    private static boolean pdfEnvelope(File file) throws IOException {
        if (file.length() <= PDF_MAGIC.length || file.length() > MAX_PDF_BYTES) return false;
        try (RandomAccessFile input = new RandomAccessFile(file, "r")) {
            byte[] prefix = new byte[PDF_MAGIC.length];
            input.readFully(prefix);
            if (!Arrays.equals(prefix, PDF_MAGIC)) return false;
            int tailSize = (int) Math.min(input.length(), 1024);
            byte[] tail = new byte[tailSize];
            input.seek(input.length() - tailSize);
            input.readFully(tail);
            int end = tail.length;
            while (end > 0 && pdfWhitespace(tail[end - 1])) end--;
            return new String(tail, 0, end, StandardCharsets.ISO_8859_1).endsWith(PDF_END);
        }
    }

    private static boolean pdfWhitespace(byte value) {
        return value == 0 || value == 9 || value == 10 || value == 12 || value == 13 || value == 32;
    }

    private static String safeHeader(String value, int limit) {
        if (value == null || value.length() > limit) return "";
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch < 32 || ch > 126) return "";
        }
        return value;
    }

    private static long verifiedLength(String value) throws Failure {
        if (value == null) return -1;
        try {
            long length = Long.parseLong(value);
            if (length > 0 && length <= MAX_PDF_BYTES) return length;
        } catch (NumberFormatException invalid) {
            throw new Failure("invalid");
        }
        throw new Failure("invalid");
    }

    private static boolean expectedType(String value, boolean officialPost) {
        if (value == null) return false;
        String type = value.split(";", 2)[0].trim();
        return "application/pdf".equalsIgnoreCase(type)
            || (!officialPost && "application/octet-stream".equalsIgnoreCase(type));
    }

    private static boolean redirectCode(int status) {
        return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
    }

    private static boolean offline(IOException cause) {
        return cause instanceof UnknownHostException || cause instanceof ConnectException
            || cause instanceof SocketTimeoutException || cause instanceof NoRouteToHostException
            || cause instanceof SocketException;
    }

    private static void checkBudget(AtomicBoolean cancelled, long deadline) throws IOException {
        checkCancelled(cancelled);
        if (System.nanoTime() >= deadline) throw new SocketTimeoutException("PDF deadline exceeded");
    }

    private static void checkCancelled(AtomicBoolean cancelled) throws Failure {
        if (cancelled.get() || Thread.currentThread().isInterrupted()) throw new Failure("cancelled");
    }

    private static long age(long millis) {
        long age = System.currentTimeMillis() - millis;
        return millis <= 0 || age < 0 ? Long.MAX_VALUE : age;
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException unavailable) {
            throw new IllegalStateException("Missing SHA-256", unavailable);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(Character.forDigit((value & 0xff) >>> 4, 16))
            .append(Character.forDigit(value & 15, 16));
        return result.toString();
    }
}
