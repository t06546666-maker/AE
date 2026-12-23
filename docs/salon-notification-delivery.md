Salon booking notification delivery
===================================

Booking creation and customer cancellation now register merchant pushes and
customer WhatsApp confirmation tasks with the existing server background runner
(Vercel waitUntil). Merchant status-change customer pushes use the same runner.
No client UI or Android build change is required.

ae_salon_booking_deliveries stores a reserved, then accepted / failed /
unconfirmed / skipped outcome per booking, event, channel, date and start time.
Reservation happens before contacting a provider. Existing reservations are
never automatically resent, including uncertain outcomes. Genuine reschedules
have their own event. Merchant records include FCM acceptance / disabled /
missing-token / failure counts; acceptance does not prove phone display or sound.

Only salon confirmation, rejection and reschedule templates use a timeout of
at least 30 seconds, capped at 45 seconds. Other WhatsApp flows retain their
existing timeout. Unanswered requests stay queued with AE_DELIVERY_UNCONFIRMED,
rather than being falsely reported as definitely failed. They are not retried.
A missing Meta message ID is also unconfirmed.

Booking sends include an opaque log UUID. A verified Meta status callback can
match that UUID, exact recipient and configured salon template even when the
HTTP response was lost. It attaches the Meta message ID and updates the normal
whatsapp_messages delivery record. An early delivered/read status is not replaced
by a later HTTP sent response or timeout. Provider restrictions remain explicit
failures and are never bypassed.

Historical timed-out confirmations predate the callback tag and cannot be
retroactively reconciled without provider evidence. Do not resend an expired
appointment or an ambiguous old message automatically. A new controlled booking
is required to verify actual phone display, sound and WhatsApp delivery live.

Checks:
  node tests/salon-notification-delivery.cjs
  node tests/salon-whatsapp-status-callback.cjs
  node tests/salon-bookings.cjs
  node tests/salon-stylist-conflicts.cjs
  node tests/booking-push-channel.cjs
  node tests/whatsapp-onboarding-log-compatibility.cjs
