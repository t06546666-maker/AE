# Salon appointment status messages

Separate English Utility templates submitted to Meta on 14 December 2026:

- `ae_salon_booking_rescheduled_v1` (1352729196959486): customer, salon, new appointment date, new time, services, booking reference.
- `ae_salon_booking_rejected_v1` (2367505357377265): customer, salon, appointment date, time, services, booking reference, rejection reason.

Both were PENDING at submission. Delivery requires Meta approval and a valid messaging payment method. No live customer test messages were sent during implementation.

Server defaults select these names automatically; optional overrides are `WA_SALON_RESCHEDULE_TEMPLATE` and `WA_SALON_REJECT_TEMPLATE`. Existing confirmation template remains unchanged. The existing `salon_confirmation` delivery label keeps compatibility with the database WhatsApp message-type constraint; the template name distinguishes each event in the message log.

Merchant rejection uses the existing cancel action and releases the appointment capacity atomically. New web UI asks for the reason. Older apps without a reason receive the default: The salon is unavailable at the selected time. The reason is saved and returned with the cancelled booking. Only merchant rejection sends this template; customer cancellation is unaffected.

Status changes await the WhatsApp request, return its accepted flag, and remain successful if WhatsApp fails. The web UI explains a WhatsApp rejection without asking staff to repeat an already-applied booking change. Rescheduling continues to enforce stylist conflicts and slot capacity.
