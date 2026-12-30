const assert = require('node:assert/strict');
const fs = require('node:fs');
const { quote } = require('../backend/counter-staff.cjs');
const { normalize } = require('../backend/shop-reward-rules.cjs');
const { orderCouponDetails } = require('../backend/order-coupon-details.cjs');

// Exercise the actual shared server calculation without starting the server.
const source = fs.readFileSync('server.js', 'utf8');
const start = source.indexOf('function redemptionDiscount(');
const end = source.indexOf('\nfunction haversineDistanceMeters', start);
assert.ok(start >= 0 && end > start);
const discount = new Function(source.slice(start, end) + ';return redemptionDiscount;')();
const points = () => 5;
const policy = normalize({pointsPer100: 10, discountType: 'flat', discountValue: 20, minimumBillAmount: 50});
const campaign = {enabled: true, amount: 20, minimumPurchase: 50, revision: 1};

for (const [bill, value] of [[1, 0.5], [25, 7.5], [50, 20], [100, 10], [200, 25], [500, 75]]) {
  assert.equal(discount(bill, 'flat', value).amount, value, `Saved ₹${value} applies to ₹${bill} without legacy tiers`);
}
assert.equal(discount(50, 'flat', 80).amount, 50, 'Flat discount cannot exceed the bill');
for (const invalid of [-1, NaN, Infinity]) assert.equal(discount(50, 'flat', invalid), null);
assert.equal(discount(200, 'percentage', 5).amount, 10, 'Percentage calculation unchanged');

assert.throws(() => quote(49.99, 'combined', policy, discount, points, campaign), /at least ₹50/);
const atMinimum = quote(50, 'combined', policy, discount, points, campaign);
assert.equal(atMinimum.regularDiscount, 20);
assert.equal(atMinimum.campaignDiscount, 20);
assert.equal(atMinimum.payable, 10);
assert.equal(atMinimum.pointsToRedeem, 100);
const earnOnly = quote(50, 'earn', policy, discount, points, campaign);
assert.equal(earnOnly.regularDiscount, 0);
assert.equal(earnOnly.campaignDiscount, 20);
assert.equal(earnOnly.pointsToRedeem, 0);
assert.equal(quote(49, 'earn', policy, discount, points, campaign).payable, 49);

(async () => {
  const bill = {merchantId: 'shop', total: 200, regularDiscount: 25, campaignDiscount: 20,
    couponDiscount: 50, couponFunding: 'ae', discount: 95, payable: 105};
  const database = async () => ({collection: () => ({doc: id => ({id})}),
    getAll: async () => [{exists: true, data: () => bill}]});
  const details = (await orderCouponDetails(database, [{id: 'order', merchant_id: 'shop', amount: 200}])).get('order');
  assert.equal(details.payable, 105);
  assert.equal(details.merchantSalesAmount, 175, 'Only merchant discount reduces sales');
  assert.equal(details.aeContribution, 70, 'AE discount and coupon funding remain separate');
  console.log('PASS: custom flat amounts, old tier boundaries, saved minimum, 100-point redemption, AE minimum, coupon accounting and percentage regression');
})().catch(error => {console.error(error); process.exitCode = 1;});
