package com.orbisaideveloper.khata;

/** Shared native JUnit checks and a plain javac entry point for SDK-free development. */
final class PlayUpdatePolicyHostChecks {
    private static final long TIME = 20_000;
    private static final long HOUR = 3_600_000;

    private static void check(boolean condition, String meaning) {
        if (!condition) throw new AssertionError(meaning);
    }

    static void distribution() {
        check(PlayUpdatePolicy.eligible("com.orbisaideveloper.khata", false), "ordinary release");
        check(!PlayUpdatePolicy.eligible("com.orbisaideveloper.khata", true), "ordinary debug excluded");
        check(!PlayUpdatePolicy.eligible("com.orbisaideveloper.khata.tablettest", false), "QA excluded");
        check(!PlayUpdatePolicy.eligible("com.orbisaideveloper.khata.tablettest", true), "QA debug excluded");
        check(!PlayUpdatePolicy.eligible(null, false), "missing package excluded");
    }

    static void foregroundGeneration() {
        PlayUpdatePolicy policy = new PlayUpdatePolicy();
        int first = policy.resume();
        check(policy.current(first), "first current result");
        policy.pause();
        check(!policy.current(first), "background result ignored");
        check(!policy.canOffer(37, TIME) && !policy.canInstall(TIME), "background cannot prompt");
        int next = policy.resume();
        check(policy.current(next), "new current result");
        check(!policy.current(first), "stale previous result ignored");
    }

    static void offerDeferralAndVersion() {
        PlayUpdatePolicy policy = new PlayUpdatePolicy();
        policy.resume();
        check(policy.canOffer(37, TIME), "new version offered");
        policy.offered(37, TIME);
        check(!policy.canOffer(37, TIME + HOUR - 1), "same version waits a full hour");
        policy.pause();
        policy.resume();
        check(!policy.canOffer(37, TIME + 1), "reopening same process preserves delay");
        check(policy.canOffer(38, TIME + 1), "higher offer not blocked by previous version");
        check(policy.canOffer(37, TIME + HOUR), "offer at one-hour boundary");
    }

    static void downloadedDeferralAndInstallLock() {
        PlayUpdatePolicy policy = new PlayUpdatePolicy();
        policy.resume();
        check(policy.canInstall(TIME), "downloaded can prompt");
        policy.deferInstall(TIME);
        policy.pause();
        policy.resume();
        check(!policy.canInstall(TIME + HOUR - 1), "Later continues one-hour deferral");
        check(policy.canInstall(TIME + HOUR), "Install at one-hour boundary");
        policy.requestInstall();
        check(!policy.canInstall(TIME + 2 * HOUR), "no duplicate installation request");
        check(!policy.canOffer(38, TIME + 2 * HOUR), "no competing offer during install");
    }

    static void failedStartOrInstallRecovers() {
        PlayUpdatePolicy policy = new PlayUpdatePolicy();
        policy.resume();
        policy.offered(37, TIME);
        policy.installFailed();
        check(policy.canOffer(37, TIME + 1), "failed start permits next foreground retry");
        policy.requestInstall();
        policy.pause();
        policy.installFailed();
        check(!policy.canInstall(TIME + 1), "background failure never opens a dialog");
        policy.resume();
        check(policy.canInstall(TIME + 1), "failure clears committed install request lock");
    }

    public static void main(String[] args) {
        distribution();
        foregroundGeneration();
        offerDeferralAndVersion();
        downloadedDeferralAndInstallLock();
        failedStartOrInstallRecovers();
        System.out.println("PlayUpdatePolicyHostChecks: 5/5 groups PASS");
    }
}
