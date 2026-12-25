package com.affiliateae.app;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.core.graphics.Insets;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.installations.FirebaseInstallations;
import com.google.firebase.installations.InstallationTokenResult;
import com.google.android.gms.tasks.Task;
import java.util.Map;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpiAppsPlugin.class);
        registerPlugin(AppUpdateStatusPlugin.class);
        registerPlugin(AeVoiceAlertPlugin.class);
        super.onCreate(savedInstanceState);

        // Ensure high-priority notification channel exists natively on Android 8.0+ (Oreo+) immediately on app launch
        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                android.app.NotificationManager notificationManager = getSystemService(android.app.NotificationManager.class);
                // A separate booking category gives locked/background delivery a
                // native chime without relying on the WebView or speech engine.
                if (notificationManager != null && notificationManager.getNotificationChannel("ae_booking_alerts_v1") == null) {
                    android.app.NotificationChannel bookings = new android.app.NotificationChannel(
                        "ae_booking_alerts_v1", "Salon booking alerts", android.app.NotificationManager.IMPORTANCE_HIGH);
                    bookings.setDescription("New salon bookings and customer cancellations");
                    bookings.enableVibration(true);
                    bookings.setVibrationPattern(new long[]{0, 200, 100, 200});
                    bookings.setSound(android.net.Uri.parse("android.resource://" + getPackageName() + "/raw/ae_booking_alert"),
                        new android.media.AudioAttributes.Builder()
                            .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION)
                            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
                    bookings.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);
                    notificationManager.createNotificationChannel(bookings);
                }
                if (notificationManager != null && notificationManager.getNotificationChannel("ae_notifications") == null) {
                    android.app.NotificationChannel channel = new android.app.NotificationChannel(
                        "ae_notifications",
                        "AE Notifications",
                        android.app.NotificationManager.IMPORTANCE_HIGH
                    );
                    channel.setDescription("Notifications for AE rewards, orders, and payments");
                    channel.enableLights(true);
                    channel.enableVibration(true);
                    notificationManager.createNotificationChannel(channel);
                    Log.i("MainActivity", "Native AE Notifications channel created successfully");
                }
            }
        } catch (Exception e) {
            Log.e("MainActivity", "Error creating native notification channel", e);
        }

        // Prevent Android system navigation bar (Back/Home/Recents buttons) from overlaying bottom checkout buttons & nav bars
        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                getWindow().setNavigationBarColor(android.graphics.Color.WHITE);
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightNavigationBars(true);
                }
            }
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, insets) -> {
                    Insets navInsets = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
                    view.setPadding(0, 0, 0, navInsets.bottom);
                    return insets;
                });
                ViewCompat.requestApplyInsets(contentView);
            }
        } catch (Exception e) {
            Log.e("MainActivity", "Error setting navigation bar insets", e);
        }
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
        final Task<String> installationId = FirebaseInstallations.getInstance().getId();
        final Task<InstallationTokenResult> installationAuth = FirebaseInstallations.getInstance().getToken(false);
        traceTask("Installation ID", installationId);
        traceTask("Installation auth", installationAuth);
        Log.i("AEPushTrace", "Requesting native FCM token (token value never logged)");
        final com.google.android.gms.tasks.Task<String> task = FirebaseMessaging.getInstance().getToken();
        task.addOnCompleteListener(result -> {
            if (result.isSuccessful()) Log.i("AEPushTrace", "FCM token generated successfully");
            else Log.e("AEPushTrace", "FCM token request failed", result.getException());
        });
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            Log.i("AEPushTrace", "FCM complete after 30s: " + task.isComplete());
            Log.i("AEPushTrace", "Installation ID complete after 30s: " + installationId.isComplete());
            Log.i("AEPushTrace", "Installation auth complete after 30s: " + installationAuth.isComplete());
            if (task.isComplete()) return;
            for (Map.Entry<Thread, StackTraceElement[]> entry : Thread.getAllStackTraces().entrySet()) {
                String name = entry.getKey().getName();
                boolean relevant = name.toLowerCase().contains("firebase");
                for (StackTraceElement frame : entry.getValue()) {
                    if (frame.getClassName().contains("com.google.firebase")) relevant = true;
                }
                if (!relevant) continue;
                Log.i("AEPushTrace", name + " state=" + entry.getKey().getState());
                for (StackTraceElement frame : entry.getValue()) Log.i("AEPushTrace", "  " + frame);
            }
        }, 30000);
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            Log.i("AEPushTrace", "90s status: installationId=" + installationId.isComplete()
                + ", installationAuth=" + installationAuth.isComplete() + ", messaging=" + task.isComplete());
        }, 90000);
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    private void traceTask(String label, Task<?> task) {
        task.addOnCompleteListener(result -> {
            if (result.isSuccessful()) Log.i("AEPushTrace", label + " succeeded (value withheld)");
            else Log.e("AEPushTrace", label + " failed", result.getException());
        });
    }
}
