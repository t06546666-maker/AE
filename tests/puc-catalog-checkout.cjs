const assert = require('node:assert/strict');
process.env.RAZORPAY_KEY_SECRET='test-only'; process.env.RAZORPAY_PUC_WEBHOOK_SECRET='test-only';
const { registerPucSubscription } = require('../backend/puc-subscription.cjs');
const docs=new Map();
const database=async()=>({collection:name=>({doc:id=>({get:async()=>({exists:docs.has(name+'/'+id),data:()=>docs.get(name+'/'+id)}),set:async value=>{docs.set(name+'/'+id,value);}})})});
let requested, saved;
const db={from:table=>({select(){return this;},eq(){return this;},update(value){saved=value;return this;},async maybeSingle(){return table==='active_merchants'?{data:{id:'shop',name:'Shop',merchant_categories:{name:'Polution Testing centre'}}}:{data:{id:'shop'}};}})};
const razorpay={plans:{create:async plan=>({...plan,id:'plan_new349'})},subscriptions:{create:async value=>{requested=value;return {...value,id:'sub_new349',status:'created'};}}};
const routes={}; registerPucSubscription({get(){},post(path,...handlers){routes[path]=handlers.at(-1);}}, {db,database,auth(){},merchantRole(){},razorpay,publicKey:'test'});
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;}});
const request=body=>({auth:{profile:{merchant_id:'shop'},user:{id:'user'}},body});
(async()=>{
  let res=response();await routes['/api/merchant/puc/subscription'](request({expectedAmount:350,expectedName:'AE Automation'}),res);
  assert.equal(res.code,409);assert.equal(requested,undefined,'stale price must not create a subscription');
  res=response();await routes['/api/merchant/puc/subscription'](request({expectedAmount:349,expectedName:'AE Automation'}),res);
  assert.equal(res.code,200);assert.equal(requested.plan_id,'plan_new349');assert.equal(requested.notes.monthly_amount_paise,'34900');assert.equal(res.body.subscription.amount,349);assert.equal(res.body.subscription.planName,'AE Automation');assert.equal(saved.puc_subscription_id,'sub_new349');
  console.log('PASS: stale-price checkout rejected; ₹349 catalog plan used and saved with immutable billing notes');
})().catch(e=>{console.error(e);process.exitCode=1;});
