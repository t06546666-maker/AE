const crypto = require('node:crypto');
const { policy, quote, money } = require('./counter-staff.cjs');
const campaign = require('./campaign-discounts.cjs');
const TTL = 10 * 60 * 1000;
const fail = (message, status = 409) => Object.assign(Error(message), { status });
const idOK = id => typeof id === 'string' && /^[a-zA-Z0-9]{20}$/.test(id);
const lockKey = (customer, merchant) => crypto.createHash('sha256').update(customer + ':' + merchant).digest('hex');
function assertOwner(row, merchant) {
  if (!row?.customerAmountFlow || row.merchantId !== merchant) throw fail('Checkout not found.', 404);
}
function assertHandoff(row, method) {
  if (row.paymentMethod !== method) throw fail('This checkout already has a payment method. Ask the shop to review it.');
  if (row.status !== 'pending') throw fail('This checkout was already handled or is being reviewed. Do not pay again; check with the shop.');
  if (row.expiresAt <= Date.now()) throw fail('This checkout expired. Scan the shop QR again.');
}
function register(app, { database, supabase, customerAuth, auth, merchantRole, discount, points, subscriptionAccess, reserve, checkout, push, background }) {
  const wrap = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await fn(req, res); }
    catch (e) { res.status(e.status || 503).json({ error: e.status ? e.message : 'Checkout is temporarily unavailable. Please retry.' }); }
  };
  app.post('/api/customer/amount-checkouts/preview', customerAuth, wrap(async (req, res) => {
    const { merchantId, token, action } = req.body;
    if (!/^[a-f0-9-]{36}$/i.test(merchantId || '') || !/^[a-f0-9]{48}$/.test(token || '') || !['earn', 'combined'].includes(action)) throw fail('Scan a valid AE shop QR.', 400);
    let amount;
    try { amount = money(req.body.amount); } catch (e) { throw fail(e.message, 400); }
    const db = await database();
    const [qr, settings, merchant, customer] = await Promise.all([
      db.collection('ae_shop_qr').doc(merchantId).get(), db.collection('ae_counter_settings').doc(merchantId).get(),
      supabase.from('active_merchants').select('id,name,earn_points_per_100,redeem_discount_per_100,redeem_discount_type,redeem_flat_amount').eq('id', merchantId).maybeSingle(),
      supabase.from('customers').select('id,customer_code,reward_points').eq('id', req.customer.id).maybeSingle(),
    ]);
    if (!qr.exists || qr.data().token !== token) throw fail('Shop QR is not valid.', 400);
    if (merchant.error || !merchant.data) throw fail('Shop unavailable.', 404);
    if (customer.error || !customer.data) throw fail('Could not verify your account.', 503);
    await subscriptionAccess(merchantId, '/api/checkouts');
    const p = await require('./shop-reward-rules.cjs').load({database,supabase,merchantId,settings:settings.data(),merchant:merchant.data}), effectiveAction = p.discountType === 'none' ? 'earn' : action;
    if (effectiveAction === 'combined' && Number(customer.data.reward_points || 0) < 100) throw fail('You need 100 available points to redeem. Choose Claim Points to continue.', 400);
    let calculation;
    try { calculation = quote(amount, effectiveAction, p, discount, points, await campaign.current(database, merchantId)); }
    catch (e) { throw fail(e.message, 400); }
    const ref = db.collection('ae_customer_checkout_quotes').doc();
    const row = { customerAmountFlow: true, customerId: req.customer.id, customerCode: customer.data.customer_code || req.customer.id, merchantId, merchantName: merchant.data.name, action: effectiveAction, amount, quote: calculation, minimumBillAmount: p.minimumBillAmount, createdAt: Date.now(), expiresAt: Date.now() + TTL };
    await ref.set(row);
    res.json({ checkout: { id: ref.id, merchantName: row.merchantName, amount, quote: calculation, expiresAt: row.expiresAt } });
  }));
  app.post('/api/customer/amount-checkouts/:id/select', customerAuth, wrap(async (req, res) => {
    if (!idOK(req.params.id) || !['cash', 'upi'].includes(req.body.method)) throw fail('Choose cash or Google Pay.', 400);
    const db = await database(), draftRef = db.collection('ae_customer_checkout_quotes').doc(req.params.id);
    const draft = await draftRef.get(), row = draft.data();
    if (!row || row.customerId !== req.customer.id) throw fail('Checkout not found.', 404);
    const ref = db.collection('ae_shop_requests').doc(req.params.id), existing = await ref.get();
    if (existing.exists) {
      assertHandoff(existing.data(), req.body.method);
      return res.json({ request: { id: ref.id, merchantName: row.merchantName, payable: row.quote.payable, status: existing.data().status } });
    }
    if (row.expiresAt <= Date.now()) throw fail('This quote expired. Enter the amount again.');
    await subscriptionAccess(row.merchantId, '/api/checkouts');
    // Reserve the exact campaign calculation before any handoff. No purchase,
    // points, coupon or payment is created by this reservation.
    await reserve({ ...row, requestId: ref.id, paymentMethod: req.body.method });
    const lock = db.collection('ae_shop_request_locks').doc(lockKey(req.customer.id, row.merchantId));
    const fresh = await db.runTransaction(async tx => {
      const [current, locked] = await Promise.all([tx.get(ref), tx.get(lock)]);
      if (current.exists) {
        assertHandoff(current.data(), req.body.method);
        return false;
      }
      if (locked.exists) {
        const previous = await tx.get(db.collection('ae_shop_requests').doc(locked.data().requestId));
        if (previous.exists && (['processing', 'needs_review'].includes(previous.data().status) || previous.data().status === 'pending' && previous.data().expiresAt > Date.now())) throw fail('Another checkout is waiting for this shop. Ask the merchant to finish or cancel it first.');
      }
      if (row.expiresAt <= Date.now()) throw fail('This quote expired. Enter the amount again.');
      tx.set(ref, { ...row, counterFlow: false, paymentMethod: req.body.method, paymentStatus: 'pending', status: 'pending', expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
      tx.set(lock, { requestId: ref.id });
      return true;
    });
    if (fresh) background(async () => {
      try {
        const delivery = await push(row.merchantId, 'Payment confirmation needed', `Check receipt of ₹${row.quote.payable.toFixed(2)} before confirming this customer’s checkout.`, { url: '/shop-checkout?request=' + ref.id, type: 'shop_checkout', requestId: ref.id });
        await ref.update({ pushAttemptedAt: Date.now(), pushDelivery: delivery || { accepted: 0, unknown: true } });
      } catch (e) { console.warn('Customer checkout push pending:', e.message); }
    });
    res.status(fresh ? 201 : 200).json({ request: { id: ref.id, merchantName: row.merchantName, payable: row.quote.payable, status: 'pending' } });
  }));
  app.post('/api/merchant/amount-checkouts/:id/decision', auth, merchantRole, wrap(async (req, res) => {
    if (!idOK(req.params.id) || !['confirm', 'cancel'].includes(req.body.decision)) throw fail('Choose a valid decision.', 400);
    const merchantId = req.auth.profile.merchant_id;
    await subscriptionAccess(merchantId, '/api/checkouts');
    const db = await database(), ref = db.collection('ae_shop_requests').doc(req.params.id);
    const result = await db.runTransaction(async tx => {
      const doc = await tx.get(ref), row = doc.data(); assertOwner(row, merchantId);
      if (row.status === 'completed') return { completed: true, row };
      if (row.status === 'cancelled') throw fail('This checkout was cancelled.');
      if (req.body.decision === 'cancel') {
        if (row.status !== 'pending') throw fail('A processing checkout cannot be cancelled. Review the transaction first.');
        tx.update(ref, { status: 'cancelled', cancelledAt: Date.now() }); return { cancelled: true, row };
      }
      const interrupted = row.status === 'processing' && row.processingAt <= Date.now() - 2 * 60 * 1000;
      if (!['pending', 'needs_review'].includes(row.status) && !interrupted) throw fail('Checkout is being confirmed. Please refresh.');
      if (row.status === 'pending' && row.expiresAt <= Date.now()) throw fail('Checkout expired. Ask the customer to scan again.');
      tx.update(ref, { status: 'processing', processingAt: Date.now(), receiptConfirmedBy: req.auth.profile.id || merchantId });
      return { row };
    });
    if (result.completed || result.cancelled) return res.json({ success: true, status: result.completed ? 'completed' : 'cancelled' });
    try {
      const outcome = await checkout({ ...result.row, requestId: ref.id });
      if (outcome.status >= 400 || outcome.body?.success !== true) {
        // Never unlock an uncertain operation into a fresh checkout. Retrying
        // this same request uses the same atomic purchase key.
        await ref.update({ status: 'needs_review', lastError: outcome.body?.error || 'Checkout needs review.' });
        return res.status(outcome.status >= 400 ? outcome.status : 503).json({ error: outcome.body?.error || 'Checkout needs review. Retry this same request.' });
      }
      await ref.update({ status: 'completed', paymentStatus: 'paid', paymentConfirmedBy: 'merchant', paidAt: Date.now(), finishedAt: Date.now(), orderId: outcome.body.purchase?.order_id || outcome.body.purchase?.id || null });
      res.json({ success: true, status: 'completed' });
    } catch (e) {
      await ref.update({ status: 'needs_review', lastError: 'Confirmation interrupted. Retry this same request.' });
      throw e;
    }
  }));
}
module.exports = { register, assertOwner, lockKey, TTL };
