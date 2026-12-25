package com.orbisaideveloper.khata;

import org.junit.Test;

public final class PlayUpdatePolicyTest {
    @Test public void onlyOrdinaryNonDebuggableAppCanOfferPlayUpdate() {
        PlayUpdatePolicyHostChecks.distribution();
    }

    @Test public void foregroundAndGenerationRejectStaleResults() {
        PlayUpdatePolicyHostChecks.foregroundGeneration();
    }

    @Test public void offerDeferralAndVersionChange() {
        PlayUpdatePolicyHostChecks.offerDeferralAndVersion();
    }

    @Test public void downloadedDeferralAndInstallLock() {
        PlayUpdatePolicyHostChecks.downloadedDeferralAndInstallLock();
    }

    @Test public void failedStartOrInstallRecovers() {
        PlayUpdatePolicyHostChecks.failedStartOrInstallRecovers();
    }
}
