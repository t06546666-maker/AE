const { createHash } = require('node:crypto');
const SETTINGS = 'ae_campaign_discount_settings';
function money(value, max = 100000) {
  const n = Number(value);
  if (!['string','number'].includes(typeof value) || String(value).trim() === '' || value === null || typeof value === 'boolean' || !Number.isFinite(n) || n < 0 || n > max || Math.abs(n * 100 - Math.round(n * 100)) > 0.00001) throw Object.assign(Error('Enter a valid fixed rupee amount with up to two decimal places.'), { status: 400 });
  return Math.round(n * 100) / 100;
}
function applyDiscount(bill, shopDiscount, configured, minimumPurchase = 0) {
  const total = money(bill, 10000000), regularDiscount = money(shopDiscount, 10000000);
  if (regularDiscount > total) throw Object.assign(Error('Shop discount exceeds the bill.'), { status: 400 });
  const minimum = money(minimumPurchase, 10000000);
  const configuredAmount = money(configured);
  const campaignDiscount = total < minimum ? 0 : Math.min(configuredAmount, Math.round((total - regularDiscount) * 100) / 100);
  return { campaignDiscount, regularDiscount, payableBeforeCoupon: Math.round((total - regularDiscount - campaignDiscount) * 100) / 100 };
}
async function current(database, merchantId) {
  const db = await database(), snap = await db.collection(SETTINGS).doc('campaign').get();
  const settings = snap.data() || {}, shop = (settings.shops || []).find(row => row.merchantId === merchantId);
  return { enabled: settings.enabled === true && shop?.enabled === true, amount: shop?.amount ?? 0, minimumPurchase: shop?.minimumPurchase ?? settings.minimumPurchase ?? 0, revision: settings.revision || 0 };
}
async function prepare({ database, merchantId, operationKey, bill, regularDiscount, context, expectedRevision }) {
  if (!operationKey) throw Object.assign(Error('Refresh the checkout and retry.'), { status: 400 });
  const db = await database(), key = createHash('sha256').update(merchantId + ':' + operationKey).digest('hex');
  const ref = db.collection('ae_campaign_checkout_quotes').doc(key);
  const signature = createHash('sha256').update(JSON.stringify([merchantId, bill, regularDiscount, context])).digest('hex');
  return db.runTransaction(async tx => {
    const [previous, config] = await Promise.all([tx.get(ref), tx.get(db.collection(SETTINGS).doc('campaign'))]);
    if (previous.exists) {
      if (previous.data().signature !== signature) throw Object.assign(Error('Checkout key already used for different details.'), { status: 409 });
      return previous.data().quote;
    }
    const settings = config.data() || {}, row = (settings.shops || []).find(shop => shop.merchantId === merchantId);
    if (expectedRevision !== undefined && Number(expectedRevision) !== Number(settings.revision || 0)) throw Object.assign(Error('Campaign discount changed. Review the checkout again.'), { status: 409 });
    const quote = { ...applyDiscount(bill, regularDiscount, settings.enabled === true && row?.enabled === true ? row.amount : 0, row?.minimumPurchase ?? settings.minimumPurchase ?? 0), revision: settings.revision || 0 };
    tx.set(ref, { merchantId, signature, quote, createdAt: new Date().toISOString() });
    return quote;
  });
}
function register(app, { auth, adminRole, merchantRole, database, supabase }) {
  const wrap = fn => async (req, res) => { res.set('Cache-Control', 'no-store'); try { await fn(req, res); } catch (e) { res.status(e.status || 503).json({ error: e.status ? e.message : 'Campaign discounts are unavailable. Retry.' }); } };
  app.get('/api/merchant/campaign-discount', auth, merchantRole, wrap(async (req, res) => res.json(await current(database, req.auth.profile.merchant_id))));
  app.get('/api/admin/campaign-discounts', auth, adminRole, wrap(async (_req, res) => {
    const db = await database(), config = await db.collection(SETTINGS).doc('campaign').get();
    const merchants = await supabase.from('active_merchants').select('id,name').order('name');
    if (merchants.error) throw merchants.error;
    res.json({ settings: config.data() || { enabled: false, shops: [], revision: 0 }, merchants: merchants.data || [] });
  }));
  app.put('/api/admin/campaign-discounts', auth, adminRole, wrap(async (req, res) => {
    const fail = message => { throw Object.assign(Error(message), { status: 400 }); };
    if (typeof req.body.enabled !== 'boolean' || !Array.isArray(req.body.shops) || req.body.shops.length > 500) fail('Choose campaign status and valid shops.');
    const ids = new Set();
    const rows = req.body.shops.map(row => {
      if (!/^[a-f0-9-]{36}$/i.test(row.merchantId) || ids.has(row.merchantId) || typeof row.enabled !== 'boolean') fail('Choose each shop only once.');
      ids.add(row.merchantId);
      return { merchantId: row.merchantId, enabled: row.enabled, amount: money(row.amount), ...(row.minimumPurchase === undefined ? {} : {minimumPurchase:row.minimumPurchase===null?null:money(row.minimumPurchase,10000000)}) };
    });
    const merchants = ids.size ? await supabase.from('active_merchants').select('id,name').in('id', [...ids]) : { data: [] };
    if (merchants.error || merchants.data.length !== ids.size) fail('A selected shop is unavailable.');
    const db = await database(), ref = db.collection(SETTINGS).doc('campaign');
    await db.runTransaction(async tx => {
      const old = (await tx.get(ref)).data() || {};
      if (Number(req.body.revision) !== Number(old.revision || 0)) throw Object.assign(Error('Settings changed. Refresh before saving.'), { status: 409 });
      const minimumPurchase = money(req.body.minimumPurchase === undefined ? old.minimumPurchase ?? 0 : req.body.minimumPurchase, 10000000);
      // Older Admin clients omit per-shop minimums. Preserve those overrides
      // on save; an explicit null restores the shared minimum for that shop.
      const shops=rows.map(({minimumPurchase:shopMinimum,...row})=>{
        const value=shopMinimum===undefined?(old.shops||[]).find(s=>s.merchantId===row.merchantId)?.minimumPurchase:shopMinimum;
        return {...row,...(value==null?{}:{minimumPurchase:money(value,10000000)}),name:merchants.data.find(m=>m.id===row.merchantId).name};
      });
      const next = { enabled: req.body.enabled, minimumPurchase, shops, revision: Number(old.revision || 0) + 1, updatedAt: new Date().toISOString(), updatedBy: req.auth.profile.id };
      tx.set(ref, next);
      tx.set(db.collection('ae_campaign_discount_audit').doc(), { ...next, previousRevision: old.revision || 0 });
    });
    res.json({ success: true });
  }));
}
module.exports = { money, applyDiscount, current, prepare, register };
