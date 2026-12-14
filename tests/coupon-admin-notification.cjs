const assert=require('node:assert/strict');
const {notifyAdminCouponRedemption}=require('../backend/coupon-admin-notification.cjs');
const records=new Map(),code='a'.repeat(32);let pushes=0,failPush=false;
const ref=key=>({key,collection:name=>({doc:id=>ref(key+'/'+name+'/'+id)}),get:async()=>({exists:records.has(key),data:()=>structuredClone(records.get(key))})});
const db={collection:name=>({doc:id=>ref(name+'/'+id)}),runTransaction:async fn=>fn({get:r=>r.get(),set:(r,v)=>records.set(r.key,v)})};
const deps={database:async()=>db,supabase:{from:()=>({select(){return this},eq(k,v){assert.equal(v,'admin');return this},then(resolve){resolve({data:[{id:'admin1'}]})}})},code,push:async()=>{pushes++;if(failPush)throw Error('push offline')}};
const couponPath='ae_customer_manual_coupons/customer/coupons/'+code;
function seed(status='redeemed'){
 records.clear();pushes=0;records.set('ae_coupon_codes/'+code,{customerId:'customer',manualCouponId:code});
 records.set(couponPath,{status,customerName:'Test Customer',merchantName:'Test Shop',merchantId:'shop',value:400,couponDiscount:350,redeemedAt:'2026-12-14T05:30:00Z',redeemedOrderId:'order'});
}
const inbox=()=>[...records.entries()].filter(([k])=>k.startsWith('ae_profile_notification_inboxes/'));
(async()=>{
 seed('available');await notifyAdminCouponRedemption(deps);assert.equal(inbox().length,0);
 seed('processing');await notifyAdminCouponRedemption(deps);assert.equal(inbox().length,0);
 seed();await notifyAdminCouponRedemption(deps);assert.equal(inbox().length,1);assert.equal(pushes,1);assert.match(inbox()[0][1].body,/Test Customer used ₹350 at Test Shop/);assert.equal(inbox()[0][1].coupon_value,400);
 await notifyAdminCouponRedemption(deps);assert.equal(inbox().length,1);assert.equal(pushes,1,'retries must not duplicate notification');
 seed();failPush=true;await notifyAdminCouponRedemption(deps);assert.equal(inbox().length,1,'push failure retains admin inbox item');assert.equal(records.get(couponPath).status,'redeemed');
 seed();records.set('ae_coupon_codes/'+code,{customerId:'customer'});await notifyAdminCouponRedemption(deps);assert.equal(inbox().length,0,'automatic campaign is unaffected');
 console.log('PASS: manual coupon admin inbox and push, no scratch/processing alert, actual applied amount, deduplicated retry, push failure isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
