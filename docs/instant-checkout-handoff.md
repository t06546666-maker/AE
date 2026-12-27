# Immediate checkout handoff

Merchant/customer-amount requests open the existing receipt directly, without an intermediate Open checkout step. The receipt offers OK and Cancel. Either action is saved locally before navigation; the merchant returns to Dashboard and counter staff to their checkout home while the request is submitted independently of the popup.

Customer cash selection immediately shows the existing cash instructions. Selecting an installed UPI app opens it without waiting for the checkout response. Returning to AE displays the existing tick popup asking the customer to check receipt with the merchant. These popups acknowledge the selected action, not a verified payment or completed purchase.

The actor-bound persistent outbox keeps the original request ID and action. It suppresses duplicate sends, resumes after reopening/reconnecting, retries transient failures with backoff, and retains permanent failures while showing an error. Storage failure prevents navigation/handoff. No authentication tokens are duplicated into the outbox. The server remains authoritative for shop access, cancellation, points, purchase recording and idempotency.

If the phone closes before the server receives a request, it resumes when the same account reopens AE; background delivery while the app is fully terminated is not guaranteed. Once received, the existing backend handles the request independently of the screen. Never describe a saved client action as successfully paid or posted.

Supporting backend changes make repeated Cancel and a customer retry after merchant completion return the existing outcome without another purchase. Different payment methods still conflict.

The native patch targets v158. It changes only the five checkout-related source files and adds the persistent-outbox modules. All other source files and CSS remain unchanged. Existing shop OK settings and the 100-point rule are retained; force-update enforcement is not changed.
