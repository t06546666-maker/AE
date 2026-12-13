# Merchant subscriptions

The catalog contains Auto ₹199, Plus ₹299, Automation ₹349 and Automation Plus ₹499, billed monthly. Names, prices, benefits, eligible categories and feature permissions are editable in Admin → Reward Settings.

Subscription access enforcement defaults to **off**. Review plan permissions, connect the Razorpay plans, test payment, then enable it in Subscription access controls. Existing merchants receive the seven-day trial from the first activation date; newer merchants receive it from onboarding. The default renewal grace period is three days. Disabling and re-enabling enforcement does not restart the rollout trial.

The server gates merchant APIs, counter-staff access, customer onboarding, checkout and salon availability/booking. Protected feature groups are CRM, sales, promotions, coupons, reports and automation. Renewal, support, authentication and sign-out stay available. Expiry retains records and balances. This change does not implement monthly points, poster, ad or WhatsApp quotas; configure those separately before advertising allowances.

Each new mandate snapshots its price and permissions. Only a signed `subscription.charged` webhook with a verified captured INR payment and matching subscription invoice grants paid access. Checkout callbacks and mandate activation do not grant it. Cancellation retains paid access until period end. Eligible card mandates can schedule a plan change at renewal; UPI/eMandate changes require stopping the old renewal and authorizing a new mandate after the paid period ends.

## Payment configuration

Use `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_SUBSCRIPTIONS_WEBHOOK_SECRET` (or the existing `RAZORPAY_PUC_WEBHOOK_SECRET`). The existing `/api/webhooks/razorpay/puc` webhook accepts both legacy PUC events and new merchant subscription events. `/api/webhooks/razorpay/subscriptions` is also available. Subscribe to charged, activated, authenticated, pending, halted, resumed, cancelled and completed events.

Admin's **Connect all Razorpay plans** provisions immutable provider plan definitions without charging customers. New prices/names provision new definitions; existing mandates remain on their agreed terms. Test and live subscription records, event receipts and provider plan caches are isolated. `/api/health` reports billing readiness and payment mode without exposing credentials.

Legacy PUC paid access is recognized. Existing PUC mandate pricing is preserved. New PUC authorization requests use the shared Automation plan and the general billing engine.

## Checks

Run `node tests/merchant-subscriptions.cjs`, `node tests/subscription-auth-guard.cjs`, `node tests/subscription-catalog.cjs`, the PUC subscription tests, counter-staff tests, checkout handler tests and salon booking tests, then `npm run build`.
