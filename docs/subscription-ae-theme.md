# AE subscription screen - v142 / 1.2.15

Subscription-only UI update: blue/white AE plan choices, separate View more disclosures, a single selected-plan payment action, and a paid-plan account screen with status, amount and renewal/access date. Empty unpaid status box is removed. A pending payment setup still has a recovery/cancel control, and grace/cancelled renewal states are labelled accurately.

Plan names, prices, eligibility and benefits remain loaded from `/api/subscription-catalog`. No example benefits from the visual proposal were written to the catalogue. Admin can later update Benefits (one per line) under Reward Settings; merchants see those details on reopening Subscription without another Android update.

No payment authorization, capture, renewal or enforcement behavior was changed. Active subscriptions continue to display agreed prices, with only higher-priced eligible options listed as upgrades. Payment setup does not show as paid. No customer/home/checkout/merchant workspace UI is changed.

Verified with TypeScript/build checks, subscription and coupon bill render regressions, existing subscription backend tests, and a real 390x844 local browser test of selection, disclosure/collapse, active account, upgrade choice, and horizontal overflow. Local browser checks use synthetic data and make no payments. The Android bundle retains the native background booking chime from v141.
