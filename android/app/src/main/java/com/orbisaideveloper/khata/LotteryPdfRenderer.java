package com.orbisaideveloper.khata;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import android.os.SystemClock;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructPollfd;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;

import static com.orbisaideveloper.khata.LotteryPdfRenderService.*;

/** Client for the isolated renderer, with one bounded, fixed-layout pixel stream at a time. */
final class LotteryPdfRenderer {
    interface Listener {
        void opened(int count);
        void frame(Bitmap bitmap);
        void failed();
    }

    private static final long TIMEOUT_MS = 12_000;
    private final Context context;
    private final ExecutorService io;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Messenger responses = new Messenger(new Handler(Looper.getMainLooper(), this::handle));
    private final Runnable deadline = this::fail;
    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            if (!bound) return;
            remote = new Messenger(binder);
            sendOpen();
        }

        @Override public void onServiceDisconnected(ComponentName name) { fail(); }
        @Override public void onNullBinding(ComponentName name) { fail(); }
        @Override public void onBindingDied(ComponentName name) { fail(); }
    };
    private File file;
    private Messenger remote;
    private ParcelFileDescriptor reader;
    private boolean bound;
    private boolean reading;
    private int ticket;
    private int nextPage = -1;

    LotteryPdfRenderer(Context context, ExecutorService io, Listener listener) {
        this.context = context;
        this.io = io;
        this.listener = listener;
    }

    void open(File original) {
        file = original;
        try {
            bound = context.bindService(new Intent(context, LotteryPdfRenderService.class), connection, Context.BIND_AUTO_CREATE);
        } catch (RuntimeException unavailable) {
            bound = false;
        }
        if (!bound) listener.failed();
        else begin();
    }

    private void sendOpen() {
        try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)) {
            send(OPEN, 0, 0, fd);
        } catch (IOException | RemoteException e) {
            fail();
        }
    }

    void render(int page, int width) {
        if (!bound || remote == null || reader != null) return;
        begin();
        nextPage = page;
        try {
            ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createPipe();
            reader = pipe[0];
            try (ParcelFileDescriptor writer = pipe[1]) {
                send(RENDER, page, width, writer);
            }
        } catch (IOException | RemoteException e) {
            fail();
        }
    }

    private void begin() {
        ticket++;
        main.removeCallbacks(deadline);
        main.postDelayed(deadline, TIMEOUT_MS);
    }

    private void send(int code, int firstArg, int width, ParcelFileDescriptor fd) throws RemoteException {
        Message message = Message.obtain(null, code, firstArg, ticket);
        Bundle bundle = new Bundle();
        bundle.putParcelable(FD, fd);
        bundle.putInt(WIDTH, width);
        message.setData(bundle);
        message.replyTo = responses;
        remote.send(message);
    }

    private boolean handle(Message result) {
        if (!bound || result.arg2 != ticket) return true;
        if (result.what == OPENED && nextPage == -1 && result.arg1 > 0 && result.arg1 <= LotteryPdfRenderSpec.MAX_PAGES) {
            main.removeCallbacks(deadline);
            listener.opened(result.arg1);
        } else if (result.what == FRAME && nextPage >= 0 && reader != null && !reading) {
            receiveFrame(result.arg1);
        } else if (result.what == FAILED) {
            fail();
        }
        return true;
    }

    private void receiveFrame(int dimensions) {
        int width = dimensions >>> 16;
        int height = dimensions & 0xffff;
        long byteCount = (long) width * height * LotteryPdfRenderSpec.BYTES_PER_PIXEL;
        if (!LotteryPdfRenderSpec.validFrame(width, height, byteCount)) {
            fail();
            return;
        }
        int bytes = (int) byteCount;
        reading = true;
        ParcelFileDescriptor fd = reader;
        int frameTicket = ticket;
        long expires = SystemClock.elapsedRealtime() + TIMEOUT_MS;
        io.execute(() -> {
            Bitmap bitmap = null;
            try {
                bitmap = readFrame(fd, width, height, bytes, expires);
            } catch (IOException | ErrnoException | RuntimeException ignored) {
                // An isolated process failure or interrupted frame cannot change the source PDF.
            }
            Bitmap ready = bitmap;
            main.post(() -> finishFrame(frameTicket, ready));
        });
    }

    private static Bitmap readFrame(ParcelFileDescriptor fd, int width, int height, int bytes, long expires)
            throws IOException, ErrnoException {
        byte[] pixels = new byte[bytes];
        StructPollfd event = new StructPollfd();
        event.fd = fd.getFileDescriptor();
        event.events = (short) (OsConstants.POLLIN | OsConstants.POLLHUP);
        StructPollfd[] events = {event};
        int offset = 0;
        while (offset < bytes) {
            if (SystemClock.elapsedRealtime() >= expires || Thread.currentThread().isInterrupted()) {
                throw new IOException("PDF render timed out");
            }
            if (Os.poll(events, 200) == 0) continue;
            int count = Os.read(event.fd, pixels, offset, bytes - offset);
            if (count < 1) throw new IOException("Incomplete PDF render");
            offset += count;
        }
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        boolean complete = false;
        try {
            if (bitmap.getByteCount() != bytes) throw new IOException("Unexpected render stride");
            bitmap.copyPixelsFromBuffer(ByteBuffer.wrap(pixels));
            complete = true;
            return bitmap;
        } finally {
            if (!complete) bitmap.recycle();
        }
    }

    private void finishFrame(int frameTicket, Bitmap bitmap) {
        if (!bound || frameTicket != ticket) {
            if (bitmap != null) bitmap.recycle();
            return;
        }
        main.removeCallbacks(deadline);
        closePipe();
        if (bitmap == null) fail();
        else listener.frame(bitmap);
    }

    private void fail() {
        if (!bound) return;
        close();
        listener.failed();
    }

    void close() {
        ticket++;
        main.removeCallbacks(deadline);
        closePipe();
        if (bound) {
            bound = false;
            context.unbindService(connection);
        }
        remote = null;
        file = null;
    }

    private void closePipe() {
        if (reader == null) return;
        try { reader.close(); } catch (IOException ignored) { /* cancelled */ }
        reader = null;
        reading = false;
        nextPage = -1;
    }
}
