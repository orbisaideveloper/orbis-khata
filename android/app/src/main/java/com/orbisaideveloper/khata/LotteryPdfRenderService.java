package com.orbisaideveloper.khata;

import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;

import java.io.IOException;
import java.nio.ByteBuffer;

/** Parses network-supplied PDFs only in Android's permissionless isolated service UID. */
public final class LotteryPdfRenderService extends Service {
    static final int OPEN = 1;
    static final int RENDER = 2;
    static final int OPENED = 3;
    static final int FRAME = 4;
    static final int FAILED = 5;
    static final String FD = "fd";
    static final String WIDTH = "width";
    // Do not expose session files, URL, network or intents to this process.
    private HandlerThread thread;
    private Handler worker;
    private Messenger endpoint;
    private PdfRenderer renderer;

    @Override public void onCreate() {
        super.onCreate();
        thread = new HandlerThread("orbis-pdf-render");
        thread.start();
        worker = new Handler(thread.getLooper(), this::receive);
        endpoint = new Messenger(worker);
    }

    @Override public IBinder onBind(Intent intent) {
        return endpoint.getBinder();
    }

    @SuppressWarnings("deprecation") // Bundle#getParcelable(String, Class) requires API 33.
    private boolean receive(Message message) {
        Bundle data = message.getData();
        data.setClassLoader(ParcelFileDescriptor.class.getClassLoader());
        ParcelFileDescriptor fd = data.getParcelable(FD);
        if (fd == null || message.replyTo == null) {
            closeFile(fd);
            return true;
        }
        try {
            switch (message.what) {
                case OPEN:
                    open(message, fd);
                    break;
                case RENDER:
                    render(message, data.getInt(WIDTH), fd);
                    break;
                default:
                    closeFile(fd);
                    break;
            }
        } catch (IOException | RuntimeException ex) {
            send(message, FAILED, 0);
        }
        return true;
    }

    private void open(Message request, ParcelFileDescriptor fd) throws IOException {
        closeRenderer();
        try {
            renderer = new PdfRenderer(fd);
        } catch (IOException | RuntimeException ex) {
            closeFile(fd);
            throw ex;
        }
        int pages = renderer.getPageCount();
        if (pages < 1 || pages > LotteryPdfRenderSpec.MAX_PAGES) {
            closeRenderer();
            throw new IOException("Unsupported PDF page count");
        }
        if (!send(request, OPENED, pages)) {
            closeRenderer();
        }
    }

    private void render(Message request, int desiredWidth, ParcelFileDescriptor outFd) throws IOException {
        try (ParcelFileDescriptor.AutoCloseOutputStream output = new ParcelFileDescriptor.AutoCloseOutputStream(outFd)) {
            if (renderer == null || request.arg1 < 0 || request.arg1 >= renderer.getPageCount()) {
                throw new IOException("PDF page not available");
            }
            try (PdfRenderer.Page page = renderer.openPage(request.arg1)) {
                LotteryPdfRenderSpec size = LotteryPdfRenderSpec.fit(page.getWidth(), page.getHeight(), desiredWidth);
                Bitmap bitmap = Bitmap.createBitmap(size.width, size.height, Bitmap.Config.ARGB_8888);
                try {
                    bitmap.eraseColor(Color.WHITE);
                    Matrix matrix = new Matrix();
                    matrix.setScale((float) size.width / page.getWidth(), (float) size.height / page.getHeight());
                    page.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    writeFrame(request, output, bitmap);
                } finally {
                    bitmap.recycle();
                }
            }
        }
    }

    private void writeFrame(Message request, ParcelFileDescriptor.AutoCloseOutputStream output, Bitmap bitmap)
            throws IOException {
        int bytes = bitmap.getByteCount();
        if (!LotteryPdfRenderSpec.validFrame(bitmap.getWidth(), bitmap.getHeight(), bytes)) {
            throw new IOException("Unexpected bitmap size");
        }
        int dimensions = (bitmap.getWidth() << 16) | bitmap.getHeight();
        if (!send(request, FRAME, dimensions)) return;
        ByteBuffer pixels = ByteBuffer.allocate(bytes);
        bitmap.copyPixelsToBuffer(pixels);
        output.write(pixels.array());
    }

    private static boolean send(Message request, int code, int value) {
        // Replies contain only primitive size / count / ticket fields.
        Message reply = Message.obtain(null, code, value, request.arg2);
        try {
            request.replyTo.send(reply);
            return true;
        } catch (RemoteException e) {
            return false;
        }
    }

    private static void closeFile(ParcelFileDescriptor fd) {
        if (fd == null) return;
        try { fd.close(); } catch (IOException ignored) { /* best effort */ }
    }

    private void closeRenderer() {
        if (renderer != null) {
            try { renderer.close(); } finally { renderer = null; }
        }
    }

    @Override public void onDestroy() {
        worker.post(this::closeRenderer);
        thread.quitSafely();
        super.onDestroy();
    }
}
