const assert=require('node:assert/strict');
process.env.RAZORPAY_PUC_MONTHLY_PLAN_ID='plan_test';
process.env.RAZORPAY_KEY_SECRET='test-only';
process.env.RAZORPAY_PUC_WEBHOOK_SECRET='test-only';
const {registerPucSubscription}=require('../backend/puc-subscription.cjs');
const routes={};let created=0;
const db={from(table){let fields='';return {
 select(value){fields=value;return this;},eq(){return this;},
 async maybeSingle(){
  if(table==='active_merchants'){
   if(fields.includes('puc_subscription'))return {error:{code:'42703'}};
   return {data:{id:'shop',name:'PUC Test',merchant_categories:{name:'Polution Testing centre'}}};
  }
  assert.equal(table,'merchants');
  return {data:{puc_subscription_expires_at:'2099-01-01T00:00:00Z',puc_subscription_status:'active'}};
 }
}}};
registerPucSubscription({get(path,...h){routes['GET '+path]=h.at(-1);},post(path,...h){routes['POST '+path]=h.at(-1);}}, {
 db,database:async()=>({collection:()=>({doc:()=>({get:async()=>({exists:false})})})}),auth(){},merchantRole(){},publicKey:'test-key',razorpay:{plans:{async fetch(){return {item:{amount:35000,currency:'INR'},period:'monthly',interval:1};}},subscriptions:{async create(){created++;}}}
});
const req={auth:{user:{id:'user'},profile:{merchant_id:'shop'}}};
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
(async()=>{
 const read=response();await routes['GET /api/merchant/puc/subscription'](req,read);
 assert.equal(read.code,200);assert.equal(read.body.active,true);assert.equal(read.body.autopayAvailable,true);
 assert.equal(read.body.amount,349);assert.equal(read.body.planName,'AE Automation');
 const start=response();await routes['POST /api/merchant/puc/subscription'](req,start);
 assert.equal(start.code,409);assert.equal(created,0);
 console.log('PASS: subscription status reads base merchant fields after PUC authorization; existing active plan blocks duplicate checkout');
})().catch(e=>{console.error(e);process.exitCode=1;});
