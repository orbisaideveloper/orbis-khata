package com.orbisaideveloper.khata;

/** Bound the memory from both sides of the PDF renderer IPC boundary. */
final class LotteryPdfRenderSpec {
    static final int MAX_EDGE = 2600;
    static final int MAX_PIXELS = 2_500_000;
    static final int MAX_PAGES = 256;
    static final int MAX_SOURCE_EDGE = 20_000;
    static final int BYTES_PER_PIXEL = 4;
    static final int MAX_BYTES = MAX_PIXELS * BYTES_PER_PIXEL;
    final int width;
    final int height;

    private LotteryPdfRenderSpec(int width, int height) {
        this.width = width;
        this.height = height;
    }

    static LotteryPdfRenderSpec fit(int sourceWidth, int sourceHeight, int requestedWidth) {
        if (sourceWidth < 1 || sourceHeight < 1 || sourceWidth > MAX_SOURCE_EDGE
                || sourceHeight > MAX_SOURCE_EDGE || requestedWidth < 1 || requestedWidth > MAX_EDGE) {
            throw new IllegalArgumentException("Invalid PDF page geometry");
        }
        double edgeScale = (double) MAX_EDGE / Math.max(sourceWidth, sourceHeight);
        double areaScale = Math.sqrt((double) MAX_PIXELS / ((long) sourceWidth * sourceHeight));
        double scale = Math.min((double) requestedWidth / sourceWidth, Math.min(edgeScale, areaScale));
        int width = Math.max(1, (int) (scale * sourceWidth));
        int height = Math.max(1, (int) (scale * sourceHeight));
        if (!validFrame(width, height, (long) width * height * BYTES_PER_PIXEL)) {
            throw new IllegalArgumentException("Invalid PDF render geometry");
        }
        return new LotteryPdfRenderSpec(width, height);
    }

    static boolean validFrame(int width, int height, long bytes) {
        return width > 0 && height > 0 && width <= MAX_EDGE && height <= MAX_EDGE
                && bytes <= MAX_BYTES && bytes == (long) width * height * BYTES_PER_PIXEL;
    }
}
