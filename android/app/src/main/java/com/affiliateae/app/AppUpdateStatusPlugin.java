package com.affiliateae.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AppUpdateStatus")
public class AppUpdateStatusPlugin extends Plugin {
    private static final String KEY = "acknowledged_build";
    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("ae_app_update_notice", Context.MODE_PRIVATE);
    }
    @SuppressWarnings("deprecation")
    private long build(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }
    @PluginMethod
    public void getPendingUpdate(PluginCall call) {
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long currentBuild = build(info);
            JSObject result = new JSObject();
            result.put("pending", AppUpdateState.shouldNotify(info.firstInstallTime, info.lastUpdateTime,
                currentBuild, preferences().getLong(KEY, 0)));
            result.put("build", Long.toString(currentBuild));
            call.resolve(result);
        } catch (Exception error) { call.reject("Could not read app update status."); }
    }
    @PluginMethod
    public void acknowledgeUpdate(PluginCall call) {
        try {
            long requestedBuild = Long.parseLong(call.getString("build", ""));
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            synchronized (AppUpdateStatusPlugin.class) {
                SharedPreferences saved = preferences();
                long next = AppUpdateState.acknowledge(build(info), requestedBuild, saved.getLong(KEY, 0));
                if (!saved.edit().putLong(KEY, next).commit()) throw new IllegalStateException("Storage unavailable");
            }
            call.resolve();
        } catch (Exception error) { call.reject("Could not acknowledge this installed update."); }
    }
}
