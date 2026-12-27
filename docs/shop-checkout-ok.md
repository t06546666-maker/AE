# Optional shop OK for customer-entered checkout

Merchant Reward Settings gains `Checkout OK required`, saved per shop on the server. Default is OFF. Only the owner or Admin can change it; a counter staff reward-rule update preserves the owner's choice.

ON: customer selects cash or UPI, the request remains pending, and no purchase or points are recorded until the shop taps the single **OK** button. The existing authorised counter-staff receipt flow can also process the request. OFF: retain the current automatic v157 checkout and unverified external-payment status.

The server snapshots the choice when creating the quote. Later setting changes do not alter in-flight quotes. Repeated OK requests use the existing purchase idempotency key. The application does not verify an external UPI payment; the shop manually checks payment before tapping OK.

Compatibility: checkout client version 3 supports pending and automatic responses. An earlier client can continue at OFF shops. If the owner switches ON, older clients receive an update-required error before a new quote or purchase is created. Existing quotes retain their original rule. Do not enable ON at a shop until the compatible client is available.

The Android source is prepared separately in `ae-checkout-ok-native` from the approved v157 native snapshot. Apply `shop-checkout-ok-native.patch` against that snapshot to reproduce the five changed frontend files. It includes the Reward Settings control, simple shop OK receipt, pending customer handoff, counter guidance and response types. All 308 other frontend files and all CSS remain unchanged. No Android signing files were copied or edited.

Validation: TypeScript checks passed for the website and native source. Behaviour tests cover ON/OFF, quote snapshots, old-client rejection, shop isolation, owner-only settings, invalid input, automatic checkout, manual receipt, duplicate/interrupted purchase retries and reward-rule locks.

Delivery status: local implementation only; no live server deployment, new AAB or Play upload has occurred for this change.
