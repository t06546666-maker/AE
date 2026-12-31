const crypto = require('node:crypto');
const { readCatalog } = require('./subscription-catalog.cjs');
const { ensureProviderPlan, verifyCatalogSubscription } = require('./puc-plan-catalog.cjs');
const DAY = 86400000;
const FEATURES = ['crm','sales','promotions','coupons','reports','automation'];
const DEFAULT_POLICY = { enforcementEnabled: false, trialDays: 7, graceDays: 3, trialFeatures: FEATURES, protectedFeatures: FEATURES, rolloutAt: null };
const time = value => typeof value === 'number' ? value : Date.parse(value || '') || 0;
function accessState(policy, account, createdAt, now = Date.now()) {
  const trialStart = Math.max(time(createdAt), time(policy.rolloutAt));
  const trialUntil = trialStart + policy.trialDays * DAY;
  const paidUntil = time(account.paidUntil);
  const renewalExpected=account.subscriptionId&&!account.cancelAtEnd&&!['cancelled','completed','expired'].includes(account.providerStatus);
  const graceUntil = account.renewalFailed || renewalExpected ? paidUntil + policy.graceDays * DAY : 0;
  const status = paidUntil > now ? 'active' : graceUntil > now ? 'grace' : trialUntil > now ? 'trial' : 'expired';
  return { status, locked: policy.enforcementEnabled && status === 'expired' && policy.protectedFeatures.length === FEATURES.length, paidUntil: paidUntil || null, trialUntil, graceUntil: graceUntil || null, features: status === 'trial' ? policy.trialFeatures : account.features || [], enforcementEnabled: policy.enforcementEnabled, planName: account.planName || null, planId: account.planId || null, amount: account.amount || null, providerStatus: account.providerStatus || null, subscriptionId: account.subscriptionId || null, cancelAtEnd: Boolean(account.cancelAtEnd), pendingPlan: account.pendingPlan || null };
}
function featureForPath(path) {
  if (/puc|salon|expiry|renewal/.test(path)) return 'automation';
  if (/coupon/.test(path)) return 'coupons';
  if (/offer|banner|poster|promot/.test(path)) return 'promotions';
  if (/report|export|dashboard|history/.test(path)) return 'reports';
  if (/checkout|purchase|order|counter|product-list/.test(path)) return 'sales';
  return 'crm';
}
function exemptPath(path) {
  if (path === '/api/profile/deletion-request') return true;
  return /^\/api\/(auth|legal|merchant\/subscription)(\/|$)/.test(path) || path === '/api/subscription-catalog' || path === '/api/merchant/puc/subscription' || /^\/api\/(support|profile\/preferences)(\/|$)/.test(path);
}
function createMerchantSubscriptions({ db, database, razorpay, publicKey, webhookSecret, now = () => Date.now() }) {
  const secret = () => webhookSecret ? webhookSecret() : process.env.RAZORPAY_SUBSCRIPTIONS_WEBHOOK_SECRET || process.env.RAZORPAY_PUC_WEBHOOK_SECRET;
  const available = () => Boolean(razorpay && publicKey && secret());
  const paymentMode = String(publicKey||'').startsWith('rzp_test_') ? 'test' : 'live';
  const records = paymentMode==='test' ? 'ae_merchant_subscriptions_test' : 'ae_merchant_subscriptions';
  let policyCache, policyCacheUntil = 0;
  async function readPolicy() {
    if(policyCache && now()<policyCacheUntil)return policyCache;
    const store = await database(); const snap = await store.collection('ae_server_settings').doc('merchant_subscription_policy').get();
    policyCache={ ...DEFAULT_POLICY, ...(snap.exists ? snap.data() : {}) };policyCacheUntil=now()+30000;return policyCache;
  }
  async function shopFor(id) {
    const result = await db.from('active_merchants').select('id,name,created_at,merchant_categories(name)').eq('id',id).maybeSingle();
    if (result.error || !result.data) throw Object.assign(Error('Merchant subscription details are unavailable.'), { status: 503 });
    return result.data;
  }
  async function accountFor(id) {
    const store = await database(), snap = await store.collection(records).doc(id).get();
    const account = snap.exists ? snap.data() : {};
    if (paymentMode!=='test' && !account.paidUntil && !account.subscriptionId) {
      const legacy = await db.from('merchants').select('puc_subscription_expires_at,puc_subscription_id,puc_subscription_status').eq('id',id).maybeSingle();
      if (legacy.error) throw Object.assign(Error('Could not verify existing paid access.'), { status: 503 });
      if (time(legacy.data?.puc_subscription_expires_at)) return { ...account, paidUntil: time(legacy.data.puc_subscription_expires_at), planId: 'automation', planName: 'Existing PUC Automation', features: FEATURES, subscriptionId:legacy.data.puc_subscription_id,providerStatus:legacy.data.puc_subscription_status,cancelAtEnd:Boolean(account.legacyCancelAtEnd)||['cancelled','completed'].includes(legacy.data.puc_subscription_status),legacy: true };
    }
    return account;
  }
  async function status(id) {
    const [policy, shop, account] = await Promise.all([readPolicy(),shopFor(id),accountFor(id)]);
    return { ...accessState(policy,account,shop.created_at,now()), autopayAvailable: available(), paymentMode, legacy: Boolean(account.legacy) };
  }
  async function authorize(id, path) {
    if (!id || exemptPath(path)) return;
    const policy = await readPolicy();
    if (!policy.enforcementEnabled) return;
    const [shop, account] = await Promise.all([shopFor(id),accountFor(id)]);
    const state = accessState(policy,account,shop.created_at,now()), feature = featureForPath(path);
    if (!policy.protectedFeatures.includes(feature)) return;
    const expired=state.status==='expired';
    if (expired || !state.features.includes(feature)) throw Object.assign(Error(expired ? 'Your subscription has expired. Renew your plan to continue.' : 'This feature is not included in your current plan.'), { status: 402, code: expired ? 'SUBSCRIPTION_REQUIRED' : 'PLAN_FEATURE_REQUIRED', subscription: state });
  }
  async function getPlan(id, shop) {
    const plan = (await readCatalog(database)).find(p => p.id === id);
    const category = String(shop.merchant_categories?.name || '').toLowerCase();
    if (!plan || !plan.active || (plan.categories.length && !plan.categories.some(c => c.toLowerCase() === category))) throw Object.assign(Error('This plan is not available for your shop.'), { status: 409 });
    return plan;
  }
  async function start(id, userId, body) {
    if (!available()) throw Object.assign(Error('AutoPay setup is not connected. No payment was started.'), { status: 503 });
    const shop = await shopFor(id), plan = await getPlan(body.planId,shop);
    if (Number(body.expectedAmount) !== plan.monthly || body.expectedName !== plan.name) throw Object.assign(Error('Plan details changed. Refresh and review the price.'), { status: 409 });
    const prior = await accountFor(id);
    if (time(prior.paidUntil) > now()) throw Object.assign(Error('Your plan is active. Schedule a change for the next renewal instead.'), { status: 409 });
    if(prior.subscriptionId&&!['created','authenticated','cancelled','completed','expired'].includes(prior.providerStatus))throw Object.assign(Error('An AutoPay mandate already exists. Stop its future renewals before starting a new subscription.'),{status:409});
    const store = await database(), ref = store.collection(records).doc(id);
    const attempt = crypto.randomUUID();
    const existing = await store.runTransaction(async tx => {
      const snap = await tx.get(ref), row = snap.exists ? snap.data() : {};
      if (row.subscriptionId && ['created','authenticated'].includes(row.providerStatus)) return row;
      if (time(row.creationLeaseUntil) > now()) throw Object.assign(Error('Subscription setup is already in progress. Please retry shortly.'), { status: 409 });
      tx.set(ref,{ creationAttempt:attempt, creationLeaseUntil:now()+120000 },{merge:true}); return null;
    });
    if (existing) {
      if (existing.planId !== plan.id || existing.amount !== plan.monthly || existing.planName !== plan.name) throw Object.assign(Error('Cancel the pending AutoPay setup before choosing a different plan.'), { status: 409 });
      const sub = await razorpay.subscriptions.fetch(existing.subscriptionId);
      if (!['created','authenticated'].includes(sub.status)) throw Object.assign(Error('The pending mandate changed. Refresh your subscription status.'), {status:409});
      return { key:publicKey, subscription:{id:sub.id,planName:existing.planName,amount:existing.amount,name:shop.name} };
    }
    let sub;
    try {
      const provider = await ensureProviderPlan(database,razorpay,plan);
      sub = await razorpay.subscriptions.create({ plan_id:provider.id,total_count:120,customer_notify:1,notes:{ merchant_id:id,merchant_user_id:userId,ae_billing_scope:'merchant',ae_catalog_plan:plan.id,ae_catalog_version:provider.version,monthly_amount_paise:String(Math.round(plan.monthly*100)) } });
      if (!sub?.id || sub.plan_id !== provider.id) throw Error('Unexpected payment provider response.');
      await store.runTransaction(async tx => {
        const snap=await tx.get(ref); if(snap.data()?.creationAttempt!==attempt)throw Error('Subscription setup changed.');
        tx.set(ref,{ merchantId:id,subscriptionId:sub.id,providerStatus:sub.status||'created',planId:plan.id,planName:plan.name,amount:plan.monthly,features:plan.features,benefits:plan.benefits,providerPlanId:provider.id,version:provider.version,paidUntil:0,creationLeaseUntil:0,renewalFailed:false,cancelAtEnd:false,pendingPlan:null },{merge:true});
      });
      return {key:publicKey,subscription:{id:sub.id,planName:plan.name,amount:plan.monthly,name:shop.name}};
    } catch (e) {
      if (sub?.id) { try { await razorpay.subscriptions.cancel(sub.id,false); } catch {} }
      await store.runTransaction(async tx=>{const snap=await tx.get(ref);if(snap.data()?.creationAttempt===attempt)tx.set(ref,{creationLeaseUntil:0},{merge:true});});
      throw e;
    }
  }
  async function cancel(id) {
    const store=await database(),ref=store.collection(records).doc(id),row=await accountFor(id);
    if(!row.subscriptionId)throw Object.assign(Error('No current AutoPay subscription was found.'),{status:409});
    const details=await razorpay.subscriptions.fetch(row.subscriptionId);
    if(details.notes?.merchant_id!==id)throw Error('Subscription ownership could not be verified.');
    const atEnd=time(row.paidUntil)>now();
    if(!['cancelled','completed','expired'].includes(details.status))await razorpay.subscriptions.cancel(row.subscriptionId,atEnd);
    await ref.set(row.legacy?{legacyCancelAtEnd:true}:{cancelAtEnd:true,providerStatus:atEnd?details.status:'cancelled',pendingPlan:null},{merge:true});
    return {success:true,paidUntil:row.paidUntil||null};
  }
  async function change(id, body) {
    const shop=await shopFor(id),plan=await getPlan(body.planId,shop),store=await database(),ref=store.collection(records).doc(id),snap=await ref.get(),row=snap.exists?snap.data():{};
    if(!row.subscriptionId||time(row.paidUntil)<=now()||row.cancelAtEnd)throw Object.assign(Error('An active AutoPay subscription is required to schedule a plan change.'),{status:409});
    if(Number(body.expectedAmount)!==plan.monthly||body.expectedName!==plan.name)throw Object.assign(Error('Plan details changed. Refresh first.'),{status:409});
    if(plan.monthly<=Number(row.amount))throw Object.assign(Error('Choose a higher-priced plan to upgrade your subscription.'),{status:409});
    const details=await razorpay.subscriptions.fetch(row.subscriptionId);
    if(details.notes?.merchant_id!==id)throw Error('Subscription ownership could not be verified.');
    if(details.payment_method && details.payment_method!=='card')throw Object.assign(Error('This bank mandate requires a new authorization to change plans. Stop future AutoPay and choose the new plan after your paid period ends.'),{status:409});
    const provider=await ensureProviderPlan(database,razorpay,plan);
    const pending={planId:plan.id,planName:plan.name,amount:plan.monthly,features:plan.features,benefits:plan.benefits,providerPlanId:provider.id,version:provider.version};
    await ref.set({pendingPlan:pending},{merge:true});
    try { await razorpay.subscriptions.update(row.subscriptionId,{plan_id:provider.id,schedule_change_at:'cycle_end'}); }
    catch(e){await ref.set({pendingPlan:null},{merge:true});throw Object.assign(Error('The payment provider could not schedule this change. Your existing plan remains unchanged. A new mandate may be required after the paid period ends.'),{status:409});}
    return {success:true,effectiveAt:row.paidUntil};
  }
  async function webhook(req,res,next) {
    if(req.path.endsWith('/puc') && req.body?.payload?.subscription?.entity?.notes?.ae_billing_scope!=='merchant')return next();
    const signature=req.headers['x-razorpay-signature'],eventId=req.headers['x-razorpay-event-id'];
    if(!secret()||!req.rawBody||!razorpay)return res.sendStatus(503);
    const expected=crypto.createHmac('sha256',secret()).update(req.rawBody).digest('hex');
    if(typeof signature!=='string'||signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.sendStatus(401);
    if(typeof eventId!=='string'||!eventId||eventId.length>255)return res.sendStatus(400);
    const event=req.body?.event,entity=req.body?.payload?.subscription?.entity,payment=req.body?.payload?.payment?.entity;
    if(!['subscription.charged','subscription.activated','subscription.authenticated','subscription.pending','subscription.halted','subscription.cancelled','subscription.completed','subscription.resumed'].includes(event))return res.sendStatus(200);
    const sid=String(entity?.id||'');if(!/^sub_[A-Za-z0-9]+$/.test(sid))return res.sendStatus(400);
    try {
      const details=await razorpay.subscriptions.fetch(sid),id=details.notes?.merchant_id;
      if(!/^[-\da-f]{36}$/i.test(id||'')||details.notes?.ae_billing_scope!=='merchant')return res.sendStatus(400);
      const store=await database(),ref=store.collection(records).doc(id),eventRef=store.collection(paymentMode==='test'?'ae_subscription_events_test':'ae_subscription_events').doc(crypto.createHash('sha256').update(eventId).digest('hex'));
      let captured=null;
      if(event==='subscription.charged') {
        if(!/^pay_[A-Za-z0-9]+$/.test(payment?.id||''))return res.sendStatus(400);
        captured=await razorpay.payments.fetch(payment.id);
        if(captured.status!=='captured'||captured.currency!=='INR'||!captured.invoice_id)return res.sendStatus(400);
        const invoices=await razorpay.invoices.all({subscription_id:sid,payment_id:captured.id,count:100});
        if(!invoices.items?.some(invoice=>invoice.id===captured.invoice_id&&invoice.payment_id===captured.id&&invoice.status==='paid')||!(Math.min(Number(details.current_end),Number(entity.current_end))*1000>now()))return res.sendStatus(400);
      }
      await store.runTransaction(async tx=>{
        const [snapshot,seen]=await Promise.all([tx.get(ref),tx.get(eventRef)]);
        if(seen.exists)return;
        const row=snapshot.exists?snapshot.data():null;
        if(!row||row.subscriptionId!==sid)throw Object.assign(Error('Unknown subscription.'),{status:400});
        const terms=details.plan_id===row.pendingPlan?.providerPlanId?row.pendingPlan:row;
        if(details.plan_id!==terms.providerPlanId)throw Object.assign(Error('Unexpected plan.'),{status:400});
        const updates={providerStatus:details.status,updatedAt:now()};
        if(captured) {
          if(Number(captured.amount)!==Math.round(terms.amount*100))throw Object.assign(Error('Unexpected captured amount.'),{status:400});
          updates.paidUntil=Math.max(time(row.paidUntil),Math.min(Number(details.current_end),Number(entity.current_end))*1000);
          updates.renewalFailed=false;updates.lastPaymentId=captured.id;
          if(terms===row.pendingPlan)Object.assign(updates,terms,{pendingPlan:null});
        }
        if(['pending','halted'].includes(details.status))updates.renewalFailed=true;
        if(['cancelled','completed'].includes(details.status)){updates.cancelAtEnd=true;updates.renewalFailed=false;}
        tx.set(ref,updates,{merge:true});tx.set(eventRef,{eventId,event,subscriptionId:sid,merchantId:id,receivedAt:now()});
      });
      return res.sendStatus(200);
    }catch(e){return res.sendStatus(e.status||503);}
  }
  function register(app,{auth,merchantRole,adminRole}) {
    const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{res.json(await fn(req));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Subscription service is temporarily unavailable. Please retry.'});}};
    app.get('/api/merchant/subscription',auth,merchantRole,wrap(req=>status(req.auth.profile.merchant_id)));
    app.post('/api/merchant/subscription',auth,merchantRole,wrap(req=>start(req.auth.profile.merchant_id,req.auth.user.id,req.body)));
    app.post('/api/merchant/subscription/cancel',auth,merchantRole,wrap(req=>cancel(req.auth.profile.merchant_id)));
    app.post('/api/merchant/subscription/change',auth,merchantRole,wrap(req=>change(req.auth.profile.merchant_id,req.body)));
    app.get('/api/admin/subscription-policy',auth,adminRole,wrap(async()=>({...await readPolicy(),billing:{ready:available(),mode:paymentMode}})));
    app.post('/api/admin/subscription-plans/connect',auth,adminRole,wrap(async()=>{
      if(!available())throw Object.assign(Error('Connect the Razorpay credentials and webhook before provisioning plans.'),{status:503});
      const plans=await readCatalog(database),connected=[];
      for(const plan of plans){const provider=await ensureProviderPlan(database,razorpay,plan);connected.push({id:plan.id,name:plan.name,amount:plan.monthly,providerPlanId:provider.id});}
      return {success:true,mode:paymentMode,plans:connected};
    }));
    app.put('/api/admin/subscription-policy',auth,adminRole,wrap(async req=>{
      const value=req.body;
      if(typeof value.enforcementEnabled!=='boolean'||!Number.isInteger(value.trialDays)||value.trialDays<0||value.trialDays>90||!Number.isInteger(value.graceDays)||value.graceDays<0||value.graceDays>30||![value.trialFeatures,value.protectedFeatures].every(a=>Array.isArray(a)&&a.every(f=>FEATURES.includes(f))))throw Object.assign(Error('Invalid subscription access policy.'),{status:400});
      const store=await database(),ref=store.collection('ae_server_settings').doc('merchant_subscription_policy');
      const saved=await store.runTransaction(async tx=>{const snap=await tx.get(ref),prior={...DEFAULT_POLICY,...(snap.exists?snap.data():{})};const saved={enforcementEnabled:value.enforcementEnabled,trialDays:value.trialDays,graceDays:value.graceDays,trialFeatures:value.trialFeatures,protectedFeatures:value.protectedFeatures,rolloutAt:prior.rolloutAt||(value.enforcementEnabled?now():null),updatedAt:now(),updatedBy:req.auth.profile.id};tx.set(ref,saved);return saved;});policyCache=saved;policyCacheUntil=now()+30000;return saved;
    }));
    app.post('/api/webhooks/razorpay/subscriptions',webhook);
    app.post('/api/webhooks/razorpay/puc',webhook);
  }
  return {register,authorize,status,start,cancel,change,webhook,readPolicy,diagnostics:()=>({ready:available(),mode:paymentMode})};
}
module.exports={createMerchantSubscriptions,accessState,featureForPath,exemptPath,DEFAULT_POLICY,FEATURES};
