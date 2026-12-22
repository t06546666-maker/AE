# Customer WhatsApp preferences

`customers.whatsapp_enabled` defaults to false. That value alone is not evidence of an explicit opt-out. `whatsapp_opt_in_at` is the existing consent record used by merchant offer campaigns.

The backend now resolves customer messaging status as follows:

1. The newest explicit customer/phone preference in `ae_customer_whatsapp_preferences` wins. An explicit opt-out blocks sending even if historical onboarding consent exists. Tied timestamps resolve to opt-out.
2. Without an explicit preference, a valid `whatsapp_opt_in_at` allows messaging.
3. Existing `whatsapp_enabled=true` remains compatible as a legacy enabled preference.
4. Otherwise status is `not_recorded` with source `default_off`, not `opted_out`.

The authenticated customer preference endpoint accepts booleans only and records timestamped events in `ae_whatsapp_preference_events`. Explicit opt-in refreshes the existing opt-in timestamp. Incoming exact STOP/unsubscribe commands record a phone-level opt-out that also protects duplicate customer records. Historical or replayed commands cannot overwrite a later explicit choice.

Admin guide and account-update previews return the resolved status and use the same eligibility check when sending. The shared offer/announcement sender checks consent again immediately before contacting Meta and fails closed if the preference store is unavailable. This release does not change customer/merchant screens, turn on daily reminder settings, or bulk-edit legacy preferences. Existing daily schedule/audience conditions remain unchanged.

The video v4 catch-up campaign uses a fixed allowlist of the 1,644 default-OFF customers with recorded opt-in. It reuses the original campaign identity and delivery ledger, checks prior message logs, and never retries any previously attempted phone, including previously failed or ambiguous attempts. Recipients with an explicit opt-out or recorded STOP are excluded.

Verify with `node tests/customer-whatsapp-preferences.cjs`, `node tests/admin-customer-guide.cjs`, and `node --check server.js`.
