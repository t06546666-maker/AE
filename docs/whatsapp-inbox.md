# AE WhatsApp Inbox — Meta Configuration & Operations Guide

## 1. Webhook Callback URL
Use the existing AE webhook endpoint (do **not** register, migrate, or deregister your existing WhatsApp number):

- **Callback URL**: `https://www.affiliateae.co.in/api/webhooks/whatsapp`
- **Verify Token**: Must match `WA_VERIFY_TOKEN` on your backend server
- **Webhook verification (GET)**: Validates `hub.mode=subscribe` and `hub.verify_token` using timing-safe comparison and echoes `hub.challenge`.
- **Webhook events (POST)**: Validates `X-Hub-Signature-256` HMAC-SHA256 against raw request body using `WA_APP_SECRET`.

## 2. Meta App Dashboard Subscriptions
In **Meta for Developers → Your App → WhatsApp → Configuration → Webhook**:
1. Confirm the Callback URL is `https://www.affiliateae.co.in/api/webhooks/whatsapp`.
2. Confirm the Verify Token matches `WA_VERIFY_TOKEN`.
3. Under **Webhook fields**, subscribe to:
   - `messages` (delivers both incoming customer messages and outgoing message status updates: `sent`, `delivered`, `read`, `failed`).

## 3. Environment Variables (Backend Only)
Never place any Meta tokens or app secrets in `VITE_*` frontend variables.

| Variable | Required | Description |
| --- | --- | --- |
| `WA_TOKEN` | Yes (existing) | Permanent System User access token for Meta WhatsApp Cloud API |
| `WA_PHONE_ID` | Yes (existing) | Existing registered WhatsApp Business Phone Number ID |
| `WA_VERIFY_TOKEN` | Yes (existing) | Secret token used to verify Meta webhook GET challenges |
| `WA_APP_SECRET` | Yes (existing) | Meta App Secret used to validate `X-Hub-Signature-256` |
| `WA_API_VERSION` | Optional (existing) | Defaults to `v23.0` |
| `WA_TEMPLATE_LANGUAGE` | Optional (existing) | Defaults to `en` |
| `WA_REQUEST_TIMEOUT_MS` | Optional (existing) | Defaults to `8000` |
| `WA_BUSINESS_ACCOUNT_ID` | Optional (new) | WhatsApp Business Account (WABA) ID to sync live `APPROVED` templates from Meta (falls back cleanly to AE's configured approved templates when unset) |

## 4. Firestore Security Rules
Merge the rules in `firestore.whatsapp-inbox.rules` into your project's Firestore rules so direct client reads of `ae_wa_conversations`, `messages`, and `ae_wa_message_index` are restricted to Firebase-authenticated admins, and all writes remain server-only via Firebase Admin SDK.

## 5. Compatibility & Safety
- Existing AE WhatsApp automations (`sendWhatsAppTemplate`, `sendWhatsAppText`, `sendWhatsAppInteractive`, merchant notifications, booking reminders, PUC reminders, OTP, and `handleIncomingCustomerWhatsApp`) remain untouched in behavior.
- Outgoing automated messages are logged non-blockingly into the same Firestore conversation thread so a Firestore hiccup never interrupts automation delivery.
- Non-registered WhatsApp contacts can still be viewed and messaged in the Admin WhatsApp Inbox.
- Meta's 24-hour customer service window is enforced on both backend (`HTTP 409 WINDOW_EXPIRED`) and UI; only approved templates can be sent when the window has expired.
