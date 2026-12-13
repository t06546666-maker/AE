const crypto = require('node:crypto');
const { readCatalog } = require('./subscription-catalog.cjs');
async function readPucPlan(database, category) {
  const plan = (await readCatalog(database)).find(p => p.id === 'automation');
  if (!plan || !plan.active || (plan.categories.length && !plan.categories.some(c => c.toLowerCase() === String(category || '').toLowerCase()))) {
    throw Object.assign(Error('The Automation plan is not available for this shop. Contact AE support.'), { status: 409 });
  }
  return plan;
}
function planKey(plan) { return crypto.createHash('sha256').update(JSON.stringify([plan.id, plan.name, Math.round(plan.monthly * 100)])).digest('hex'); }
async function ensureProviderPlan(database, razorpay, plan) {
  const store = await database();
  const accountScope = razorpay.key_id ? crypto.createHash('sha256').update(razorpay.key_id).digest('hex').slice(0,16) : '';
  const ref = store.collection('ae_razorpay_plan_versions').doc(planKey(plan) + (accountScope ? '-' + accountScope : ''));
  const snapshot = await ref.get();
  let id = snapshot.exists ? snapshot.data().providerPlanId : null;
  let provider;
  if (id) provider = await razorpay.plans.fetch(id);
  else {
    provider = await razorpay.plans.create({ period: 'monthly', interval: 1, item: { name: plan.name, amount: Math.round(plan.monthly * 100), currency: 'INR' }, notes: { ae_catalog_plan: plan.id, ae_catalog_version: planKey(plan) } });
    id = provider.id;
  }
  if (!/^plan_[A-Za-z0-9]+$/.test(id || '') || Number(provider.item?.amount) !== Math.round(plan.monthly * 100) || provider.item?.currency !== 'INR' || provider.period !== 'monthly' || Number(provider.interval) !== 1) throw Object.assign(Error('The payment plan does not match the displayed monthly price. No checkout was opened.'), { status: 409 });
  if (!snapshot.exists) {
    const record = { providerPlanId: id, catalogPlanId: plan.id, version: planKey(plan), name: plan.name, amount: Math.round(plan.monthly * 100), createdAt: new Date().toISOString() };
    // Each created provider plan remains verifiable even when concurrent sign-ups provision the same version.
    await store.collection('ae_razorpay_plan_versions').doc(id).set(record);
    await ref.set(record);
  }
  return { id, version: planKey(plan) };
}
async function verifyCatalogSubscription(database, details, catalogPlanId = 'automation') {
  const version = String(details.notes?.ae_catalog_version || '');
  if (!/^[a-f0-9]{64}$/.test(version)) return false;
  const store = await database();
  if (!/^plan_[A-Za-z0-9]+$/.test(details.plan_id || '')) return false;
  let snapshot = await store.collection('ae_razorpay_plan_versions').doc(details.plan_id).get();
  if (!snapshot.exists) snapshot = await store.collection('ae_razorpay_plan_versions').doc(version).get();
  const record = snapshot.exists ? snapshot.data() : null;
  return Boolean(record && record.catalogPlanId === catalogPlanId && (!record.version || record.version === version) && record.providerPlanId === details.plan_id && Number(record.amount) === Number(details.notes?.monthly_amount_paise));
}
module.exports = { readPucPlan, ensureProviderPlan, verifyCatalogSubscription, planKey };
