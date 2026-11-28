const assert = require('node:assert/strict');
const {inspect,checkoutWithCoupon} = require('../backend/checkout-coupon.cjs');
const code='a'.repeat(32), records=new Map();
const snapshot=key=>({exists:records.has(key),data:()=>structuredClone(records.get(key))});
const db={collection:name=>({doc:id=>({key:name+'/'+id,get:async()=>snapshot(name+'/'+id)})}),runTransaction:async fn=>fn({get:async ref=>snapshot(ref.key),update:(ref,value)=>records.set(ref.key,{...records.get(ref.key),...structuredClone(value)})})};
const options={database:async()=>db,code,merchantId:'shop',customerId:'customer',bill:500,discount:20,rate:10,pointsToRedeem:100,operationKey:'checkout-1'};
function reset(extra={}){records.clear();records.set('ae_coupon_codes/'+code,{customerId:'customer'});records.set('ae_shop_coupons/customer',{merchantId:'shop',revealed:true,status:'available',expiresAt:new Date(Date.now()+86400000).toISOString(),...extra});}
const coupon=()=>records.get('ae_shop_coupons/customer');
const success={data:[{order_id:'order-1',customer_id:'customer',points_earned:50}],error:null,redemption:{id:'redemption-1'}};
(async()=>{
 reset();await inspect(options);assert.equal(coupon().status,'available');
 for(const extra of [{merchantId:'wrong'},{customerId:'wrong'},{bill:99},{bill:100.001},{discount:501}])await assert.rejects(inspect({...options,...extra}));
 for(const extra of [{qualifyingMerchantId:'shop'},{revealed:false},{expiresAt:new Date(Date.now()-1).toISOString()},{status:'redeemed'},{status:'processing'}]){reset(extra);await assert.rejects(inspect(options));}
 reset();let calls=0;const run=async key=>{calls++;assert.equal(key,'coupon-'+code);return success;};
 const done=await checkoutWithCoupon({...options,run});assert.equal(done.couponDiscount,100);assert.equal(coupon().amountPayable,380);assert.equal(coupon().status,'redeemed');assert.equal(coupon().redeemedOrderId,'order-1');
 const replay=await checkoutWithCoupon({...options,run});assert.equal(calls,1);assert.equal(replay.couponReplay,true);
 await assert.rejects(checkoutWithCoupon({...options,operationKey:'another',run}));
 reset();await assert.rejects(checkoutWithCoupon({...options,run:async()=>({error:{code:'P0001',message:'Insufficient balance'}})}));assert.equal(coupon().status,'available');
 reset();await assert.rejects(checkoutWithCoupon({...options,run:async()=>{throw Error('Network failed');}}));assert.equal(coupon().status,'processing');
 await assert.rejects(checkoutWithCoupon({...options,customerId:'other',run}));
 await checkoutWithCoupon({...options,run});assert.equal(coupon().status,'redeemed');
 reset();await checkoutWithCoupon({...options,bill:100,discount:20,run});assert.equal(coupon().couponDiscount,80);assert.equal(coupon().amountPayable,0);
 reset();let release;const paused=new Promise(resolve=>release=resolve);const first=checkoutWithCoupon({...options,run:async()=>{await paused;return success;}});await new Promise(resolve=>setImmediate(resolve));await assert.rejects(checkoutWithCoupon({...options,operationKey:'racing-checkout',run}));release();await first;
 console.log('PASS: coupon ownership, expiry, verification without use, discount stacking, capped payable, atomic retry, double-use and concurrent checkout protection');
})().catch(error=>{console.error(error);process.exitCode=1;});
