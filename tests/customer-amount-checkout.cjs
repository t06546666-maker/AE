const assert = require('node:assert/strict');
const fs = require('node:fs');
const { register, lockKey } = require('../backend/customer-amount-checkout.cjs');
const SHOP = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', TOKEN = 'a'.repeat(48);
const docs = new Map(), routes = {}; let seq = 0, serial = Promise.resolve(), balance = 200, purchases = 0, pushes = 0, failure = false;
const snapshot = path => ({ exists: docs.has(path), data: () => structuredClone(docs.get(path)) });
const write = (path, value, merge) => docs.set(path, structuredClone(merge ? { ...docs.get(path), ...value } : value));
const ref = path => ({ path, id: path.split('/').at(-1), get: async () => snapshot(path), set: async value => write(path, value), update: async value => write(path, value, true),collection:name=>({doc:id=>ref(path+'/'+name+'/'+id)}) });
const db = { collection: name => ({ doc: id => ref(name + '/' + (id || String(++seq).padStart(20, '0'))) }), runTransaction(fn) {
  const job = serial.then(async () => { const writes = []; const value = await fn({ get: async r => snapshot(r.path), set: (r,v) => writes.push([r.path,v]), update: (r,v) => writes.push([r.path,v,true]) }); writes.forEach(args => write(...args)); return value; }); serial = job.catch(() => {}); return job;
} };
const supabase = { from(table) { let id; return { select() { return this; }, eq(_, value) { id = value; return this; }, async maybeSingle() { return { data: table === 'customers' ? { id, customer_code: 'C001', reward_points: balance } : { id, name: 'AE Test Shop',earn_points_per_100:10,redeem_discount_per_100:10,redeem_discount_type:'percentage' } }; } }; } };
const staffAuth=()=>{},staffReady=()=>{},auth = () => {}, merchantRole = () => {}, customerAuth = () => {}, reserveArgs = [], purchaseKeys = new Set();
register({ post(path, ...handlers) { routes[path] = handlers; } }, {
  database: async () => db, supabase, auth, merchantRole, customerAuth,staffAuth,staffReady,
  discount: (amount, type, value) => ({ amount: Math.min(amount, Math.round((type === 'flat' ? value : amount * value / 100) * 100) / 100) }),
  points: (amount, rate) => Math.min(100, Math.floor(amount * rate / 100)), subscriptionAccess: async () => {}, reserve: async value => { reserveArgs.push(value); },
  checkout: async row => {
    if (!purchaseKeys.has(row.requestId)) { purchases++; purchaseKeys.add(row.requestId); }
    if (failure) return { status: 503, body: { error: 'Purchase recorded; retry this request.' } };
    return { status: 201, body: { success: true, purchase: { order_id: 'order-' + row.requestId } } };
  }, push: async () => { pushes++; return { accepted: 1 }; }, background: fn => void fn(),
});
const PREVIEW = '/api/customer/amount-checkouts/preview', SELECT = '/api/customer/amount-checkouts/:id/select', DECIDE = '/api/merchant/amount-checkouts/:id/decision';
async function call(path, req) { const res = { code: 200, set() {}, status(n) { this.code = n; return this; }, json(value) { this.body = value; return this; } }; await routes[path].at(-1)(req, res); return res; }
const customer = { customer: { id: 'customer' } }, merchant = { auth: { profile: { merchant_id: SHOP, id: 'owner' } } };
const preview = overrides => call(PREVIEW, { ...customer, body: { merchantId: SHOP, token: TOKEN, action: 'combined', amount: 200, ...overrides } });
const select = (id, method = 'cash', who = customer) => call(SELECT, { ...who, params: { id }, body: { method } });
const decide = (id, decision = 'confirm', who = merchant) => call(DECIDE, { ...who, params: { id }, body: { decision } });
(async () => {
  docs.set('ae_shop_qr/' + SHOP, { token: TOKEN });
  docs.set('ae_counter_settings/' + SHOP, { enabled: true, pointsPer100: 10, discountType: 'percentage', discountValue: 10, minimumBillAmount: 10 });
  docs.set('ae_campaign_discount_settings/campaign', { enabled: true, revision: 1, shops: [{ merchantId: SHOP, enabled: true, amount: 20 }] });
  assert.equal(routes[PREVIEW][0], customerAuth); assert.equal(routes[SELECT][0], customerAuth); assert.equal(routes[DECIDE][0], auth); assert.equal(routes[DECIDE][1], merchantRole);
  assert.equal((await preview({ token: 'b'.repeat(48) })).code, 400);
  for (const amount of [0, -1, '100.123', 10000001, '', true]) assert.equal((await preview({ amount })).code, 400);
  balance = 99; assert.equal((await preview()).code, 400); balance = 200;
  let result = await preview(); assert.equal(result.code, 200); const draft = result.body.checkout;
  assert.equal(draft.quote.payable, 160); assert.equal(draft.quote.pointsToRedeem, 100); assert.equal(purchases, 0); assert.equal(pushes, 0);
  result = await preview({ action: 'earn' }); assert.equal(result.body.checkout.quote.payable, 180); assert.equal(result.body.checkout.quote.pointsToRedeem, 0);
  assert.equal((await select(draft.id, 'cash', { customer: { id: 'intruder' } })).code, 404);
  assert.equal((await select(draft.id, 'card')).code, 400);
  const pair = await Promise.all([select(draft.id), select(draft.id)]); pair.forEach(r => assert.ok([200,201].includes(r.code)));
  assert.equal(docs.get('ae_shop_requests/' + draft.id).paymentStatus, 'pending'); assert.equal(purchases, 0); assert.equal(pushes, 1);
  assert.equal((await select(draft.id, 'upi')).code, 409);
  const duplicateDraft = (await preview()).body.checkout; assert.equal((await select(duplicateDraft.id)).code, 409, 'cannot replace an active checkout');
  assert.equal((await decide(draft.id, 'confirm', { auth: { profile: { merchant_id: OTHER } } })).code, 404); assert.equal(purchases, 0);
  const confirmations = await Promise.all([decide(draft.id), decide(draft.id)]); assert.ok(confirmations.some(r => r.code === 200)); assert.equal(purchases, 1);
  assert.equal(docs.get('ae_shop_requests/' + draft.id).paymentStatus, 'paid'); assert.equal(docs.get('ae_shop_requests/' + draft.id).paymentConfirmedBy, 'merchant');
  assert.equal((await decide(draft.id)).code, 200); assert.equal(purchases, 1);
  assert.equal((await select(duplicateDraft.id, 'upi')).code, 201); assert.equal(purchases, 1, 'UPI selection is not payment proof');
  failure = true; assert.equal((await decide(duplicateDraft.id)).code, 503); assert.equal(docs.get('ae_shop_requests/' + duplicateDraft.id).status, 'needs_review');
  assert.equal((await decide(duplicateDraft.id, 'cancel')).code, 409); failure = false;
  assert.equal((await decide(duplicateDraft.id)).code, 200); assert.equal(purchases, 2, 'uncertain retry uses the same operation');
  const cancelled = (await preview()).body.checkout; await select(cancelled.id); assert.equal((await decide(cancelled.id, 'cancel')).code, 200); assert.equal((await decide(cancelled.id)).code, 409); assert.equal(purchases, 2);
  const expired = (await preview()).body.checkout; docs.get('ae_customer_checkout_quotes/' + expired.id).expiresAt = 1; assert.equal((await select(expired.id)).code, 409);
  const crashed = (await preview()).body.checkout; await select(crashed.id); Object.assign(docs.get('ae_shop_requests/' + crashed.id), { status: 'processing', processingAt: Date.now() - 121000 }); assert.equal((await decide(crashed.id)).code, 200);
  assert.equal(docs.get('ae_shop_request_locks/' + lockKey('customer', SHOP)).requestId, crashed.id);
  const COUNTER='/api/counter/amount-checkouts/:id/decision',CANCEL='/api/customer/amount-checkouts/:id/cancel';
  assert.equal(routes[COUNTER][0],staffAuth);assert.equal(routes[COUNTER][1],staffReady);
  const counter={counter:{id:'staff',merchantId:SHOP,version:1,name:'Counter'}};
  docs.set('ae_counter_staff/staff',{merchantId:SHOP,enabled:true,version:1,mustChangePassword:false});
  const staffDraft=(await preview()).body.checkout;await select(staffDraft.id);
  const cp=()=>call(COUNTER,{...counter,params:{id:staffDraft.id},body:{decision:'confirm'}});
  docs.get('ae_counter_staff/staff').enabled=false;assert.equal((await cp()).code,403);docs.get('ae_counter_staff/staff').enabled=true;
  docs.get('ae_counter_settings/'+SHOP).enabled=false;assert.equal((await cp()).code,403);docs.get('ae_counter_settings/'+SHOP).enabled=true;
  const oldPurchases=purchases;const both=await Promise.all([cp(),decide(staffDraft.id)]);assert.ok(both.some(r=>r.code===200));assert.equal(purchases,oldPurchases+1);assert.equal((await cp()).code,200);assert.equal(purchases,oldPurchases+1);assert.equal(docs.get('ae_shop_requests/'+staffDraft.id).paymentConfirmedBy,'counter_staff');assert.ok(docs.has('ae_counter_activity/'+SHOP+'/events/'+staffDraft.id));
  const cancelDraft=(await preview()).body.checkout;assert.equal((await call(CANCEL,{...customer,params:{id:cancelDraft.id}})).code,200);assert.equal((await select(cancelDraft.id)).code,409);
  const cancelSelected=(await preview()).body.checkout;await select(cancelSelected.id);assert.equal((await call(CANCEL,{customer:{id:'other'},params:{id:cancelSelected.id}})).code,404);assert.equal((await call(CANCEL,{...customer,params:{id:cancelSelected.id}})).code,200);assert.equal((await decide(cancelSelected.id)).code,409);
  const server = fs.readFileSync('server.js','utf8');
  assert.ok(server.includes("operationKey: 'customer-payment-' + args.requestId")); assert.ok(server.includes('campaignDiscount>0 || Boolean(req.customerAmountReceipt || req.body.ruleLockId || req.checkoutRulesSnapshot)'));
  assert.ok(server.includes("paymentConfirmedBy: req.customerAmountReceipt.actorRole||'merchant'")); assert.ok(server.includes('dismissed: Boolean(req.customerAmountReceipt)'));
  assert.ok(fs.readFileSync('backend/shop-checkout-requests.cjs','utf8').includes("if(row?.customerAmountFlow)throw"));
  console.log('PASS: server pricing, 100-point rule, pending cash/UPI, owner-only receipt, concurrent/uncertain retries, cancellation, expiry.');
})().catch(e => { console.error(e); process.exitCode = 1; });
