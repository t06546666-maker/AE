# Manual shop coupons

Admin → Shop Coupons → Send a coupon to a customer accepts a registered mobile number, a rupee amount, one redeeming shop and validity (default seven days). Duplicate customer matches require resolution before issuance. The operation is idempotent and records the issuing admin. Manual coupons are stored separately from automatic purchase rewards and never replace an existing automatic coupon.

The customer receives an in-app notification/inbox entry. Delivery to the phone is not guaranteed; Admin can copy the generated checkout link. Tapping it opens the selected shop’s coupon checkout. It does not force-open another device or submit a purchase automatically. The customer enters the actual bill and sends the request; the merchant or currently assigned counter staff confirms it.

The coupon is bound to the original customer and shop and is one-time use. The minimum bill is the coupon value. Confirmation uses the existing atomic purchase path and an idempotency key shared across merchant and counter confirmation. Coupon discount, points, receipt and counter activity use the existing accounting flow. Confirmation is not proof of payment receipt. Corrections return to the customer without consuming the coupon.

Manual links remain available to their authenticated recipients independently of automatic-campaign visibility. Use the updated customer and counter app to test links before sending widely. Subscription restrictions remain off during internal testing.

Counter checkout rules now expose No discount (earn points only), including for staff permitted by the merchant to edit rules. Percentage and flat discounts remain available; normal no-discount checkout does not redeem reward points. A separately issued manual coupon can still supply its own discount.


## Staff-entered bill flow (v138)
Admin-issued coupons open a QR/code presentation screen, not a customer amount form. Customers scan the usual shop QR (or show their customer QR). Merchant/staff enters the actual bill. In the existing checkout, Redeem coupon scans or accepts the coupon code. Counter attachment is revision-checked and does not consume the coupon; final checkout revalidates and atomically redeems it. Coupons can be removed before confirmation. A customer sparkle popup is triggered only for an observed available/processing → redeemed transition, never just for receiving or verifying a coupon. Existing legacy manual checkout endpoints remain for older clients. The new counter coupon route must be deployed before testing that part of v138.

## Manual scratch cards (v139)
New admin-issued coupons begin unrevealed. The owner-only idempotent reveal endpoint checks expiry/status and never redeems or submits checkout. My Coupons and notification links use the same scratch card as automatic coupons, with the configured amount. Existing revealed coupons stay revealed. The empty state waits for both coupon sources and is omitted whenever either contains a coupon.
