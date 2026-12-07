const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { registerRazorpayCheckout } = require('../backend/razorpay-checkout.cjs');

(async () => {
  const routes = {};
  const mockApp = {
    post(path, ...handlers) {
      routes[`POST ${path}`] = handlers.at(-1);
    },
  };

  let nextBehavior = 'ok';
  const mockRazorpay = {
    orders: {
      async create(opts) {
        if (nextBehavior === 'auth') {
          throw Object.assign(new Error('Authentication failed'), { statusCode: 401 });
        }
        if (nextBehavior === 'api_err') {
          throw new Error('Gateway unavailable');
        }
        return {
          id: 'order_Test123456',
          amount: opts.amount,
          currency: opts.currency,
          receipt: opts.receipt,
        };
      },
    },
  };

  const TEST_SECRET = 'test_secret_unit_check';
  registerRazorpayCheckout(mockApp, {
    getRazorpay: () => mockRazorpay,
    getKeySecret: () => TEST_SECRET,
  });

  const invoke = async (key, body) => {
    let statusCode = 200;
    let payload = null;
    await routes[key](
      { body },
      {
        status(code) { statusCode = code; return this; },
        json(data) { payload = data; return this; },
      }
    );
    return { statusCode, payload };
  };

  // 1. Minimum amount validation (< 100 paise -> 400)
  const lowAmt = await invoke('POST /api/create-order', { amount: 99, currency: 'INR' });
  assert.equal(lowAmt.statusCode, 400);

  // 2. Valid order creation returns { order_id, amount, currency }
  const created = await invoke('POST /api/create-order', { amount: 50000, currency: 'INR', receipt: 'rcpt_1' });
  assert.equal(created.statusCode, 200);
  assert.deepEqual(created.payload, { order_id: 'order_Test123456', amount: 50000, currency: 'INR' });

  // 3. Razorpay auth failure -> 401
  nextBehavior = 'auth';
  const authFail = await invoke('POST /api/create-order', { amount: 500, currency: 'INR' });
  assert.equal(authFail.statusCode, 401);

  // 4. Generic Razorpay API error -> 500
  nextBehavior = 'api_err';
  const apiFail = await invoke('POST /api/create-order', { amount: 500, currency: 'INR' });
  assert.equal(apiFail.statusCode, 500);

  // 5. Verify payment: missing fields -> 400
  const missingFields = await invoke('POST /api/verify-payment', { razorpay_order_id: 'order_Test123456' });
  assert.equal(missingFields.statusCode, 400);

  // 6. Verify payment: invalid signature -> 400
  const badSig = await invoke('POST /api/verify-payment', {
    razorpay_order_id: 'order_Test123456',
    razorpay_payment_id: 'pay_Test999',
    razorpay_signature: 'deadbeef',
  });
  assert.equal(badSig.statusCode, 400);
  assert.equal(badSig.payload.verified, false);

  // 7. Verify payment: valid HMAC-SHA256 signature -> 200
  const orderId = 'order_Test123456';
  const paymentId = 'pay_Test999';
  const validSig = crypto.createHmac('sha256', TEST_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
  const okSig = await invoke('POST /api/verify-payment', {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: validSig,
  });
  assert.equal(okSig.statusCode, 200);
  assert.equal(okSig.payload.verified, true);

  console.log('PASS: Razorpay create-order validation, error mapping, and HMAC-SHA256 verify-payment checks passed');
})();

