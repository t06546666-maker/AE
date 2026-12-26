# Daily approved video queue

The GitHub Actions workflow checks capacity hourly from 10:15 to 20:15 India time. The backend uses the approved Malayalam marketing video pinned in `backend/whatsapp-video-campaign.json`.

Sending is disabled until the campaign's `ae_whatsapp_video_daily` configuration is explicitly enabled. Only customers with recorded opt-in or an explicit opt-in preference qualify. Consent is checked again immediately before sending. Delivered/read recipients and unresolved sends are excluded. Known undeliverable recipients are excluded; historical failures have a minimum 24-hour cooldown.

The rolling 24-hour recipient budget is capped at the smaller of the live Meta limit and 250, with ten recipients reserved for ordinary app messages. Logged recipients and delivery reservations both count conservatively. The schedule does not provide a new 250-recipient allowance every midnight.

The sender processes one message at a time, waiting for Meta status callbacks. A spam, marketing-limit, account, template or ambiguous-send error pauses the campaign persistently. Later scheduled checks respect that pause; they never resume it automatically. Review the recorded reason before any manual reactivation. Acceptance is not proof of delivery.

GitHub authenticates using short-lived OIDC identity restricted to this repository, main branch, and the exact workflow. No WhatsApp credentials or customer numbers are stored in Actions. The existing signed WhatsApp webhook records status before acknowledgement, including callbacks that arrive before the send response.

Admin status: authenticated GET `/api/admin/whatsapp-video-daily`. Internal scheduler POST requires the pinned GitHub identity. Manual workflow runs default to preview; execute must explicitly be true to send.

No website UI, Android release or other reminder workflow changes are included.
