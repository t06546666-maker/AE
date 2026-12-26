const assert=require('node:assert/strict');
const {register}=require('../backend/customer-amount-checkout.cjs');
const SHOP='11111111-1111-4111-8111-111111111111',TOKEN='a'.repeat(48),docs=new Map(),routes={},jobs=[],operations=new Map();let seq=0,tail=Promise.resolve(),credits=0,notifications=0,failAfterPurchase=false;
const snapshot=p=>({exists:docs.has(p),data:()=>structuredClone(docs.get(p))});
const ref=p=>({path:p,id:p.split('/').at(-1),get:async()=>snapshot(p),set:async v=>docs.set(p,structuredClone(v)),update:async v=>docs.set(p,{...docs.get(p),...structuredClone(v)}),collection:n=>collection(p+'/'+n)});
const collection=p=>({doc:id=>ref(p+'/'+(id||String(++seq).padStart(20,'0')))});
const db={collection,runTransaction(fn){const next=tail.then(async()=>{const writes=[];const result=await fn({get:async r=>snapshot(r.path),set:(r,v)=>writes.push([r.path,v]),update:(r,v)=>writes.push([r.path,{...docs.get(r.path),...v}])});for(const [p,v]of writes)docs.set(p,structuredClone(v));return result});tail=next.catch(()=>{});return next}};
const supabase={from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:table==='customers'?{id:'customer',name:'Test customer',customer_code:'C001',reward_points:500}:{id:SHOP,name:'Shop',earn_points_per_100:10,redeem_discount_per_100:10,redeem_discount_type:'percentage'}})}}};
register({post:(path,...h)=>routes[path]=h},{database:async()=>db,supabase,customerAuth:()=>{},auth:()=>{},merchantRole:()=>{},discount:(bill,type,value)=>({amount:bill*value/100}),points:(bill,rate)=>bill*rate/100,subscriptionAccess:async()=>{},reserve:async()=>{},checkout:async row=>{assert.equal(row.automaticCheckout,true);if(!operations.has(row.requestId)){operations.set(row.requestId,true);credits++}if(failAfterPurchase)return{status:503,body:{error:'Interrupted'}};return{status:201,body:{success:true,purchase:{order_id:'order-'+row.requestId}}}},recordedPush:async()=>{notifications++;return{audience:'counter_staff',eligible:3,accepted:3}},push:async()=>{throw Error('Automatic checkout must use only its routed notification')},background:fn=>jobs.push(fn)});
async function call(path,body,customerId='customer',id){const res={code:200,set(){},status(c){this.code=c;return this},json(v){this.body=v;return this}};await routes[path].at(-1)({customer:{id:customerId},params:{id},body},res);return res}
const PREVIEW='/api/customer/amount-checkouts/preview',SELECT='/api/customer/amount-checkouts/:id/select',CANCEL='/api/customer/amount-checkouts/:id/cancel';
const preview=()=>call(PREVIEW,{merchantId:SHOP,token:TOKEN,amount:300,action:'combined',checkoutVersion:2});
const select=(id,method='cash',customer='customer')=>call(SELECT,{method},customer,id);
const flush=async()=>{while(jobs.length)await Promise.all(jobs.splice(0).map(fn=>fn()))};
(async()=>{
 docs.set('ae_shop_qr/'+SHOP,{token:TOKEN});docs.set('ae_campaign_discount_settings/campaign',{enabled:true,revision:1,shops:[{merchantId:SHOP,enabled:true,amount:20}]});
 const first=(await preview()).body.checkout;assert.equal(first.quote.payable,250);assert.equal(credits,0);
 assert.equal((await select(first.id,'cash','other')).code,404);assert.equal(credits,0);
 const pair=await Promise.all([select(first.id),select(first.id)]);assert.ok(pair.some(r=>r.code===201||r.code===200));assert.equal(credits,1);assert.equal(docs.get('ae_shop_requests/'+first.id).status,'completed');assert.equal(docs.get('ae_shop_requests/'+first.id).paymentStatus,'unverified');assert.equal(docs.get('ae_shop_requests/'+first.id).paymentConfirmedBy,null);
 const notice=docs.get('ae_shop_checkout_notices/'+SHOP+'/events/'+first.id);assert.equal(notice.billTotal,300);assert.equal(notice.merchantSales,270);assert.equal(notice.customerPayable,250);
 await flush();assert.equal(notifications,1);assert.equal((await select(first.id)).code,200);await flush();assert.equal(notifications,1);assert.equal(credits,1);assert.equal((await select(first.id,'upi')).code,409);
 const second=(await preview()).body.checkout;failAfterPurchase=true;assert.equal((await select(second.id,'upi')).code,503);assert.equal(credits,2);assert.equal(docs.get('ae_shop_requests/'+second.id).status,'needs_review');failAfterPurchase=false;assert.equal((await select(second.id,'upi')).code,201);assert.equal(credits,2);await flush();assert.equal(notifications,2);
 const cancelled=(await preview()).body.checkout;assert.equal((await call(CANCEL,{},'customer',cancelled.id)).code,200);assert.equal((await select(cancelled.id)).code,409);assert.equal(credits,2);
 assert.equal([...docs.keys()].filter(p=>p.startsWith('ae_shop_checkout_notices/'+SHOP+'/events/')).length,2,'Shared notices never multiply by staff count');
 console.log('PASS: cash/UPI checkout completes without shop confirmation, retains unverified payment, records sales/points once across concurrent and interrupted retries, and emits one shared shop notice for three staff.');
})().catch(e=>{console.error(e);process.exitCode=1});
