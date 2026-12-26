const assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('server.js','utf8');
const functionSource=source.slice(source.indexOf('async function runMerchantCheckout('),source.indexOf("app.post('/api/checkouts', requireAuth, requireRole('merchant'), runMerchantCheckout)"));
const code='b'.repeat(32),records=new Map();let calls=0,locked=false;
const snapshot=key=>({exists:records.has(key),data:()=>structuredClone(records.get(key))});
const database={collection:name=>({doc:id=>({key:name+'/'+id,get:async()=>snapshot(name+'/'+id)})}),runTransaction:async fn=>fn({get:async ref=>snapshot(ref.key),set:(ref,value)=>records.set(ref.key,value),update:(ref,value)=>records.set(ref.key,{...records.get(ref.key),...value})})};
const supabaseAdmin={from:table=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:table==='customers'?{id:'customer',reward_points:500}:table==='active_merchants'?{name:'Test shop'}:{reward_points:500}})})};
const handler=new Function('deps',`const {merchantBilling,require,cleanText,supabaseAdmin,redemptionMinimumBill,getMerchantRewardSettings,redemptionDiscount,checkoutBillDatabase,processPurchase,pushToCustomer,pushToMerchant,pushToRole,notifyAdminCouponRedemption}=deps;${functionSource};return runMerchantCheckout;`)({
 merchantBilling:{authorize:async()=>{if(locked)throw Object.assign(Error('Subscription expired'),{status:402,code:'SUBSCRIPTION_REQUIRED'});}},require:name=>require('../'+name.replace('./','')),cleanText:v=>String(v||''),supabaseAdmin,redemptionMinimumBill:async()=>10,getMerchantRewardSettings:async()=>({redeem_discount_per_100:5}),
 redemptionDiscount:(bill,type,value)=>({type,value,amount:Math.min(bill,type==='flat'?value:bill*value/100),percentage:type==='flat'?value/bill*100:value}),checkoutBillDatabase:async()=>database,
 processPurchase:async(params,key,redemption,atomic)=>{calls++;assert.equal(params.p_amount,500);assert.equal(!!atomic,true);return {data:[{order_id:'test-order',customer_id:'customer',points_earned:50}],error:null,redemption:redemption?{id:'test-redemption'}:null};},
 pushToCustomer:async()=>{},pushToMerchant:async()=>{},pushToRole:async()=>{},notifyAdminCouponRedemption:async()=>{},
});
function reset(){calls=0;records.clear();records.set('ae_coupon_codes/'+code,{customerId:'customer'});records.set('ae_shop_coupons/customer',{merchantId:'shop',revealed:true,status:'available',expiresAt:new Date(Date.now()+86400000).toISOString()});}
async function checkout(body={}){const req={checkoutRulesSnapshot:{pointsPer100:10,discountType:body.discountType||'none',discountValue:Number(body.discountValue||0),minimumBillAmount:10},body:{customerCode:'C001',amount:500,rewardPercentage:10,pointsToRedeem:0,discountType:'none',discountValue:0,paymentMode:'pilot_app_only',...body},auth:{profile:{merchant_id:'shop'}},get:()=> 'test-checkout'};const res={statusCode:200,status(n){this.statusCode=n;return this;},json(data){this.body=data;return this;}};await handler(req,res);return res;}
(async()=>{
 for(const discount of [{pointsToRedeem:0,discountType:'none',discountValue:0,expected:100},{pointsToRedeem:100,discountType:'flat',discountValue:10,expected:110},{pointsToRedeem:100,discountType:'percentage',discountValue:5,expected:125}]){
  reset();const result=await checkout({...discount,couponCode:code});assert.equal(result.statusCode,201);assert.equal(result.body.discountAmount,discount.expected);const bill=records.get('ae_checkout_bills/test-order');assert.equal(bill.payable,500-discount.expected);assert.equal(bill.couponDiscount,100);assert.equal(calls,1);
  const retry=await checkout({...discount,couponCode:code});assert.equal(retry.statusCode,200);assert.equal(calls,1);
 }
 reset();const normal=await checkout({pointsToRedeem:100,discountType:'percentage',discountValue:5});assert.equal(normal.body.discountAmount,25);assert.equal(records.get('ae_checkout_bills/test-order').payable,475);assert.equal(records.get('ae_shop_coupons/customer').status,'available');
 reset();records.get('ae_shop_coupons/customer').merchantId='other';assert.equal((await checkout({couponCode:code})).statusCode,400);assert.equal(calls,0);
 reset();records.set('ae_campaign_discount_settings/campaign',{enabled:true,revision:1,shops:[{merchantId:'shop',enabled:true,amount:20}]});
 const discounted=await checkout({pointsToRedeem:100,discountType:'flat',discountValue:50,couponCode:code});assert.equal(discounted.statusCode,201);assert.equal(discounted.body.discountAmount,170);assert.equal(records.get('ae_checkout_bills/test-order').payable,330);assert.equal(records.get('ae_checkout_bills/test-order').campaignDiscount,20);
 records.set('ae_campaign_discount_settings/campaign',{enabled:true,revision:2,shops:[{merchantId:'shop',enabled:true,amount:200}]});assert.equal((await checkout({pointsToRedeem:100,discountType:'flat',discountValue:50,couponCode:code})).body.discountAmount,170);assert.equal(calls,1);
 reset();records.set('ae_campaign_discount_settings/campaign',{enabled:true,revision:1,shops:[{merchantId:'shop',enabled:true,amount:20}]});const earn=await checkout();assert.equal(earn.statusCode,201);assert.equal(earn.body.discountAmount,20);assert.equal(records.get('ae_checkout_bills/test-order').payable,480);
 reset();locked=true;const blocked=await checkout();assert.equal(blocked.statusCode,402);assert.equal(blocked.body.code,'SUBSCRIPTION_REQUIRED');assert.equal(calls,0,'expired subscriptions must not record a checkout');
 console.log('PASS: real checkout handler preserves no-discount, percentage and flat flows; coupon stacks into customer bill; retries do not repeat purchase');
})().catch(error=>{console.error(error);process.exitCode=1;});
