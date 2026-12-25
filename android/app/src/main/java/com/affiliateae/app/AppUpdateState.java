package com.affiliateae.app;

/** Installed-package state only: a web/server update is never an app upgrade. */
public final class AppUpdateState {
    private AppUpdateState() {}
    public static boolean shouldNotify(long firstInstallTime, long lastUpdateTime, long currentBuild, long acknowledgedBuild) {
        return firstInstallTime > 0 && lastUpdateTime > firstInstallTime
            && currentBuild > 0 && acknowledgedBuild >= 0 && currentBuild > acknowledgedBuild;
    }
    public static long acknowledge(long currentBuild, long requestedBuild, long acknowledgedBuild) {
        if (currentBuild <= 0 || requestedBuild != currentBuild) throw new IllegalArgumentException("Installed version changed");
        return Math.max(currentBuild, acknowledgedBuild);
    }
}
