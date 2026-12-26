const assert = require('node:assert/strict'), fs = require('node:fs');
const source = fs.readFileSync('server.js','utf8');
const functionSource = source.slice(source.indexOf('async function runMerchantCheckout('), source.indexOf("app.post('/api/checkouts', requireAuth, requireRole('merchant'), runMerchantCheckout)"));
const records = new Map(), operations = new Map(); let deductions = 0, minimum = 10,cashInserts=0;
const snap = key => ({ exists: records.has(key), data: () => structuredClone(records.get(key)) });
const database = { collection: name => ({ doc: id => ({ key: name + '/' + id,get:async()=>snap(name+'/'+id) }) }), runTransaction: async fn => fn({ get: async ref => snap(ref.key), set: (ref,value) => records.set(ref.key,value) }) };
const supabaseAdmin = { from: table => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: table === 'customers' ? { id: 'customer', reward_points: 500 } : table === 'active_merchants' ? { name: 'AE Test' } : { reward_points: 500 } }), insert: async () => {cashInserts++;return{error:null}} }) };
const handler = new Function('deps', `const {merchantBilling,require,cleanText,supabaseAdmin,redemptionMinimumBill,getMerchantRewardSettings,redemptionDiscount,checkoutBillDatabase,processPurchase,pushToCustomer,pushToMerchant,pushToRole,notifyAdminCouponRedemption}=deps;${functionSource};return runMerchantCheckout;`)({
  merchantBilling: { authorize: async () => {} }, require: name => require('../' + name.replace('./','')), cleanText: v => String(v || ''), supabaseAdmin,
  redemptionMinimumBill: async () => minimum, getMerchantRewardSettings: async () => ({ redeem_discount_per_100: 10 }), redemptionDiscount: (bill,type,value) => ({ type,value,amount: type === 'flat' ? value : bill * value / 100 }), checkoutBillDatabase: async () => database,
  processPurchase: async (params,key,redemption,atomic) => {
    assert.equal(atomic,true,'every new receipt requires the idempotent atomic purchase');
    if (!operations.has(key)) { deductions += redemption ? 100 : 0; operations.set(key,{ data: [{ order_id: 'order-' + key, customer_id: 'customer', points_earned: 20 }], error: null, redemption: redemption ? { id: 'redemption-' + key } : null }); }
    return operations.get(key);
  }, pushToCustomer: async () => {}, pushToMerchant: async () => {}, pushToRole: async () => {}, notifyAdminCouponRedemption: async () => {},
});
async function run(method,key,receipt=true,automaticCheckout=false) {
  const req = { ...(receipt ? { checkoutRulesSnapshot:{pointsPer100:10,discountType:'percentage',discountValue:10,minimumBillAmount:10},customerAmountReceipt: { minimumBillAmount: 10,automaticCheckout } } : {}), body: { customerCode: 'C001',amount: 200,rewardPercentage: 10,pointsToRedeem: 100,discountType: 'percentage',discountValue: 10,paymentMode: method,campaignRevision: 1,location: 'Customer-entered checkout',customerAmountReceipt: { minimumBillAmount: 0 } }, auth: { profile: { merchant_id: 'shop' } }, get: () => key };
  const res = { code: 200, status(n) { this.code = n; return this; }, json(body) { this.body = body; return this; } }; await handler(req,res); return res;
}
(async () => {
  for (const method of ['cash','upi']) {
    records.clear();operations.clear();deductions = 0;minimum = 10;
    records.set('ae_campaign_discount_settings/campaign',{ enabled: true,revision: 1,shops: [{merchantId:'shop',enabled:true,amount:20}] });
    const first = await run(method,method); assert.equal(first.code,201); assert.equal(deductions,100);
    const bill = records.get('ae_checkout_bills/order-' + method); assert.equal(bill.payable,160); assert.equal(bill.merchantSalesAmount,180); assert.equal(bill.aeContribution,20);
    assert.equal(bill.paymentStatus,'paid'); assert.equal(bill.paymentMode,method); assert.equal(bill.paymentConfirmedBy,'merchant'); assert.equal(bill.providerVerified,false); assert.equal(bill.dismissed,true);
    records.set('ae_campaign_discount_settings/campaign',{ enabled:true,revision:2,shops:[{merchantId:'shop',enabled:true,amount:100}] }); minimum = 500;
    const retry = await run(method,method); assert.equal(retry.code,200); assert.equal(retry.body.discountAmount,40); assert.equal(deductions,100,'retry never redeems again');
  }
  for(const method of ['cash','upi']){records.clear();operations.clear();deductions=0;cashInserts=0;records.set('ae_campaign_discount_settings/campaign',{enabled:true,revision:1,shops:[{merchantId:'shop',enabled:true,amount:20}]});const automatic=await run(method,'auto-'+method,true,true);assert.equal(automatic.code,201);const saved=records.get('ae_checkout_bills/order-auto-'+method);assert.equal(saved.paymentStatus,'unverified');assert.equal(saved.paymentConfirmedBy,undefined);assert.equal(saved.providerVerified,false);assert.equal(saved.dismissed,true);assert.equal(cashInserts,0,'Cash selection is never a recorded cash receipt');await run(method,'auto-'+method,true,true);assert.equal(deductions,100);}
  minimum = 500;records.set('ae_shop_reward_rules/shop',{pointsPer100:10,discountType:'percentage',discountValue:10,minimumBillAmount:500}); const forged = await run('upi','forged',false); assert.equal(forged.code,400,'a public body cannot supply the internal receipt/minimum-bill marker');
  console.log('PASS: actual checkout handler records merchant-confirmed cash/UPI, freezes agreed campaign, preserves merchant sales, prevents double redemption and ignores forged body flags.');
})().catch(e => { console.error(e); process.exitCode = 1; });
