package com.orbisaideveloper.khata;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public final class LotteryPdfRenderSpecTest {
    @Test public void fitsEntirePortraitAndLandscapePages() {
        LotteryPdfRenderSpec portrait = LotteryPdfRenderSpec.fit(600, 800, 1080);
        assertEquals(1080, portrait.width);
        assertEquals(1440, portrait.height);
        LotteryPdfRenderSpec landscape = LotteryPdfRenderSpec.fit(800, 600, 1080);
        assertEquals(1080, landscape.width);
        assertEquals(810, landscape.height);
    }

    @Test public void largeAndNarrowPagesStayWithinBothCaps() {
        LotteryPdfRenderSpec square = LotteryPdfRenderSpec.fit(10000, 10000, 2500);
        assertTrue((long) square.width * square.height <= LotteryPdfRenderSpec.MAX_PIXELS);
        LotteryPdfRenderSpec tall = LotteryPdfRenderSpec.fit(2, 20000, 2500);
        assertEquals(1, tall.width);
        assertEquals(LotteryPdfRenderSpec.MAX_EDGE, tall.height);
    }

    @Test(expected = IllegalArgumentException.class)
    public void pathologicalPageDimensionsFailClosed() {
        LotteryPdfRenderSpec.fit(22000, 500, 1024);
    }

    @Test public void rejectsWrongSizesOverlargeFramesAndOverflowShapedMetadata() {
        assertTrue(LotteryPdfRenderSpec.validFrame(1000, 2000, 8_000_000));
        assertFalse(LotteryPdfRenderSpec.validFrame(1000, 2000, 7_999_999));
        assertFalse(LotteryPdfRenderSpec.validFrame(2000, 2000, 16_000_000));
        assertFalse(LotteryPdfRenderSpec.validFrame(Integer.MAX_VALUE, Integer.MAX_VALUE, 0));
        assertFalse(LotteryPdfRenderSpec.validFrame(0, 100, 0));
    }
}
