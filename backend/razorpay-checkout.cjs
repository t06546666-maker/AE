const crypto = require('node:crypto');

function safeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function registerRazorpayCheckout(app, { getRazorpay, getKeySecret }) {
  app.post('/api/create-order', async (req, res) => {
    try {
      const amount = Number(req.body?.amount);
      if (!Number.isInteger(amount) || amount < 100 || amount > 100_000_000) {
        return res.status(400).json({
          success: false,
          error: 'Amount must be a whole number in paise of at least 100 (INR 1.00).',
        });
      }

      const rawCurrency = String(req.body?.currency || 'INR').trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(rawCurrency)) {
        return res.status(400).json({ success: false, error: 'Currency must be a valid 3-letter ISO code.' });
      }

      const receipt = String(req.body?.receipt || `rcpt_${Date.now()}`).trim().slice(0, 40) || `rcpt_${Date.now()}`;
      const razorpay = getRazorpay();
      if (!razorpay) {
        return res.status(500).json({ success: false, error: 'Razorpay is not configured on the server.' });
      }

      const order = await razorpay.orders.create({
        amount,
        currency: rawCurrency,
        receipt,
      });

      return res.json({
        order_id: order.id,
        amount: order.amount,
        currency: order.currency,
      });
    } catch (err) {
      const status = Number(err?.statusCode || err?.status || 0);
      const desc = String(err?.error?.description || err?.message || 'Failed to create Razorpay order');
      if (status === 401 || /authentication failed/i.test(desc)) {
        return res.status(401).json({ success: false, error: desc });
      }
      return res.status(500).json({ success: false, error: desc });
    }
  });

  app.post('/api/verify-payment', (req, res) => {
    try {
      const orderId = String(req.body?.razorpay_order_id || '').trim();
      const paymentId = String(req.body?.razorpay_payment_id || '').trim();
      const signature = String(req.body?.razorpay_signature || '').trim();

      if (!orderId || !paymentId || !signature) {
        return res.status(400).json({
          success: false,
          verified: false,
          error: 'Missing required payment verification fields.',
        });
      }

      const secret = String(getKeySecret() || '').trim();
      if (!secret) {
        return res.status(500).json({
          success: false,
          verified: false,
          error: 'Razorpay secret key is not configured.',
        });
      }

      const expected = crypto
        .createHmac('sha256', secret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      if (!safeHexEqual(expected, signature)) {
        return res.status(400).json({
          success: false,
          verified: false,
          error: 'Payment signature mismatch.',
        });
      }

      return res.json({
        success: true,
        verified: true,
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        verified: false,
        error: err?.message || 'Unable to verify payment signature.',
      });
    }
  });
}

module.exports = { registerRazorpayCheckout };

