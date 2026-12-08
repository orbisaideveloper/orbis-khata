package com.orbisaideveloper.khata;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LotteryPdfRequestTest {
    private static final String DATE = "2026-11-21";

    @Test public void permitsOnlyKnownSambadResultFilenamesForEachSlot() {
        for (String slot : new String[]{"1pm", "6pm", "8pm"}) {
            String url = "https://sambad.com/api-files/lottery-sambad-" + slot + "-21-11-2026-aZ01.pdf";
            var draw = LotteryPdfRequest.from(DATE, slot, "sambad", url);
            assertEquals("orbis-result-" + DATE + "-" + slot + ".pdf", draw.filename);
            assertEquals(url, draw.uri.toASCIIString());
            assertEquals(url, draw.redirect(draw.uri, draw.uri.getRawPath()).toString());
        }
    }

    @Test public void rejectsWrongDrawWrongHostAndAmbiguousNetworkTargets() {
        String path = "/api-files/lottery-sambad-8pm-21-11-2026-new.pdf";
        String good = "https://sambad.com" + path;
        for (String value : new String[]{"https://sambad.com.evil.invalid" + path,
            "https://x.sambad.com" + path, "https://user@sambad.com" + path,
            "https://sambad.com:443" + path, "http://sambad.com" + path,
            good + "?different=1", good + "#fragment", good.replace("21-11", "20-11"),
            good.replace("8pm", "6pm"), good.replace("new", "%2Fnew"),
            good.replace("/api-files/", "/api-files/../api-files/")}) {
            assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "8pm", "sambad", value));
        }
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from("2026-02-29", "8pm", "sambad", good));
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "11pm", "sambad", good));
        var draw = LotteryPdfRequest.from(DATE, "8pm", "sambad", good);
        assertThrows(IllegalArgumentException.class, () -> draw.redirect(draw.uri, "//guest.invalid" + path));
    }

    @Test public void gazetteSourcesUseTheirActualContractsAndAreNotSubstituted() {
        String morning = "https://nagalandlotteries.com/old_results/MN211126.PDF";
        String evening = "https://nagalandlotteries.com/old_results/EN211126.PDF";
        assertEquals(morning, LotteryPdfRequest.from(DATE, "1pm", "gazette", morning).uri.toString());
        assertEquals(evening, LotteryPdfRequest.from(DATE, "8pm", "gazette", evening).uri.toString());
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "8pm", "gazette", morning));
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "6pm", "gazette", morning));
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "1pm", "sambad", morning));
        var sikkim = LotteryPdfRequest.from(DATE, "6pm", "sikkim-gazette", null);
        assertEquals("https://www.sikkimlotteries.com/old_result.php", sikkim.uri.toString());
        assertEquals("deardbpdf=21%2F11%2F2026&deardb_pdf_btn=Download", sikkim.postBody);
        assertEquals("orbis-gazette-" + DATE + "-6pm.pdf", sikkim.filename);
        assertTrue(sikkim.expectedAttachment("attachment; filename=\"DN211126.PDF\""));
        assertTrue(sikkim.expectedAttachment("attachment; filename=DN211126.PDF"));
        assertFalse(sikkim.expectedAttachment("attachment; filename=DN211025.PDF"));
        assertFalse(sikkim.expectedAttachment("attachment; filename=DN211126.PDF; filename=DN201126.PDF"));
        assertFalse(sikkim.expectedAttachment(null));
        assertThrows(IllegalArgumentException.class, () -> sikkim.redirect(sikkim.uri, "/old_result.php"));
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "6pm", "sikkim-gazette", morning));
        assertThrows(IllegalArgumentException.class, () -> LotteryPdfRequest.from(DATE, "1pm", "sikkim-gazette", null));
    }
}
