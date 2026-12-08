package com.orbisaideveloper.khata;

import android.system.ErrnoException;
import android.system.Os;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Comparator;
import java.util.concurrent.atomic.AtomicBoolean;

/** Pins the original immutable cache entry; public sharing never exposes the cache itself. */
final class LotteryPdfFiles {
    static final String CACHE_DIR = "lottery-pdf";
    private static final String VIEW_DIR = "lottery-pdf-view";
    private static final String SHARE_DIR = "lottery-pdf-share";
    private static final long MAX_PDF_BYTES = 20L * 1024 * 1024;
    private static final long MAX_SHARE_AGE_MS = 3_600_000;

    private LotteryPdfFiles() {}

    static File pin(File cache, File source, AtomicBoolean cancelled) throws IOException {
        File root = new File(cache, CACHE_DIR).getCanonicalFile();
        File original = source.getCanonicalFile();
        long bytes = original.length();
        if (!root.equals(original.getParentFile()) || !original.isFile() || bytes < 8 || bytes > MAX_PDF_BYTES) {
            throw new IOException("Invalid cached PDF");
        }
        return snapshot(new File(cache, VIEW_DIR), original, cancelled);
    }

    static File share(File cache, File source, AtomicBoolean cancelled) throws IOException {
        return snapshot(new File(cache, SHARE_DIR), source, cancelled);
    }

    private static synchronized File snapshot(File directory, File source, AtomicBoolean cancelled) throws IOException {
        if (!directory.isDirectory() && !directory.mkdir()) throw new IOException("PDF storage is unavailable");
        prune(directory);
        File entry = File.createTempFile("result-" + System.currentTimeMillis() + "-", ".pdf", directory);
        try {
            checkCancelled(cancelled);
            try {
                if (!entry.delete()) throw new IOException("Cannot initialize PDF snapshot");
                Os.link(source.getPath(), entry.getPath());
            } catch (ErrnoException unsupported) {
                try (FileOutputStream stream = new FileOutputStream(entry)) {
                    copy(source, stream, cancelled);
                }
            }
            checkCancelled(cancelled);
            return entry;
        } catch (IOException | RuntimeException e) {
            discard(entry);
            throw e;
        }
    }

    private static void prune(File directory) {
        File[] existing = directory.listFiles((folder, name) -> name.startsWith("result-") && name.endsWith(".pdf"));
        if (existing == null) return;
        Arrays.sort(existing, Comparator.comparingLong(LotteryPdfFiles::createdAt).reversed());
        long now = System.currentTimeMillis();
        for (int index = 0; index < existing.length; index++) {
            File f = existing[index];
            if (index >= 2 || now - createdAt(f) > MAX_SHARE_AGE_MS) discard(f);
        }
    }

    private static long createdAt(File file) {
        String name = file.getName();
        int end = name.indexOf('-', "result-".length());
        if (end < 0) return 0;
        try { return Long.parseLong(name.substring("result-".length(), end)); }
        catch (NumberFormatException e) { return 0; }
    }

    static void copy(File file, OutputStream output, AtomicBoolean cancelled) throws IOException {
        long expected = file.length();
        if (expected < 8 || expected > MAX_PDF_BYTES) throw new IOException("Invalid source size");
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[32 * 1024];
            long total = 0;
            for (int count; (count = input.read(buffer)) != -1;) {
                checkCancelled(cancelled);
                total += count;
                if (total > expected) throw new IOException("PDF changed during copy");
                output.write(buffer, 0, count);
            }
            if (total != expected) throw new IOException("Incomplete PDF");
        }
    }

    private static void checkCancelled(AtomicBoolean cancelled) throws IOException {
        if (cancelled.get()) throw new IOException("PDF operation cancelled");
    }

    static void discard(File entry) {
        if (entry != null) entry.delete(); // Cache cleanup is best effort.
    }
}
