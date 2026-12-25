# AE release comparison

Verified on 25 December 2026 using the live Google Play Android Publisher tracks, saved signed-bundle verification records and the source snapshots used for those bundles.

## What users can install now

| Track | Version | Status |
|---|---|---|
| Google Play production | v145 · 1.2.18 | Completed production release |
| Internal testing | v151 · 1.2.24 | Completed internal-testing release |

The signed v151 file is `AE-v151-1.2.24-Shop-Revisits.aab`. Production has not been promoted to v151. The v145 release already includes the native salon-booking background/locked-phone sound change; it is not a new change in v151.

## App changes after production v145, included in internal v151

| Introduced in | Change |
|---|---|
| v147 · 1.2.20 | Admin-controlled update prompt for Android customers and merchants. Also carries the newer field-manager visit/report UI: main-location and matching route selection, richer visit records and report fields. |
| v148 · 1.2.21 | Merchant bell-list scrolling and notification poster/image handling, including native background image handling. |
| v149 · 1.2.22 | In-app poster popup for merchants and counter staff, retaining the field-manager and update-control changes. |
| v150 · 1.2.23 | Field-manager Poster Request button opens its existing poster-request page. |
| v151 · 1.2.24 | Actual shop revisits are saved separately with their dates and counted in the Revisit summary. Ordinary edits do not create visits. |

The preserved v145 and v151 source snapshots differ in 13 UI/source files, matching these feature groups. The saved bundle receipts verify the signing certificate and internal-track upload. This comparison does not assume every newer website change is inside the AAB.

## Current force-update setting

The live update-policy endpoint was checked: **Customers OFF; Merchants OFF**, with minimum version code 147 saved for both roles. No enforcement switch was changed for this work. This particular Admin-controlled prompt requires the supporting app code in v147 or later; production v145 does not contain that prompt. Merely changing the server switch cannot add it to v145.

## Newer server/website work

These are live server or website changes, rather than proof of a newer Play production release:

- Field-manager reporting: individual dated first visits/revisits, onboarded-shop revisits, shop names, main location/routes/subroutes and digital-product columns. End Day/sign-out queues the daily Excel report to Sharon and Abhijith; an administrator can also send a report copy.
- Admin notification-list scrolling and merchant/counter-staff competition-poster reminder support. Sending or scheduling a campaign is separate from installing an AAB; this review did not resend notifications.
- Digital Marketing portal: staff account/profile handling, staff-specific data and notifications, Meta Ads lead sharing with Sales/Admin, email notifications, document uploads and newer direct media uploads up to 20 MB with clearer errors.
- WhatsApp consent handling: recorded opt-in is distinguished from the old default-off value and explicit opt-outs.
- Salon delivery reliability: the customer confirmation timeout path, protected background delivery, duplicate-event protection and delivery-status reconciliation were corrected. Provider acceptance is still different from a confirmed customer delivery.
- Admin WhatsApp Inbox: conversation/history view, bot auto-reply control, conversation order by the latest message, phone-number search and improved filter layout.
- Configurable fixed discounts for selected shops: the extra amount is funded by AE. For a ₹1,000 bill with ₹100 shop discount and ₹20 AE contribution, **merchant sales = ₹900; customer payable = ₹880**. Admin transaction reports/Excel expose those separate values. The record does not itself transfer the AE reimbursement.
- Automatic coupon controls: fixed value or random whole-rupee range; configurable qualifying completed-purchase number, default 1 and editable to 5, 6, etc. without an app update. Unique completed purchases at active selected campaign shops count; old rows are not imported. A retry/edit does not add a purchase. One automatic coupon per customer remains the rule. Manual customer-specific coupons stay available separately.

Updated backend calculations can be used by supported existing app flows immediately. New labels, screens or native capabilities require an AAB containing those UI/native files. In particular, the latest discount labels and today's update-success message were created after the v151 bundle was built; they are not already inside that uploaded AAB.

## Update-success message added in this work

Message: **AE updated successfully**.

- It is shown once when the user opens a genuinely upgraded Android installation, after startup restoration is ready.
- A fresh installation, a website deployment, or a change to Admin/server settings does not trigger it.
- Acknowledgement is saved on the device, so reopening the same version does not repeatedly show it.
- It does not enable force-update enforcement or silently install an app.
- It is prepared for the next AAB. No new AAB was uploaded or promoted by this work; the verified Play versions above remain the release reference.

Checks completed: TypeScript/app checks; lifecycle tests for first install, upgrade, repeat opens, foreground readiness and failure handling; Android state tests; native plugin compilation against the installed Android SDK and Capacitor. Full signed-bundle/device testing belongs to the next AAB build.

Cleaning Orders is not listed as a confirmed feature of these verified Play releases.
