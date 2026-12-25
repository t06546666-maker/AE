# Fixed campaign discounts and configurable automatic coupons

Admin opens **Shop Coupons** (`/shop-coupons`). The new **Fixed campaign discounts** section selects eligible shops and a fixed rupee amount for each. Both the global switch and each shop must be enabled. It defaults OFF; this change does not activate shops or alter saved campaign settings.

Checkout calculation: original bill → subtract the saved shop redemption discount → subtract fixed campaign discount (capped at remaining bill) → subtract coupon (capped again). Example ₹1,000 − ₹100 − ₹20 − ₹50 = ₹830. The campaign applies without spending points, including earn-only/no-discount checkouts. Existing points earning and shop redemption rules remain unchanged.

The server owns the discount calculation. A saved checkout quote freezes the campaign amount and revision under the existing idempotency key; retries reuse it even after Admin changes prices. A changed request under that key is rejected. Current counter previews carry a revision and stale prices require a fresh review. Campaign purchases use the atomic points RPC without a legacy fallback. Cash records and checkout notifications are not deliberately repeated for an existing bill.

Each completed checkout saves original bill, shop discount, campaign discount, coupon deduction and final payable separately. Merchant dashboard totals, intervals and Orders sales amounts use that immutable bill. Admin transaction details and Excel show campaign deductions separately. This records a discount, not a bank payment or automated reimbursement to the merchant.

The automatic coupon campaign now accepts **fixed whole rupees** or an **inclusive random whole-rupee range** (including ₹0). Legacy settings still issue ₹100 until Admin saves a different rule. One customer receives one automatic campaign coupon across all participating purchase shops; later purchases, edits and retries cannot award another coupon. Seven-day expiry, selected redemption shop, cross-shop rule and stock quotas remain unchanged. Existing issued coupons keep their saved values; changing the rule never rerolls them. Manual customer-specific coupons remain available separately.

Release boundary: the web build contains the new Admin controls and checkout/bill breakdown. Existing installed Android clients receive server-calculated final amounts but require a new AAB for the new separate campaign-discount labels and preview controls. No Android version, signing setting, notification campaign or Play release was changed by this implementation.

Validation: `npm run check`; public-configuration production Vite build; 19 checkout/coupon/counter/report/sales regression suites, including the new `tests/campaign-discounts.cjs`. No live customer transaction was created to test this feature.
