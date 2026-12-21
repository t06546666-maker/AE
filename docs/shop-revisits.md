# Shop Visit Tracking revisits

Use **Record revisit** in a shop's details for an actual return to that shop. The existing form opens with the shop/location/route details, today's India-time date and Repeat visit selected. Visit outcomes and comments are entered afresh.

- `POST /api/shop-visit-tracking/:id/revisits` creates a separate dated visit. It preserves the source visit and links the new record to the original shop visit.
- The server derives manager ownership and Repeat classification. Admins and other field managers cannot record a revisit for the owner.
- A form-specific request key prevents duplicate records after double submission, concurrency or retry. Starting another Record revisit form intentionally creates a separate visit, including another actual visit on the same day.
- **Update visit** corrects the selected record; it never adds a visit.
- Summary, daily and route counts include actual saved records for their own visit dates. The top summary adds **Revisits**. Existing daily Excel/email reports and CSV automatically include the new dated rows.
- End-of-day emails list every shop name, visit date and route under separate First visits, Other shop revisits and Onboarded shop revisits sections. The text and HTML include the full list; no twenty-row truncation. The Excel attachment retains all dated records. Existing sign-out triggers, recipients and duplicate-email protection are unchanged.
- Shop history shows each separately recorded revisit with its visit date. Old history edits are retained as edits and are not guessed to be actual visits or backfilled.
- Website changes deploy with the backend. Android bundles its screens, so the Record revisit button and Revisit summary card require inclusion in its next AAB. Existing app versions remain compatible and can still record a separate revisit using Add Visit, Repeat visit and the actual visit date.

Verification: shop-revisits, shop-prospects, shop-visit-report and field-daily-email tests; TypeScript and production web build. Tests use mock records and send no emails or notifications.
