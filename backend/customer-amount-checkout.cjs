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
function register(app, { database, supabase, customerAuth, auth, merchantRole, staffAuth, staffReady, discount, points, subscriptionAccess, reserve, checkout, push, counterPush=async()=>({eligible:0}),recordedPush=async()=>({unknown:true}), background }) {
  const wrap = fn => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { await fn(req, res); }
    catch (e) { res.status(e.status || 503).json({ error: e.status ? e.message : 'Checkout is temporarily unavailable. Please retry.' }); }
  };
  async function automaticResult(db,ref,req,res) {
    const claimed=await db.runTransaction(async tx=>{
      const doc=await tx.get(ref),row=doc.data();
      if(!row?.automaticCheckout||row.customerId!==req.customer.id)throw fail('Checkout not found.',404);
      if(row.paymentMethod!==req.body.method)throw fail('This checkout already uses another payment method.');
      if(row.status==='completed')return {completed:true,row};
      if(row.status==='cancelled')throw fail('This checkout was cancelled.');
      if(row.status==='processing'&&row.processingAt>Date.now()-120000)throw fail('Checkout is processing. Retry this same checkout shortly.');
      if(row.status==='pending'&&row.expiresAt<=Date.now())throw fail('Checkout expired. Enter the amount again.');
      tx.update(ref,{status:'processing',processingAt:Date.now()});return {row};
    });
    if(!claimed.completed){
      try {
        const outcome=await checkout({...claimed.row,requestId:ref.id,automaticCheckout:true});
        if(outcome.status>=400||outcome.body?.success!==true){await ref.update({status:'needs_review',lastError:outcome.body?.error||'Retry this checkout.'});return res.status(outcome.status>=400?outcome.status:503).json({error:outcome.body?.error||'Retry this same checkout.'});}
        const orderId=outcome.body.purchase?.order_id||outcome.body.purchase?.id||null;
        await db.runTransaction(async tx=>{
          const saved=await tx.get(ref);if(saved.data()?.status==='completed')return;
          const row=claimed.row,createdAt=Date.now();
          tx.update(ref,{status:'completed',paymentStatus:'unverified',paymentConfirmedBy:null,finishedAt:createdAt,orderId});
          tx.set(db.collection('ae_shop_checkout_notices').doc(row.merchantId).collection('events').doc(ref.id),{requestId:ref.id,orderId,customerName:row.customerName||'Customer',customerCode:row.customerCode,billTotal:row.amount,merchantDiscount:row.quote.regularDiscount??row.quote.discountAmount-(row.quote.campaignDiscount||0),aeDiscount:row.quote.campaignDiscount||0,customerPayable:row.quote.payable,merchantSales:Math.round((row.amount-(row.quote.regularDiscount??row.quote.discountAmount-(row.quote.campaignDiscount||0)))*100)/100,paymentMethod:row.paymentMethod,paymentStatus:'unverified',createdAt,notificationStatus:'pending'});
        });
      }catch(e){await ref.update({status:'needs_review',lastError:'Checkout interrupted. Retry this same checkout.'});throw e;}
    }
    background(async()=>{
      const notice=db.collection('ae_shop_checkout_notices').doc(claimed.row.merchantId).collection('events').doc(ref.id);
      const send=await db.runTransaction(async tx=>{const doc=await tx.get(notice),n=doc.data();if(!doc.exists||n.notificationStatus==='sent'||n.notificationStatus==='sending'&&n.notificationClaimedAt>Date.now()-120000)return false;tx.update(notice,{notificationStatus:'sending',notificationClaimedAt:Date.now()});return true;});
      if(!send)return;
      try{const result=await recordedPush(claimed.row.merchantId,ref.id,claimed.row.quote.payable);await notice.update({notificationStatus:result?.failed?'failed':'sent',notificationResult:result||{unknown:true},notificationAttemptedAt:Date.now()});}catch{await notice.update({notificationStatus:'failed',notificationAttemptedAt:Date.now()});}
    });
    return res.status(claimed.completed?200:201).json({request:{id:ref.id,merchantName:claimed.row.merchantName,payable:claimed.row.quote.payable,status:'completed',paymentStatus:'unverified'}});
  }
  app.post('/api/customer/amount-checkouts/preview', customerAuth, wrap(async (req, res) => {
    const { merchantId, token, action } = req.body;
    if (!/^[a-f0-9-]{36}$/i.test(merchantId || '') || !/^[a-f0-9]{48}$/.test(token || '') || !['earn', 'combined'].includes(action)) throw fail('Scan a valid AE shop QR.', 400);
    let amount;
    try { amount = money(req.body.amount); } catch (e) { throw fail(e.message, 400); }
    const db = await database();
    const [qr, settings, merchant, customer] = await Promise.all([
      db.collection('ae_shop_qr').doc(merchantId).get(), db.collection('ae_counter_settings').doc(merchantId).get(),
      supabase.from('active_merchants').select('id,name,earn_points_per_100,redeem_discount_per_100,redeem_discount_type,redeem_flat_amount').eq('id', merchantId).maybeSingle(),
      supabase.from('customers').select('id,name,customer_code,reward_points').eq('id', req.customer.id).maybeSingle(),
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
    // Confirmation is a server-owned shop rule, captured with the quote. Older
    // apps cannot safely display a pending checkout, so require the new client
    // only at shops whose owner explicitly enabled confirmation.
    if(p.checkoutConfirmationRequired&&req.body.checkoutVersion!==3)throw fail('Please update AE to use this shop’s checkout.',426);
    const row = { customerAmountFlow: true, checkoutConfirmationRequired:p.checkoutConfirmationRequired===true, automaticCheckout:[2,3].includes(req.body.checkoutVersion)&&!p.checkoutConfirmationRequired, customerId: req.customer.id, customerName:customer.data.name||'Customer', customerCode: customer.data.customer_code || req.customer.id, merchantId, merchantName: merchant.data.name, action: effectiveAction, amount, quote: calculation, minimumBillAmount: p.minimumBillAmount, createdAt: Date.now(), expiresAt: Date.now() + TTL };
    await ref.set(row);
    res.json({ checkout: { id: ref.id, merchantName: row.merchantName, amount, quote: calculation, expiresAt: row.expiresAt } });
  }));
  app.post('/api/customer/amount-checkouts/:id/select', customerAuth, wrap(async (req, res) => {
    if (!idOK(req.params.id) || !['cash', 'upi'].includes(req.body.method)) throw fail('Choose cash or a UPI app.', 400);
    const db = await database(), draftRef = db.collection('ae_customer_checkout_quotes').doc(req.params.id);
    const draft = await draftRef.get(), row = draft.data();
    if (!row || row.customerId !== req.customer.id) throw fail('Checkout not found.', 404);
    const ref = db.collection('ae_shop_requests').doc(req.params.id), existing = await ref.get();
    if (existing.exists && existing.data().automaticCheckout)return automaticResult(db,ref,req,res);
    if (existing.exists) {
      if(existing.data().status==='completed'&&existing.data().paymentMethod===req.body.method)return res.json({request:{id:ref.id,merchantName:row.merchantName,payable:row.quote.payable,status:'completed'}});
      assertHandoff(existing.data(), req.body.method);
      return res.json({ request: { id: ref.id, merchantName: row.merchantName, payable: row.quote.payable, status: existing.data().status } });
    }
    if (row.cancelledAt || row.expiresAt <= Date.now()) throw fail('This quote expired or was cancelled. Enter the amount again.');
    await subscriptionAccess(row.merchantId, '/api/checkouts');
    // Reserve the exact campaign calculation before any handoff. No purchase,
    // points, coupon or payment is created by this reservation.
    await reserve({ ...row, requestId: ref.id, paymentMethod: req.body.method });
    const lock = db.collection('ae_shop_request_locks').doc(lockKey(req.customer.id, row.merchantId));
    const fresh = await db.runTransaction(async tx => {
      const [current, locked, freshDraft] = await Promise.all([tx.get(ref), tx.get(lock),tx.get(draftRef)]);
      if(freshDraft.data()?.cancelledAt)throw fail('This checkout was cancelled. Enter the amount again.');
      if (current.exists) {
        if(current.data().automaticCheckout){if(current.data().paymentMethod!==req.body.method)throw fail('This checkout already uses another payment method.');return false;}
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
    if(row.automaticCheckout)return automaticResult(db,ref,req,res);
    if (fresh) background(async () => {
      try {
        const results = await Promise.allSettled([push(row.merchantId, 'Payment confirmation needed', `Check receipt of ₹${row.quote.payable.toFixed(2)} before confirming this customer’s checkout.`, { url: '/shop-checkout?request=' + ref.id, type: 'shop_checkout', requestId: ref.id }),counterPush(row.merchantId,ref.id,row.quote.payable)]);
        await ref.update({ pushAttemptedAt: Date.now(), pushDelivery: results[0].status==='fulfilled'?(results[0].value||{unknown:true}):{failed:true},counterPushDelivery:results[1].status==='fulfilled'?(results[1].value||{unknown:true}):{failed:true} });
      } catch (e) { console.warn('Customer checkout push pending:', e.message); }
    });
    res.status(fresh ? 201 : 200).json({ request: { id: ref.id, merchantName: row.merchantName, payable: row.quote.payable, status: 'pending' } });
  }));
  app.post('/api/customer/amount-checkouts/:id/cancel',customerAuth,wrap(async(req,res)=>{
    if(!idOK(req.params.id))throw fail('Invalid checkout.',400);
    const db=await database(),quoteRef=db.collection('ae_customer_checkout_quotes').doc(req.params.id),requestRef=db.collection('ae_shop_requests').doc(req.params.id);
    await db.runTransaction(async tx=>{
      const [quote,request]=await Promise.all([tx.get(quoteRef),tx.get(requestRef)]);
      if(!quote.exists||quote.data().customerId!==req.customer.id)throw fail('Checkout not found.',404);
      if(request.exists){const row=request.data();if(row.customerId!==req.customer.id||!row.customerAmountFlow)throw fail('Checkout not found.',404);if(row.status!=='cancelled'&&row.status!=='pending')throw fail('This checkout is processing or completed. Check with the shop before cancelling.');tx.update(requestRef,{status:'cancelled',paymentStatus:'cancelled',cancelledAt:Date.now(),cancelledBy:'customer'});}
      tx.update(quoteRef,{cancelledAt:Date.now()});
    });res.json({success:true,status:'cancelled'});
  }));
  const decisionHandler=counter=>wrap(async (req, res) => {
    if (!idOK(req.params.id) || !['confirm', 'cancel'].includes(req.body.decision)) throw fail('Choose a valid decision.', 400);
    const merchantId = counter?req.counter.merchantId:req.auth.profile.merchant_id;
    const actor={role:counter?'counter_staff':'merchant',id:counter?req.counter.id:req.auth.profile.id||merchantId,name:counter?req.counter.name:'Merchant'};
    await subscriptionAccess(merchantId, '/api/checkouts');
    const db = await database(), ref = db.collection('ae_shop_requests').doc(req.params.id);
    const result = await db.runTransaction(async tx => {
      if(counter){const [staff,settings]=await Promise.all([tx.get(db.collection('ae_counter_staff').doc(req.counter.id)),tx.get(db.collection('ae_counter_settings').doc(merchantId))]);const value=staff.data();if(!staff.exists||value.merchantId!==merchantId||value.enabled!==true||value.mustChangePassword||value.version!==req.counter.version||settings.data()?.enabled!==true)throw fail('Counter Staff access changed. Ask the merchant to review this checkout.',403);}
      const doc = await tx.get(ref), row = doc.data(); assertOwner(row, merchantId);
      if (row.status === 'completed') return { completed: true, row };
      if(row.automaticCheckout)throw fail('This checkout completes automatically. No shop confirmation is required.');
      if (row.status === 'cancelled') {
        if(req.body.decision==='cancel')return {cancelled:true,row};
        throw fail('This checkout was cancelled.');
      }
      if (req.body.decision === 'cancel') {
        if (row.status !== 'pending') throw fail('A processing checkout cannot be cancelled. Review the transaction first.');
        tx.update(ref, { status: 'cancelled', cancelledAt: Date.now() }); return { cancelled: true, row };
      }
      const interrupted = row.status === 'processing' && row.processingAt <= Date.now() - 2 * 60 * 1000;
      if (!['pending', 'needs_review'].includes(row.status) && !interrupted) throw fail('Checkout is being confirmed. Please refresh.');
      if (row.status === 'pending' && row.expiresAt <= Date.now()) throw fail('Checkout expired. Ask the customer to scan again.');
      tx.update(ref, { status: 'processing', processingAt: Date.now(), receiptConfirmedBy: actor.id,receiptConfirmedRole:actor.role });
      return { row };
    });
    if (result.completed || result.cancelled) return res.json({ success: true, status: result.completed ? 'completed' : 'cancelled' });
    try {
      const outcome = await checkout({ ...result.row, requestId: ref.id,receiptActor:actor });
      if (outcome.status >= 400 || outcome.body?.success !== true) {
        // Never unlock an uncertain operation into a fresh checkout. Retrying
        // this same request uses the same atomic purchase key.
        await ref.update({ status: 'needs_review', lastError: outcome.body?.error || 'Checkout needs review.' });
        return res.status(outcome.status >= 400 ? outcome.status : 503).json({ error: outcome.body?.error || 'Checkout needs review. Retry this same request.' });
      }
      const orderId=outcome.body.purchase?.order_id || outcome.body.purchase?.id || null;
      await db.runTransaction(async tx=>{const saved=await tx.get(ref);if(saved.data()?.status==='completed')return;tx.update(ref,{ status: 'completed', paymentStatus: 'paid', paymentConfirmedBy: actor.role,paymentConfirmedById:actor.id, paidAt: Date.now(), finishedAt: Date.now(),orderId });if(counter)tx.set(db.collection('ae_counter_activity').doc(merchantId).collection('events').doc(ref.id),{action:'payment_received',actorRole:actor.role,staffId:actor.id,staffName:actor.name,requestId:ref.id,customerName:result.row.customerName||'Customer',customerCode:result.row.customerCode,...result.row.quote,amount:result.row.amount,orderId,paymentStatus:'paid',createdAt:Date.now()});});
      res.json({ success: true, status: 'completed' });
    } catch (e) {
      await ref.update({ status: 'needs_review', lastError: 'Confirmation interrupted. Retry this same request.' });
      throw e;
    }
  });
  app.post('/api/merchant/amount-checkouts/:id/decision',auth,merchantRole,decisionHandler(false));
  if(staffAuth&&staffReady)app.post('/api/counter/amount-checkouts/:id/decision',staffAuth,staffReady,decisionHandler(true));
}
module.exports = { register, assertOwner, lockKey, TTL };
