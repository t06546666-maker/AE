# Android booking notification sound

Release 141 / 1.2.14 adds the native `ae_booking_alerts_v1` notification channel with the bundled `raw/ae_booking_alert.wav` chime. Merchant new-booking and customer-cancellation pushes select it. Other push types retain the existing AE Notifications channel. It does not change customer or merchant screen layouts.

Android renders background notifications from the existing FCM notification payload, so the new chime does not need the WebView or foreground speech engine. The new channel is created once at application launch and preserves subsequent user sound/importance choices. Open the updated app once after installation before testing a locked-screen booking.

The backend notification change must also be deployed. Earlier app versions do not have this channel/resource and Firebase falls back to their existing default notification channel. Installing the new Android app is necessary for the dedicated chime. This change adds a chime, not background text-to-speech.

Verify on a physical phone: install updated build, launch/sign in, close to background, lock the screen, create a booking from another device, and confirm the notification and chime. Repeat with customer cancellation. Sound still obeys notification volume, user channel settings and Do Not Disturb; no bypass is requested. Force-stop and powered-off phones cannot be treated as ordinary background delivery.
