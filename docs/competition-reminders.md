# Approved competition poster reminders

Campaign: `competition-2026-day04-23` in Firestore `ae_competition_reminder_campaigns`.

- Day 4: 21 December 2026, explicit immediate send after preview approval.
- Days 5–23: 22 December 2026 through 9 January 2027, one matching poster per India-time day.
- Audience: authenticated merchant profiles from Supabase, plus enabled counter-staff accounts from Firestore. Customer and field-manager collections are never read or targeted.
- The scheduler waits for that date's `ae_merchant_daily_reminder_runs/{date}-morning` to be completed, then waits at least another 300 seconds. It checks each minute, so dispatch begins within the next minute after eligibility. A missing morning run delays the competition reminder rather than sending it ahead of the greeting.
- Merchants receive a persistent bell-inbox item and the poster announcement. Registered and opted-in merchants/counter staff also receive the image FCM push. Phone settings, missing registrations and FCM failures can prevent device delivery.
- Counter-staff pushes open `/counter?viewImage=...`; merchant pushes open `/dashboard?viewImage=...`. Existing Android poster handling is reused. No new AAB or other UI change.
- Each day has a transactional ten-minute processing lease and per-device reservation before sending. Concurrent ticks, repeated runs and shared device tokens cannot send a duplicate. Ambiguous delivery failures are logged, never automatically re-sent.
- Admin notification history records the audience and FCM acceptance counts. FCM acceptance does not prove that a person saw the notification.
- Disable the campaign with `enabled: false` to pause. The function and backend both stop sending outside the approved dates. No WhatsApp messages are sent.

Verification: `node tests/competition-reminders.cjs`, syntax checks, Day 4 receipt, live deployment and Firebase scheduled-function inspection. The test sends no real notifications.
