package com.orbisaideveloper.khata;

/** Distribution eligibility and in-process prompt timing; no store or ledger side effects. */
final class PlayUpdatePolicy {
    static final long REMINDER_DELAY_MS = 3_600_000;
    private int offeredVersion;
    private boolean foreground;
    private long offerAgainAt;
    private long installAgainAt;
    private boolean installRequested;
    private int resumeGeneration;

    static boolean eligible(String packageName, boolean debuggable) {
        return !debuggable && "com.orbisaideveloper.khata".equals(packageName);
    }

    int resume() {
        foreground = true;
        return ++resumeGeneration;
    }

    void pause() {
        foreground = false;
    }

    boolean foreground() {
        return foreground;
    }

    boolean current(int generation) {
        return foreground && generation == resumeGeneration;
    }

    boolean canOffer(int version, long now) {
        return foreground && !installRequested && (version != offeredVersion || now >= offerAgainAt);
    }

    void offered(int version, long now) {
        offeredVersion = version;
        offerAgainAt = now + REMINDER_DELAY_MS;
    }

    boolean canInstall(long now) {
        return foreground && !installRequested && now >= installAgainAt;
    }

    void deferInstall(long now) {
        installAgainAt = now + REMINDER_DELAY_MS;
    }

    void requestInstall() {
        installRequested = true;
    }

    void installFailed() {
        installRequested = false;
        // A failed download/start/install may be offered on the next foreground check.
        offerAgainAt = 0;
        installAgainAt = 0;
    }
}
