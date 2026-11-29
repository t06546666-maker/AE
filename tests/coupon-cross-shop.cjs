const assert=require('node:assert/strict');
const {registerShopCoupons,issueCoupon,configurationReady}=require('../backend/shop-coupons.cjs');
const {inspect}=require('../backend/checkout-coupon.cjs');
const AE='11111111-1111-4111-8111-111111111111',CHICKEN='22222222-2222-4222-8222-222222222222',OTHER='33333333-3333-4333-8333-333333333333';
const merchants=[{id:AE,name:'AE'},{id:CHICKEN,name:'Buy Chicken'},{id:OTHER,name:'Other'}],records=new Map(),routes={};
const snapshot=key=>({exists:records.has(key),data:()=>structuredClone(records.get(key))});
const db={collection:name=>({doc:id=>({key:name+'/'+id,get:async()=>snapshot(name+'/'+id)})}),runTransaction:async fn=>fn({get:async ref=>snapshot(ref.key),set:(ref,value)=>records.set(ref.key,structuredClone(value)),update:(ref,value)=>records.set(ref.key,{...records.get(ref.key),...structuredClone(value)}),create:(ref,value)=>{assert(!records.has(ref.key));records.set(ref.key,structuredClone(value));}})};
const supabase={from:()=>({select:()=>({order:async()=>({data:merchants}),in:async(_,ids)=>({data:merchants.filter(m=>ids.includes(m.id))})})})};
const app=Object.fromEntries(['get','put','post'].map(method=>[method,(path,...handlers)=>routes[method+path]=handlers.at(-1)]));
registerShopCoupons(app,{database:async()=>db,supabase});
async function request(method,path,body={},customer={id:'customer'}){const res={code:200,set(){},status(n){this.code=n;return this;},json(value){this.body=value;return this;}};await routes[method+path]({body,customer,auth:{profile:{merchant_id:AE}}},res);return res;}
const save=body=>request('put','/api/admin/shop-coupons',body);
const issue=(purchaseMerchantId=AE,customerId='customer')=>issueCoupon({database:async()=>db,purchaseMerchantId,customerId,orderId:'order-'+customerId});
(async()=>{
 records.set('ae_coupon_settings/campaign',{active:true,shops:[{merchantId:AE,name:'AE',limit:10,issued:0}]});
 assert.equal(await issue(),null);assert.equal((await request('get','/api/admin/shop-coupons')).body.settings.issuanceEnabled,false);
 const invalid=await save({active:true,triggerShops:[{merchantId:AE,limit:10}],shops:[{merchantId:AE,limit:10}]});assert.equal(invalid.code,400);
 assert.equal((await save({active:true,triggerShops:[{merchantId:AE,limit:10}],shops:[{merchantId:CHICKEN,limit:10}]})).code,200);
 const settings=records.get('ae_coupon_settings/campaign');assert.equal(configurationReady(settings),true);assert.equal(settings.triggerShops[0].name,'AE');assert.equal(settings.shops[0].name,'Buy Chicken');
 assert.equal(await issue(OTHER,'outsider'),null);assert.equal(await issue(CHICKEN,'redemption-only-buyer'),null);
 const c=await issue();assert.equal(c.merchantId,CHICKEN);assert.equal(c.qualifyingMerchantId,AE);assert.equal(c.merchantName,'Buy Chicken');assert.equal(c.value,100);assert.equal(Date.parse(c.expiresAt)-Date.parse(c.issuedAt),7*86400000);
 assert.equal(await issue(AE,'customer'),null);assert.equal(records.get('ae_coupon_settings/campaign').triggerShops[0].issued,1);assert.equal(records.get('ae_coupon_settings/campaign').shops[0].issued,1);
 let shown=(await request('get','/api/customer/shop-coupon')).body.coupon;assert.equal(shown.code,undefined);assert.equal(shown.qrPayload,undefined);
 await request('post','/api/customer/shop-coupon/reveal');shown=(await request('get','/api/customer/shop-coupon')).body.coupon;assert.equal(shown.redeemAt.name,'Buy Chicken');assert.deepEqual(JSON.parse(shown.qrPayload),{type:'ae-shop-coupon',version:1,code:c.code});
 await assert.rejects(inspect({database:async()=>db,code:c.code,merchantId:AE,customerId:'customer',bill:500,discount:0}));
 await inspect({database:async()=>db,code:c.code,merchantId:CHICKEN,customerId:'customer',bill:500,discount:0});
 // Older admin payloads retain the separately configured purchase-trigger list.
 assert.equal((await save({active:true,shops:[{merchantId:CHICKEN,limit:20}]})).code,200);assert.equal(records.get('ae_coupon_settings/campaign').triggerShops[0].merchantId,AE);
 assert.equal((await save({active:true,shops:[{merchantId:CHICKEN,limit:1}],triggerShops:[{merchantId:AE,limit:1}]})).code,200);assert.equal(await issue(AE,'stock-empty'),null);
 // Even if the purchase shop also has redemption stock, it must never be assigned.
 records.set('ae_coupon_settings/campaign',{active:true,triggerShops:[{merchantId:AE,limit:10,issued:0}],shops:[{merchantId:AE,name:'AE',limit:10,issued:0},{merchantId:CHICKEN,name:'Buy Chicken',limit:10,issued:0}]});
 for(let i=0;i<10;i++)assert.equal((await issue(AE,'cross-'+i)).merchantId,CHICKEN);
 assert.equal(await issue(AE,'eleventh'),null);assert.equal(records.get('ae_coupon_settings/campaign').shops[0].issued,0);
 records.set('ae_coupon_settings/campaign',{active:true,triggerShops:[{merchantId:AE,limit:10,issued:0}],shops:[{merchantId:CHICKEN,name:'Buy Chicken',limit:10,issued:0}]});
 let pushed=[];const notify={database:async()=>db,purchaseMerchantId:AE,customerId:'notification-customer',orderId:'notify-order',push:async(...args)=>pushed.push(args)};
 await issueCoupon(notify);await issueCoupon(notify);assert.equal(pushed.length,1);assert.equal(pushed[0][0],'notification-customer');assert.equal(pushed[0][3].type,'shop_coupon');assert.equal(pushed[0][3].url,'/customer/coupons');
 console.log('PASS: independent admin selections, AE→Buy Chicken, same-shop exclusion, quotas, empty-stock handling, one per customer, QR payload and merchant verification');
})().catch(error=>{console.error(error);process.exitCode=1;});
