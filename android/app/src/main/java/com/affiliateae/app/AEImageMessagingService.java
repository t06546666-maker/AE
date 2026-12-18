package com.affiliateae.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/** Capacitor's foreground notification builder does not download rich images. */
public class AEImageMessagingService extends MessagingService {
    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        RemoteMessage.Notification notification = message.getNotification();
        if (notification == null || notification.getImageUrl() == null) {
            super.onMessageReceived(message);
            return;
        }
        // Background notifications are handled by Firebase before this callback.
        // This branch handles foreground rich notifications without a duplicate text alert.
        String channel = notification.getChannelId();
        if (channel == null || channel.isEmpty()) channel = "ae_notifications";
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(channel) == null) {
            manager.createNotificationChannel(new NotificationChannel(channel, "AE Notifications", NotificationManager.IMPORTANCE_HIGH));
        }
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        for (Map.Entry<String, String> entry : message.getData().entrySet()) intent.putExtra(entry.getKey(), entry.getValue());
        String messageId = message.getMessageId();
        if (messageId == null) messageId = String.valueOf(System.currentTimeMillis());
        intent.putExtra("google.message_id", messageId);
        int id = messageId.hashCode();
        PendingIntent tap = PendingIntent.getActivity(this, id, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channel)
            .setSmallIcon(getApplicationInfo().icon).setContentTitle(notification.getTitle())
            .setContentText(notification.getBody()).setStyle(new NotificationCompat.BigTextStyle().bigText(notification.getBody()))
            .setAutoCancel(true).setOngoing(false).setContentIntent(tap).setPriority(NotificationCompat.PRIORITY_HIGH);
        try {
            Bitmap image = download(notification.getImageUrl().toString());
            if (image != null) builder.setStyle(new NotificationCompat.BigPictureStyle().bigPicture(image).setSummaryText(notification.getBody()));
        } catch (Exception ignored) { /* Keep the readable text notification if image loading fails. */ }
        manager.notify("AE-image", id, builder.build());
    }
    private Bitmap download(String address) throws Exception {
        URL url = new URL(address);
        if (!"https".equals(url.getProtocol())) return null;
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(2000); connection.setReadTimeout(3000);
        try {
            if (connection.getResponseCode() != 200) return null;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192]; int count, total = 0;
                while ((count = input.read(buffer)) != -1) { total += count; if (total > 1048576) return null; output.write(buffer, 0, count); }
                byte[] bytes = output.toByteArray();
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            }
        } finally { connection.disconnect(); }
    }
}
