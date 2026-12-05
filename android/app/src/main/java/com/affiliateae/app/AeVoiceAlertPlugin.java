package com.affiliateae.app;

import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

@CapacitorPlugin(name = "AeVoiceAlert")
public class AeVoiceAlertPlugin extends Plugin implements TextToSpeech.OnInitListener {
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingText = null;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        super.load();
        mainHandler.post(() -> {
            if (tts == null) {
                tts = new TextToSpeech(getContext().getApplicationContext(), this);
            }
        });
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            int langResult = tts.setLanguage(new Locale("en", "IN"));
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US);
            }
            tts.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
            tts.setSpeechRate(0.98f);
            ttsReady = true;
            if (pendingText != null && !pendingText.isEmpty()) {
                String queued = pendingText;
                pendingText = null;
                speakNow(queued);
            }
        }
    }

    private void playChime() {
        try {
            ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90);
            tg.startTone(ToneGenerator.TONE_PROP_BEEP2, 260);
            mainHandler.postDelayed(() -> {
                try { tg.release(); } catch (Exception ignored) {}
            }, 400);
        } catch (Exception ignored) {}
    }

    private void speakNow(String text) {
        if (tts != null && ttsReady) {
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "ae-alert-" + System.currentTimeMillis());
        } else {
            pendingText = text;
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "").trim();
        boolean chime = call.getBoolean("chime", true);
        if (text.isEmpty()) {
            call.reject("Text required");
            return;
        }
        mainHandler.post(() -> {
            if (chime) playChime();
            mainHandler.postDelayed(() -> speakNow(text), chime ? 280 : 0);
            JSObject res = new JSObject();
            res.put("spoken", true);
            call.resolve(res);
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
            ttsReady = false;
        }
        super.handleOnDestroy();
    }
}
