package com.orbisaideveloper.khata;

import org.junit.Test;
import static org.junit.Assert.*;

public final class PlayUpdatePolicyTest {
    @Test public void onlyOrdinaryNonDebuggableAppCanOfferPlayUpdate() {
        assertTrue(PlayUpdatePolicy.eligible("com.orbisaideveloper.khata", false));
        assertFalse(PlayUpdatePolicy.eligible("com.orbisaideveloper.khata", true));
        assertFalse(PlayUpdatePolicy.eligible("com.orbisaideveloper.khata.tablettest", false));
        assertFalse(PlayUpdatePolicy.eligible("com.orbisaideveloper.khata.tablettest", true));
        assertFalse(PlayUpdatePolicy.eligible(null, false));
    }
}
