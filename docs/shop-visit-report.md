# Shop visit report

Reference: Field Tracker Abhijith, Main Report. Used for headers and field meaning only; no spreadsheet records imported or modified.

Admin: Field Managers → selected manager → Shop Tracking. Field manager: Shop Tracking in the existing field portal.

Today, This Week (Monday through today), This Month (first through today), All Time and Custom dates filter the actual visit date in India time. The Week column follows the reference's week-of-month convention (1–7 = Week 1, 22–28 = Week 4). Updating an old visit does not move it into today's report.

New optional fields: visit date, main location, sub-route, contact number, first/repeat visit, independent onboarding/interest/follow-up/offers-collected answers, and additional comments. Existing GPS/address/status/history remain. Available location and route suggestions use the existing admin route catalog; free-text sub-areas remain possible.

Legacy records retain their recorded details. Visit date falls back to the India date of creation. Positive legacy status answers (and an existing follow-up date) remain identifiable; other unrecorded answers display Not recorded rather than invented No values. Explicit null answers remain unknown. Record a repeat visit as a new record; editing corrects the existing record and retains its history.

Report cards and per-day totals cover all matching records, not unique shops. Counts for interest, onboarding and follow-up can overlap. Display is limited to 500 matching rows; the authenticated CSV includes all matching rows with the same filters and manager ownership checks. CSV uses UTF-8 BOM, quoted text and spreadsheet-formula protection.

Field managers can read/write only their own visits. Admin is read-only and can scope reports to one manager. No new collections, database migrations, spreadsheet sync, notifications or merchant onboarding side effects.

Validation: tests/shop-prospects.cjs, tests/shop-visit-report.cjs, isolated production build, sample-data browser form flow and phone width 390px (no page overflow). Browser download completion could not be verified because the browser tool timed out; CSV server output and scope tests passed. No production sample visits created.

## Saved route details

Visits now store route_name, route_from and route_to separately from sub_route (the local sub-area or street). New route assignments are checked against the active admin route catalog by the server; submitted endpoints are ignored and the catalog supplies them. The saved main location must match the route. Updating the same assigned route preserves its recorded endpoints, including when the catalog has since changed or paused that route. Legacy records are not assigned routes automatically.

The report, phone cards, details, audit history and CSV show route name and From/To. Route filters include saved historical routes and an unassigned option. Route-wise cards group the matching visits by recorded route, location and endpoint snapshot. These are saved coverage descriptions, not GPS travel traces.
