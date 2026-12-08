package com.orbisaideveloper.khata;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Calendar;
import java.util.GregorianCalendar;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Pattern;

/** Narrow public result contract. No arbitrary download URL or credential crosses the bridge. */
final class LotteryPdfRequest {
    private static final String SIKKIM_URL = "https://www.sikkimlotteries.com/old_result.php";
    private static final Pattern DATE = Pattern.compile("20[0-9]{2}-[0-9]{2}-[0-9]{2}");
    private static final Pattern SAMBAD_FILE = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final Pattern SIKKIM_ATTACHMENT = Pattern.compile(
        "(?:^|;)\\s*filename\\s*=\\s*(?:\"([A-Za-z0-9.]+)\"|([A-Za-z0-9.]+))\\s*(?=;|$)",
        Pattern.CASE_INSENSITIVE);

    final String date;
    final String slot;
    final String source;
    final URI uri;
    final String filename;
    final String postBody;
    private final String dmy;
    private final String compact;

    private LotteryPdfRequest(String date, String slot, String source, URI uri) {
        this.date = date;
        this.slot = slot;
        this.source = source;
        this.uri = uri;
        String day = date.substring(8, 10);
        String month = date.substring(5, 7);
        String year = date.substring(0, 4);
        dmy = day + "-" + month + "-" + year;
        compact = day + month + year.substring(2);
        filename = ("sambad".equals(source) ? "orbis-result-" : "orbis-gazette-")
            + date + "-" + slot + ".pdf";
        postBody = "sikkim-gazette".equals(source)
            ? "deardbpdf=" + day + "%2F" + month + "%2F" + year + "&deardb_pdf_btn=Download" : null;
    }

    static LotteryPdfRequest from(String date, String slot, String source, String url) {
        if (!validDate(date) || !isSlot(slot)) throw invalid();
        if ("sikkim-gazette".equals(source)) {
            if (!"6pm".equals(slot) || (url != null && !url.isEmpty())) throw invalid();
            return new LotteryPdfRequest(date, slot, source, URI.create(SIKKIM_URL));
        }
        if (!"sambad".equals(source) && !"gazette".equals(source)) throw invalid();
        LotteryPdfRequest request = new LotteryPdfRequest(date, slot, source, parseUri(url));
        request.validate(request.uri);
        return request;
    }

    URI redirect(URI current, String location) {
        if (postBody != null) throw invalid();
        URI target = current.resolve(parseUri(location));
        validate(target);
        return target;
    }

    boolean expectedAttachment(String contentDisposition) {
        if (postBody == null) return true;
        if (contentDisposition == null || contentDisposition.length() > 512) return false;
        var item = SIKKIM_ATTACHMENT.matcher(contentDisposition);
        if (!item.find()) return false;
        String name = item.group(1) == null ? item.group(2) : item.group(1);
        return ("DN" + compact + ".PDF").equalsIgnoreCase(name) && !item.find();
    }

    String identity() {
        return source + "|" + date + "|" + slot + "|" + uri.toASCIIString();
    }

    private void validate(URI value) {
        String host = value.getHost();
        String path = value.getRawPath();
        if (!"https".equals(value.getScheme()) || host == null || value.getPort() != -1
            || value.getRawUserInfo() != null || value.getRawQuery() != null || value.getRawFragment() != null
            || path == null || value.toASCIIString().length() > 1024) throw invalid();
        host = host.toLowerCase(Locale.ROOT);
        if ("sambad".equals(source)) {
            // Only known origin aliases and date/slot-bearing public PDF filenames.
            if (!"sambad.com".equals(host) && !"www.sambad.com".equals(host)
                && !"lottery.sambad.com".equals(host)) throw invalid();
            String stem = "/api-files/lottery-sambad-" + slot + "-" + dmy + "-";
            if (!path.startsWith(stem) || !path.toLowerCase(Locale.ROOT).endsWith(".pdf")
                || !SAMBAD_FILE.matcher(path.substring(stem.length(), path.length() - 4)).matches()) {
                throw invalid();
            }
        } else {
            // Only the verified current Nagaland GET paths, not a guessed Sikkim GET.
            if (!"nagalandlotteries.com".equals(host)) throw invalid();
            String prefix = "1pm".equals(slot) ? "MN" : "EN";
            if ("6pm".equals(slot) || !("/old_results/" + prefix + compact + ".PDF").equalsIgnoreCase(path)) {
                throw invalid();
            }
        }
    }

    private static URI parseUri(String value) {
        if (value == null || value.isEmpty() || value.length() > 1024) throw invalid();
        try {
            return new URI(value);
        } catch (URISyntaxException cause) {
            throw invalid();
        }
    }

    private static boolean validDate(String value) {
        if (value == null || !DATE.matcher(value).matches()) return false;
        Calendar date = new GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT);
        date.clear();
        date.setLenient(false);
        int y = Integer.parseInt(value.substring(0, 4));
        int m = Integer.parseInt(value.substring(5, 7));
        int d = Integer.parseInt(value.substring(8, 10));
        date.set(y, m - 1, d);
        try {
            date.getTimeInMillis();
            return true;
        } catch (IllegalArgumentException cause) {
            return false;
        }
    }

    private static boolean isSlot(String slot) {
        return "1pm".equals(slot) || "6pm".equals(slot) || "8pm".equals(slot);
    }

    private static IllegalArgumentException invalid() {
        return new IllegalArgumentException("LOTTERY_PDF_SOURCE_INVALID");
    }
}
