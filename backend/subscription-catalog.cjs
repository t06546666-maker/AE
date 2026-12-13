const KEY = 'merchant_subscription_catalog';
const DEFAULT_PLANS = [
  { id: 'basic', name: 'Auto', monthly: 199 },
  { id: 'plus', name: 'Plus', monthly: 299 },
  { id: 'automation', name: 'Automation', monthly: 349 },
  { id: 'extreme', name: 'Automation Plus', monthly: 499 },
].map(plan => ({ ...plan, active: true, benefits: [], categories: ['automation', 'extreme'].includes(plan.id) ? ['Polution Testing centre', 'Beauty & Salon', 'Beauty Care And Makeup Studio'] : [], paymentUrl: '' }));

function validatePlans(plans) {
  if (!Array.isArray(plans) || !plans.length || plans.length > 20) throw Error('Provide between 1 and 20 plans.');
  const ids = new Set();
  return plans.map(plan => {
    const id = String(plan.id || '').trim();
    const name = String(plan.name || '').trim();
    const monthly = Number(plan.monthly);
    const paymentUrl = String(plan.paymentUrl || '').trim();
    if (!/^[a-z0-9_-]{1,60}$/.test(id) || ids.has(id) || !name || name.length > 100 || !Number.isFinite(monthly) || monthly <= 0 || monthly > 100000) throw Error('Plan IDs must be unique and prices must be positive.');
    if (paymentUrl && !/^https:\/\/(rzp\.io|rzp\.to|razorpay\.com)(\/|$)/i.test(paymentUrl)) throw Error('Use an HTTPS Razorpay payment link.');
    ids.add(id);
    const list = value => Array.isArray(value) ? [...new Set(value.map(x => String(x).trim()).filter(Boolean))].slice(0, 40) : [];
    const features = Array.isArray(plan.features) ? list(plan.features).filter(f => ['crm', 'sales', 'promotions', 'coupons', 'reports', 'automation'].includes(f)) : ['crm', 'sales', 'promotions', 'coupons', 'reports', ...(['automation','extreme'].includes(id) ? ['automation'] : [])];
    return { id, name, monthly: Math.round(monthly * 100) / 100, active: plan.active !== false, benefits: list(plan.benefits), categories: list(plan.categories), paymentUrl, features };
  });
}

async function readCatalog(database) {
    const store = await database();
    const snapshot = await store.collection('ae_server_settings').doc(KEY).get();
    return validatePlans(snapshot.exists ? snapshot.data().plans : DEFAULT_PLANS);
}
function registerSubscriptionCatalog(app, { db, database, auth, adminRole }) {
  app.get('/api/subscription-catalog', auth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!['admin', 'merchant'].includes(req.auth.profile.role)) return res.status(403).json({ error: 'Merchant or admin access required.' });
    try {
      let plans = await readCatalog(database);
      if (req.auth.profile.role !== 'admin') {
        const shop = await db.from('active_merchants').select('merchant_categories(name)').eq('id', req.auth.profile.merchant_id).maybeSingle();
        if (shop.error) throw Error('Could not load the shop category.');
        const category = String(shop.data?.merchant_categories?.name || '').toLowerCase();
        plans = plans.filter(p => p.active && (!p.categories.length || p.categories.some(c => c.toLowerCase() === category)));
      }
      res.json({ plans, currency: 'INR', interval: 'monthly', taxInclusive: true });
    } catch (e) { res.status(503).json({ error: e.message }); }
  });
  app.put('/api/subscription-catalog', auth, adminRole, async (req, res) => {
    let plans;
    try { plans = validatePlans(req.body.plans); } catch (e) { return res.status(400).json({ error: e.message }); }
    try {
      const store = await database();
      await store.collection('ae_server_settings').doc(KEY).set({ plans, updatedAt: new Date().toISOString(), updatedBy: req.auth.profile.id });
      res.json({ success: true, plans });
    } catch { res.status(503).json({ error: 'Could not save subscription plans. Please retry.' }); }
  });
}
module.exports = { KEY, DEFAULT_PLANS, validatePlans, readCatalog, registerSubscriptionCatalog };
