const assert=require('node:assert/strict');const crypto=require('node:crypto');
const {createMerchantSubscriptions,accessState,DEFAULT_POLICY,FEATURES,featureForPath,exemptPath}=require('../backend/merchant-subscriptions.cjs');
const DAY=86400000;let clock=Date.parse('2026-12-13T06:00:00Z');
const enabled={...DEFAULT_POLICY,enforcementEnabled:true,rolloutAt:clock-8*DAY};
assert.equal(accessState(enabled,{},clock-100*DAY,clock).locked,true);
assert.equal(accessState({...enabled,rolloutAt:clock},{},clock-100*DAY,clock).status,'trial');
assert.equal(accessState(enabled,{},clock-2*DAY,clock).status,'trial');
assert.equal(accessState(enabled,{paidUntil:clock+DAY,features:FEATURES,cancelAtEnd:true},clock-100*DAY,clock).status,'active');
assert.equal(accessState(enabled,{paidUntil:clock-DAY,renewalFailed:true},clock-100*DAY,clock).status,'grace');
assert.equal(accessState(enabled,{paidUntil:clock-4*DAY,renewalFailed:true},clock-100*DAY,clock).locked,true);
assert.equal(accessState({...enabled,enforcementEnabled:false},{},clock-100*DAY,clock).locked,false);
assert.equal(exemptPath('/api/merchant/subscription/cancel'),true);assert.equal(exemptPath('/api/checkouts'),false);
assert.equal(featureForPath('/api/counter/requests'),'sales');assert.equal(featureForPath('/api/merchant/salon/config'),'automation');
const docs=new Map();const key=(collection,id)=>collection+'/'+id;
const ref=(collection,id)=>({path:key(collection,id),async get(){return snap(this);},async set(value,options){write(this,value,options);}});
function snap(r){const value=docs.get(r.path);return {exists:!!value,data:()=>value?structuredClone(value):undefined};}
function write(r,value,options){docs.set(r.path,structuredClone(options?.merge?{...(docs.get(r.path)||{}),...value}:value));}
let queue=Promise.resolve();
const store={collection:name=>({doc:id=>ref(name,id)}),runTransaction(fn){const job=queue.then(async()=>{const writes=[];const tx={get:async r=>snap(r),set:(r,v,o)=>writes.push([r,v,o])};const result=await fn(tx);for(const args of writes)write(...args);return result;});queue=job.catch(()=>{});return job;}};
const database=async()=>store;
const shops=new Map();const ids=Array.from({length:7},(_,i)=>`11111111-1111-4111-8111-${String(i+1).padStart(12,'0')}`);
for(const id of ids)shops.set(id,{id,name:'Test shop',created_at:new Date(clock-100*DAY).toISOString(),merchant_categories:{name:'Polution Testing centre'}});
const db={from(table){let id;return{select(){return this;},eq(k,v){if(k==='id')id=v;return this;},async maybeSingle(){return{data:table==='active_merchants'?shops.get(id):{}};}};}};
let planCount=0,subCount=0,invoiceOwner=true;const plans=new Map(),subs=new Map(),payments=new Map();const cancellations=[];
const razorpay={plans:{async create(value){const plan={...value,id:'plan_new'+(++planCount)};plans.set(plan.id,plan);return plan;},async fetch(id){return plans.get(id);}},subscriptions:{async create(value){const row={...value,id:'sub_new'+(++subCount),status:'created'};subs.set(row.id,row);return row;},async fetch(id){return subs.get(id);},async cancel(id,atEnd){cancellations.push({id,atEnd});if(!atEnd)subs.get(id).status='cancelled';return subs.get(id);},async update(id,value){subs.get(id).pendingPlanId=value.plan_id;return subs.get(id);}},payments:{async fetch(id){return payments.get(id);}},invoices:{async all(params){return{items:invoiceOwner?[{id:'inv_paid',payment_id:params.payment_id,status:'paid'}]:[]};}}};
const service=createMerchantSubscriptions({db,database,razorpay,publicKey:'test-key',webhookSecret:()=> 'test-secret',now:()=>clock});
const account=id=>ref('ae_merchant_subscriptions',id);
const policy=ref('ae_server_settings','merchant_subscription_policy');
async function event(id,type,sid,paymentId){const entity={...subs.get(sid)};const body={event:type,payload:{subscription:{entity},...(paymentId?{payment:{entity:{id:paymentId}}}:{})}};const rawBody=Buffer.from(JSON.stringify(body));const req={path:'/api/webhooks/razorpay/puc',body,rawBody,headers:{'x-razorpay-event-id':id,'x-razorpay-signature':crypto.createHmac('sha256','test-secret').update(rawBody).digest('hex')}};const res={sendStatus(code){this.code=code;return this;}};await service.webhook(req,res,()=>{res.code=999;});return res.code;}
(async()=>{
  await service.authorize(ids[0],'/api/checkouts');
  await policy.set(enabled);clock+=31000;
  await assert.rejects(service.authorize(ids[0],'/api/checkouts'),e=>e.status===402&&e.code==='SUBSCRIPTION_REQUIRED');
  await service.authorize(ids[0],'/api/merchant/subscription');
  const catalog=require('../backend/subscription-catalog.cjs').validatePlans(require('../backend/subscription-catalog.cjs').DEFAULT_PLANS);
  for(let i=0;i<catalog.length;i++){
    const plan=catalog[i];const result=await service.start(ids[i],'user',{planId:plan.id,expectedAmount:plan.monthly,expectedName:plan.name});
    assert.equal(result.subscription.amount,[199,299,349,499][i]);
    assert.equal(plans.get(subs.get(result.subscription.id).plan_id).item.amount,[19900,29900,34900,49900][i]);
    assert.equal((await service.status(ids[i])).locked,true,'creating checkout must not unlock access');
  }
  const first=docs.get(account(ids[0]).path);const count=subCount;
  await service.start(ids[0],'user',{planId:'basic',expectedAmount:199,expectedName:'Auto'});assert.equal(subCount,count,'pending checkout is reused');
  await assert.rejects(service.start(ids[4],'user',{planId:'basic',expectedAmount:1,expectedName:'Auto'}),e=>e.status===409);
  const groceries=ids[5];shops.get(groceries).merchant_categories.name='Grocery';await assert.rejects(service.start(groceries,'user',{planId:'automation',expectedAmount:349,expectedName:'Automation'}),e=>e.status===409);
  const sub=subs.get(first.subscriptionId);sub.status='active';sub.current_end=Math.floor((clock+30*DAY)/1000);
  assert.equal(await event('evt_auth','subscription.activated',sub.id),200);
  assert.equal((await service.status(ids[0])).locked,true,'activation without captured payment must not unlock access');
  payments.set('pay_first',{id:'pay_first',invoice_id:'inv_paid',status:'captured',currency:'INR',amount:19900});
  assert.equal(await event('evt_paid','subscription.charged',sub.id,'pay_first'),200);
  assert.equal((await service.status(ids[0])).status,'active');
  await service.authorize(ids[0],'/api/checkouts');await assert.rejects(service.authorize(ids[0],'/api/merchant/salon/config'),e=>e.code==='PLAN_FEATURE_REQUIRED');
  const paid=docs.get(account(ids[0]).path).paidUntil;
  assert.equal(await event('evt_paid','subscription.charged',sub.id,'pay_first'),200);assert.equal(docs.get(account(ids[0]).path).paidUntil,paid);
  invoiceOwner=false;assert.equal(await event('evt_bad_invoice','subscription.charged',sub.id,'pay_first'),400);invoiceOwner=true;
  payments.get('pay_first').amount=1;assert.equal(await event('evt_bad_amount','subscription.charged',sub.id,'pay_first'),400);payments.get('pay_first').amount=19900;
  await service.change(ids[0],{planId:'plus',expectedAmount:299,expectedName:'Plus'});
  assert.equal(docs.get(account(ids[0]).path).planId,'basic','scheduled change must not grant benefits early');
  sub.plan_id=sub.pendingPlanId;sub.current_end=Math.floor((clock+60*DAY)/1000);payments.set('pay_plus',{id:'pay_plus',invoice_id:'inv_paid',status:'captured',currency:'INR',amount:29900});
  assert.equal(await event('evt_upgrade','subscription.charged',sub.id,'pay_plus'),200);assert.equal(docs.get(account(ids[0]).path).planId,'plus');
  await assert.rejects(service.change(ids[0],{planId:'basic',expectedAmount:199,expectedName:'Auto'}),e=>e.status===409,'lower-priced plans cannot be scheduled');
  const until=docs.get(account(ids[0]).path).paidUntil;
  await service.cancel(ids[0]);assert.equal(cancellations.at(-1).atEnd,true);assert.equal(docs.get(account(ids[0]).path).paidUntil,until);
  clock=until+DAY;assert.equal((await service.status(ids[0])).locked,true,'cancelled mandate does not receive renewal grace');
  await account(ids[1]).set({paidUntil:clock-DAY,providerStatus:'halted',renewalFailed:true},{merge:true});assert.equal((await service.status(ids[1])).status,'grace');
  clock+=3*DAY;assert.equal((await service.status(ids[1])).locked,true);
  await account(ids[1]).set({paidUntil:clock+30*DAY,providerStatus:'active',renewalFailed:false},{merge:true});assert.equal((await service.status(ids[1])).locked,false);
  console.log('PASS: four Razorpay plans, trial/expiry/grace, API restrictions, pending reuse, captured-payment-only access, invoice ownership, replay safety, scheduled upgrade, cancellation and restoration');
})().catch(e=>{console.error(e);process.exitCode=1;});
