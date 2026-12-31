const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const entry=require('../backend/customer-entry-discounts.cjs');
const {orderCouponDetails}=require('../backend/order-coupon-details.cjs');
const SHOP='11111111-1111-4111-8111-111111111111',OTHER='22222222-2222-4222-8222-222222222222';
const data=new Map(),purchases=new Map();let serial=Promise.resolve(),calls=0,notifications=0,failConfig=false,failReceipt=false;
const snapshot=key=>({exists:data.has(key),data:()=>structuredClone(data.get(key))});
const ref=key=>({key,id:key.split('/').at(-1)});
const db={collection:name=>({doc:id=>ref(name+'/'+id)}),getAll:async(...refs)=>refs.map(r=>snapshot(r.key)),runTransaction:fn=>{const task=serial.then(()=>fn({get:async r=>{if(failConfig&&r.key==='ae_campaign_discount_settings/campaign')throw Error('offline');return snapshot(r.key);},set:(r,v)=>{if(failReceipt&&r.key.startsWith('ae_checkout_bills/'))throw Error('offline');data.set(r.key,structuredClone(v));}}));serial=task.catch(()=>{});return task;}};
const database=async()=>db;
const settings=()=>({enabled:true,minimumPurchase:50,revision:1,shops:[{merchantId:SHOP,enabled:true,amount:20}]});
data.set('ae_campaign_discount_settings/campaign',settings());
let customer={id:'customer',customer_code:'C1',name:'Test',phone:'+919000000001',email:'review@example.invalid'};
const sql={from(table){const q={select(){return q;},eq(){return q;},update(){return q;},delete(){return q;},insert(row){customer={...row,id:'new-customer'};q.inserted=true;return q;},maybeSingle:async()=>({data:customer}),single:async()=>({data:table==='active_merchants'?{network_id:'network'}:customer}),then(resolve){resolve({data:null,error:null});}};return q;}};
async function processPurchase(params,key,redemption,forceAtomic){
 assert.equal(redemption,null,'customer entry never redeems points or changes coupons');
 if(!purchases.has(key)){calls++;purchases.set(key,{...params,order_id:'order-'+calls,customer_id:customer.id,customer_code:customer.customer_code,merchant_name:'Test Shop',created_at:'2026-12-31T13:00:00Z',points_earned:5,total_points:105,forceAtomic});}
 return {data:[structuredClone(purchases.get(key))],error:null};
}
const source=fs.readFileSync('server.js','utf8'),start=source.indexOf('async function onboardShopCustomer(req, res) {'),end=source.indexOf("\napp.post('/api/customers',",start);
assert(start>=0&&end>start);
const onboard=new Function('require','merchantBilling','cleanText','normalizePhone','isEmail','getAdminRewardConfig','supabaseAdmin','checkoutBillDatabase','crypto','hashPassword','getMerchantEarnRateWithCap','processPurchase','queueWhatsApp','resend','scheduleBackground','runPurchaseNotifications',source.slice(start,end)+'\nreturn onboardShopCustomer;')(
 id=>{assert.equal(id,'./backend/customer-entry-discounts.cjs');return entry;},{authorize:async()=>{}},(v,max)=>String(v??'').trim().slice(0,max),v=>v,v=>v.includes('@'),async()=>({}),sql,database,crypto,()=> 'test-hash',async()=>10,processPurchase,async()=>{notifications++;return {queued:true};},null,()=>{},()=>{});
async function run(amount,key,merchantId=SHOP){const req={auth:{profile:{role:'merchant',merchant_id:merchantId}},body:{name:'Test',phone:'+919000000001',email:'',amount,rewardPercentage:10},get:name=>name==='Idempotency-Key'?key:undefined},res={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await onboard(req,res);return res;}
(async()=>{
 for(const [amount,expected] of [[49.99,0],[50,20],[50.01,20],[1200,20]]){
  const response=await run(amount,'bill-'+amount);assert.equal(response.code,201);assert.equal(response.body.campaignDiscount,expected);assert.equal(response.body.customerPayable,Math.round((amount-expected)*100)/100);
  const p=response.body.order;assert.equal(p.p_amount,amount);assert.equal(p.p_points_per_100,10);assert.equal(p.p_source,'registration');assert.equal(p.forceAtomic,expected>0);
  const bill=(await orderCouponDetails(database,[{id:p.order_id,merchant_id:SHOP,amount}])).get(p.order_id);assert.equal(bill.merchantSalesAmount,amount);assert.equal(bill.merchantDiscount,0);assert.equal(bill.couponDiscount,0);assert.equal(bill.campaignDiscount,expected);assert.equal(bill.paymentStatus,'unverified');assert.equal(bill.payable,response.body.customerPayable);
 }
 const before=calls,notified=notifications;data.set('ae_campaign_discount_settings/campaign',{...settings(),revision:2,shops:[{merchantId:SHOP,enabled:true,amount:30}]});
 const retry=await run(50,'bill-50');assert.equal(retry.body.campaignDiscount,20);assert.equal(calls,before);assert.equal(notifications,notified);
 assert.equal((await run(50,'new-purchase')).body.campaignDiscount,30,'a distinct purchase gets its own configured discount');
 assert.equal((await run(50,'other-shop',OTHER)).body.campaignDiscount,0);
 data.set('ae_campaign_discount_settings/campaign',{...settings(),enabled:false});assert.equal((await run(50,'off')).body.campaignDiscount,0);
 data.set('ae_campaign_discount_settings/campaign',settings());
 failConfig=true;const priorCalls=calls;assert.equal((await run(50,'unavailable')).code,503);assert.equal(calls,priorCalls);failConfig=false;
 failReceipt=true;const pending=await run(50,'save-retry');assert.equal(pending.code,503);assert.equal(pending.body.code,'PURCHASE_RECORDED_RECEIPT_PENDING');const savedCalls=calls;failReceipt=false;assert.equal((await run(50,'save-retry')).code,201);assert.equal(calls,savedCalls,'receipt retry cannot create another purchase');
 const entriesBefore=data.size;const changed=await run(51,'bill-50');assert.equal(changed.code,409);assert.equal(data.size,entriesBefore);
 customer=null;const created=await run(50,'new-customer');assert.equal(created.code,201);assert.equal(created.body.customer.welcomeBonusPendingAppLogin,true);assert.equal(created.body.campaignDiscount,20);
 assert.equal((await run(49,'existing-customer')).body.campaignDiscount,0);
 console.log('PASS: actual customer-entry handler: new/existing customers, inclusive INR 50 threshold, each eligible purchase, disabled/nonparticipating shops, immutable retries, saved payable and gross merchant sales, unchanged points/coupons, fail-closed config and recoverable receipt save.');
})().catch(e=>{console.error(e);process.exitCode=1;});
