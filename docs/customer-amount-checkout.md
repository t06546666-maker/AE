# Customer-entered shop checkout

This change adds an amount-entry screen after scanning an AE shop QR. It keeps
My QR, manual coupons, existing merchant scans and counter-staff flows intact.

The customer enters the original bill. The server calculates the saved shop
discount only for a 100-point redemption; Claim Points does not spend points or
apply that shop discount. Any enabled fixed AE campaign discount remains
separate. Continue shows the final amount and cash/UPI choices.

Selecting cash creates a pending receipt request and shows the existing cash
notice. UPI checks for Google Pay, creates the same kind of pending request and
launches Google Pay directly. The customer scans the shop's own QR there. On
return, AE shows the existing reminder to check receipt with the shop. Neither
selection, app return nor acknowledgement confirms a payment.

The authenticated merchant owner must check receipt and use **Confirm payment
received**. This calls the atomic purchase operation with a stable request key.
Only then are sales, earned/redeemed points and qualifying coupons recorded.
The bill records merchant confirmation, explicitly not provider verification.
New-flow bills are already acknowledged so the legacy payment-choice popup is
not shown again. No funds pass through AE.

The agreed campaign quote is frozen at method selection. Stale previews fail
before handoff. The saved minimum bill applies to this receipt, while existing
flows continue to read current rules. AE-funded discounts do not reduce merchant
sales: bill ₹200, shop discount ₹20 and AE ₹20 gives customer payable ₹160 and
merchant sales ₹180.

Receipt requests share the existing per-customer/shop lock. Repeated selection
does not send another push. Processing or uncertain receipts cannot be replaced
or cancelled; owner retries use the same atomic purchase key. An interrupted
processing attempt can be retried after two minutes. Completed/reviewed receipts
cannot reopen a payment handoff. Existing `/api/checkouts` requests cannot bypass
the new receipt confirmation endpoint.

Version 153 (1.2.26) is built from the verified complete version 152 source.
The supporting server release contains no frontend files. Website UI remains unchanged.
Production Android remains version 145. Internal testing should use v153 for both
the customer and merchant roles. No dry-cleaning feature, broad notification or
force-update enforcement change is included.

Validation: customer amount API tests, actual checkout-handler tests, existing
shop request/recovery/privacy tests, coupon/counter-staff/discount tests, TypeScript,
web build, source comparison, signed bundle/manifest/content checks and Play
internal-track verification.
