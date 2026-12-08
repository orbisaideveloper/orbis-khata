package com.orbisaideveloper.khata;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.GestureDetector;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;

/** Fits whole pages without cropping at default zoom; zoom and pan never alter the source file. */
final class LotteryPdfPageView extends View {
    private static final float MIN_ZOOM = 1f;
    private static final float MAX_ZOOM = 4f;
    private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final RectF bounds = new RectF();
    private final ScaleGestureDetector scaling;
    private final GestureDetector panning;
    private final Runnable zoomSettled;
    private Bitmap page;
    private float zoom = MIN_ZOOM;
    private float x;
    private float y;

    LotteryPdfPageView(Context context, Runnable zoomSettled) {
        super(context);
        this.zoomSettled = zoomSettled;
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
        setFocusable(true);
        scaling = new ScaleGestureDetector(context, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override public boolean onScale(ScaleGestureDetector detector) {
                scale(detector.getScaleFactor(), detector.getFocusX(), detector.getFocusY());
                return true;
            }

            @Override public void onScaleEnd(ScaleGestureDetector detector) {
                zoomSettled.run();
            }
        });
        panning = new GestureDetector(context, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDown(MotionEvent event) { return true; }

            @Override public boolean onScroll(MotionEvent start, MotionEvent event, float dx, float dy) {
                if (page == null || scaling.isInProgress()) return false;
                x -= dx;
                y -= dy;
                clamp();
                invalidate();
                return true;
            }

            @Override public boolean onDoubleTap(MotionEvent event) {
                changeZoom(zoom > MIN_ZOOM ? 1f / zoom : 2f);
                return true;
            }
        });
    }

    @Override public boolean onTouchEvent(MotionEvent event) {
        scaling.onTouchEvent(event);
        panning.onTouchEvent(event);
        if (event.getActionMasked() == MotionEvent.ACTION_UP) performClick();
        return true;
    }

    @Override public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (page == null || zoom <= MIN_ZOOM) return super.onKeyDown(keyCode, event);
        float oldX = x;
        float oldY = y;
        float distance = 48 * getResources().getDisplayMetrics().density;
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_LEFT: x += distance; break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: x -= distance; break;
            case KeyEvent.KEYCODE_DPAD_UP: y += distance; break;
            case KeyEvent.KEYCODE_DPAD_DOWN: y -= distance; break;
            default: return super.onKeyDown(keyCode, event);
        }
        clamp();
        if (oldX == x && oldY == y) return super.onKeyDown(keyCode, event);
        invalidate();
        return true;
    }

    @Override public boolean performClick() { return super.performClick(); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (page == null) return;
        float width = frameWidth();
        float height = frameHeight();
        float left = (getWidth() - width) / 2 + x;
        float top = (getHeight() - height) / 2 + y;
        bounds.set(left, top, left + width, top + height);
        canvas.drawBitmap(page, null, bounds, paint);
    }

    @Override protected void onSizeChanged(int w, int h, int oldWidth, int oldHeight) {
        super.onSizeChanged(w, h, oldWidth, oldHeight);
        clamp();
    }

    void display(Bitmap bitmap, boolean reset) {
        page = bitmap;
        if (reset) {
            zoom = MIN_ZOOM;
            x = 0;
            y = 0;
        }
        clamp();
        invalidate();
    }

    void changeZoom(float factor) {
        scale(factor, getWidth() / 2f, getHeight() / 2f);
        zoomSettled.run();
    }

    int requestedWidth() {
        return Math.min(LotteryPdfRenderSpec.MAX_EDGE, Math.max(360, Math.round(getWidth() * zoom)));
    }

    private void scale(float factor, float focusX, float focusY) {
        if (page == null || !Float.isFinite(factor) || factor <= 0) return;
        float next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
        float relative = next / zoom;
        float centerX = focusX - getWidth() / 2f;
        float centerY = focusY - getHeight() / 2f;
        x = centerX + (x - centerX) * relative;
        y = centerY + (y - centerY) * relative;
        zoom = next;
        clamp();
        invalidate();
    }

    private float fit() {
        if (page == null) return 0;
        return Math.min((float) getWidth() / page.getWidth(), (float) getHeight() / page.getHeight()) * zoom;
    }

    private float frameWidth() { return page == null ? 0 : page.getWidth() * fit(); }
    private float frameHeight() { return page == null ? 0 : page.getHeight() * fit(); }

    private void clamp() {
        float limitX = Math.max(0, (frameWidth() - getWidth()) / 2f);
        float limitY = Math.max(0, (frameHeight() - getHeight()) / 2f);
        x = Math.max(-limitX, Math.min(limitX, x));
        y = Math.max(-limitY, Math.min(limitY, y));
    }
}
