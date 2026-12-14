# Merchant daily report

Template name: `reports_to_merchants` (English, Utility). Remove the PDF/document header.

Body:

Your daily report for {{1}} is ready.

Shop: {{2}}
Customers added: {{3}}
Transactions recorded: {{4}}

Download your Excel report for the day's customer and transaction details.

— AE

Button: Visit website / Download Excel / Dynamic URL

`https://affiliateae.co.in/api/reports/daily/{{1}}`

Button example suffix: `sample.xlsx`
Full sample: `https://affiliateae.co.in/api/reports/daily/sample.xlsx`

The body variables and button variable are separate. The sending backend must supply the link token in the button parameter, not the full URL.

## Link creation

Authenticated POST `/api/merchant/daily-report-links`, JSON `{ "date": "2026-12-07" }`.
Merchant scope is taken only from the signed-in profile. Admin can also provide `merchantId`.
Response: `url` and `expiresAt`. Random 256-bit tokens are hashed in Firestore, expire after seven days and can be revoked. These are confidential bearer links: anyone holding the link can download that one shop/date report until expiration. Do not forward links. No IDs or customer information appear in the URL. Responses are non-cacheable and excluded from indexing. The public sample contains fictional records only.

Excel is generated on demand. Customer and order records are filtered by India calendar day; PUC sheets use completed registrations created that day; salon sheets use appointments scheduled for that date (including cancelled/status details). Records are shop-scoped. No points or sales amounts are exported. More than 10,000 rows in a source fails explicitly rather than silently truncating.

## Still separate

This change does not schedule or send daily WhatsApp messages. Sending time, recipients/consent, approved template status and valid Meta billing must be configured before enabling delivery. No Android update or UI change.
