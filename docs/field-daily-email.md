# Daily field visit emails

Recipient: sharon@affiliateinnovations.co.in (fixed server-side, explicitly requested). Sender: info@affiliateinnovations.co.in through the existing Titan setup, or the existing Resend client only when that sender is configured. No new credentials are stored here.

The existing authenticated POST /api/field/sessions/end queues the logged-out manager's India-date report before replying. Vercel waitUntil performs the email work after the response. No app update is required for this trigger in versions already calling this endpoint. Closing/killing the app or offline sign-out is not a server logout and cannot guarantee a report.

Excel contains Daily Summary, Shop Visits, Merchant Check-ins and Report Notes. Shop Visits contains every saved record for the actual visit date, including first/repeat classification, route snapshots, phone, flags, follow-up and comments. Legacy first/repeat data is not inferred. Registered-merchant check-ins are paginated independently and reported separately, without combining the two sources into a unique-shop total. Coordinates, photographs, points and payment details are not emailed.

The queue is ae_field_daily_visit_reports, keyed by manager and day. A canonical snapshot hash suppresses unchanged repeat logouts. New/changed saved data produces an updated daily report on the next logout or admin request. Concurrent processing is leased transactionally. A send with an uncertain result is held for review; it is not automatically resent. Rejected/preparation failures can be retried by the next logout or the admin action. No scheduled retry or fixed-clock daily send is added. Provider acceptance does not prove inbox delivery.

Admin → Field Managers → selected manager → Shop Tracking → Daily visit email report provides configuration/status and a Send / update report action for a chosen date. GET and POST /api/admin/field-managers/:id/daily-email are Admin-only; the recipient cannot be overridden by a request. Failed reports do not block logout.

Validation: tests/field-daily-email.cjs (mock mail only), existing expense-email and shop report tests, server syntax check and isolated production build. Live provider verification must be recorded separately; do not describe a mocked send as a delivered email.
