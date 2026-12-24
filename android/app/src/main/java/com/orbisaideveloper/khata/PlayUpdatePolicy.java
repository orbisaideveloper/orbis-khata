package com.orbisaideveloper.khata;

/** Play update UI belongs to the ordinary non-debuggable distribution only. */
final class PlayUpdatePolicy {
    private PlayUpdatePolicy() {}
    static boolean eligible(String packageName, boolean debuggable) {
        return !debuggable && "com.orbisaideveloper.khata".equals(packageName);
    }
}
