const assert=require('node:assert/strict');
const {registerManualCoupons}=require('../backend/manual-coupons.cjs');const {checkoutWithCoupon,inspect}=require('../backend/checkout-coupon.cjs');
const docs=new Map();let generated=0;
const ref=path=>({path,id:path.split('/').at(-1),collection:name=>collection(path+'/'+name),get:async()=>snap(path),set:async(v,o)=>write(path,v,o),update:async v=>write(path,v,{merge:true})});
const snap=path=>({id:path.split('/').at(-1),exists:docs.has(path),data:()=>structuredClone(docs.get(path))});
const write=(path,v,o)=>docs.set(path,structuredClone(o?.merge?{...(docs.get(path)||{}),...v}:v));
function collection(path){return{doc:id=>ref(path+'/'+(id||String(++generated).padStart(20,'0'))),orderBy(){return this;},limit(){return this;},get:async()=>({docs:[...docs.keys()].filter(k=>k.startsWith(path+'/')&&k.split('/').length===path.split('/').length+1).map(snap)})};}
let queue=Promise.resolve();const store={collection,runTransaction(fn){const job=queue.then(async()=>{const writes=[];const tx={get:async r=>snap(r.path),set:(r,v,o)=>writes.push([r.path,v,o]),update:(r,v)=>writes.push([r.path,v,{merge:true}]),create:(r,v)=>{if(docs.has(r.path))throw Error('Already exists');writes.push([r.path,v]);}};const value=await fn(tx);writes.forEach(args=>write(...args));return value;});queue=job.catch(()=>{});return job;}};const database=async()=>store;
const shopId='11111111-1111-4111-8111-111111111111',otherId='22222222-2222-4222-8222-222222222222';let ambiguous=false;
const supabase={from(table){let id;return{select(){return this;},eq(k,v){id=v;return this;},in(){return this;},async maybeSingle(){return{data:{id,name:'Selected Shop',earn_points_per_100:10}};},async limit(){return{data:ambiguous?[{id:'customer'},{id:'duplicate'}]:[{id:'customer',name:'Customer',customer_code:'C001'}]};}};}};
const routes={};const auth=()=>{},adminRole=()=>{},merchantRole=()=>{},customerAuth=()=>{};let pushes=0,checkouts=0;
registerManualCoupons({get(path,...args){routes['GET '+path]=args;},post(path,...args){routes['POST '+path]=args;}},{auth,adminRole,merchantRole,customerAuth,database,supabase,pushCustomer:async()=>{pushes++;return true;},notifyCheckout:async()=>{},subscriptionAccess:async()=>{},points:(bill,rate)=>Math.min(100,Math.floor(bill/100*rate)),checkout:async row=>{const result=await checkoutWithCoupon({database,code:row.couponCode,merchantId:row.merchantId,customerId:row.customerId,bill:row.amount,discount:0,rate:10,pointsToRedeem:0,operationKey:'coupon-request-'+row.requestId,run:async()=>{checkouts++;return{data:[{order_id:'order_saved'}]};}});return{status:201,body:{success:true,purchase:result.data[0],discountAmount:result.couponDiscount}};}});
assert.equal(routes['POST /api/admin/manual-coupons'][0],auth);assert.equal(routes['POST /api/admin/manual-coupons'][1],adminRole);
async function call(method,path,req){const res={code:200,set(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};await routes[method+' '+path].at(-1)(req,res);return res;}
const admin={auth:{profile:{id:'admin'}},body:{phone:'9876543210',amount:250,merchantId:shopId,validDays:7},get:()=> 'coupon-issue-key-1234567890'};
const customer={customer:{id:'customer',name:'Customer',customer_code:'C001'}};
(async()=>{
  let r=await call('POST','/api/admin/manual-coupons',admin);assert.equal(r.code,200);const c=r.body.coupon;assert.equal(c.value,250);assert.equal(c.merchantId,shopId);assert.equal(c.revealed,true);assert.equal(pushes,1);
  r=await call('POST','/api/admin/manual-coupons',admin);assert.equal(r.body.coupon.code,c.code);assert.equal(pushes,1,'retries do not send twice');
  assert.equal([...docs.keys()].some(k=>k.startsWith('ae_shop_coupons/')),false,'automatic coupon is not overwritten');
  await assert.rejects(inspect({database,code:c.code,merchantId:otherId,customerId:'customer',bill:500,discount:0}));
  await assert.rejects(inspect({database,code:c.code,merchantId:shopId,customerId:'other-customer',bill:500,discount:0}));
  await assert.rejects(inspect({database,code:c.code,merchantId:shopId,customerId:'customer',bill:100,discount:0}));
  r=await call('GET','/api/customer/manual-coupons/:code',{...customer,params:{code:c.code}});assert.equal(r.code,200);assert.equal([...docs.keys()].some(k=>k.startsWith('ae_shop_requests/')),false,'opening coupon does not submit checkout');
  r=await call('GET','/api/customer/manual-coupons/:code',{customer:{id:'other-customer'},params:{code:c.code}});assert.equal(r.code,404);
  r=await call('POST','/api/customer/manual-coupons/:code/checkout',{...customer,params:{code:c.code},body:{amount:500,merchantId:otherId}});assert.equal(r.code,200);const request=r.body.request;assert.equal(request.merchantId,shopId,'request cannot redirect coupon to a different shop');assert.equal(request.quote.discountAmount,250);assert.equal(request.quote.payable,250);
  r=await call('POST','/api/customer/manual-coupons/:code/checkout',{...customer,params:{code:c.code},body:{amount:500}});assert.equal(r.body.request.id,request.id,'double click reuses the pending request');
  r=await call('POST','/api/merchant/manual-coupon-requests/:id/confirm',{auth:{profile:{merchant_id:otherId}},params:{id:request.id}});assert.equal(r.code,404);assert.equal(checkouts,0);
  const merchantReq={auth:{profile:{merchant_id:shopId}},params:{id:request.id}};
  r=await call('POST','/api/merchant/manual-coupon-requests/:id/confirm',merchantReq);assert.equal(r.code,200);assert.equal(r.body.discount,250);assert.equal(checkouts,1);
  r=await call('POST','/api/merchant/manual-coupon-requests/:id/confirm',merchantReq);assert.equal(r.code,200);assert.equal(checkouts,1,'coupon cannot repeat a purchase');
  await assert.rejects(inspect({database,code:c.code,merchantId:shopId,customerId:'customer',bill:500,discount:0}));
  ambiguous=true;r=await call('POST','/api/admin/manual-coupons',{...admin,get:()=> 'new-coupon-key-1234567890'});assert.equal(r.code,409);
  ambiguous=false;
  const staffId='a'.repeat(64);write('ae_counter_settings/'+shopId,{enabled:true,pointsPer100:10,discountType:'none',discountValue:0,minimumBillAmount:10});write('ae_counter_staff/'+staffId,{merchantId:shopId,enabled:true,version:1,mustChangePassword:false});
  r=await call('POST','/api/admin/manual-coupons',{...admin,body:{...admin.body,amount:75},get:()=> 'counter-coupon-key-1234567890'});const counterCoupon=r.body.coupon;
  r=await call('POST','/api/customer/manual-coupons/:code/checkout',{...customer,params:{code:counterCoupon.code},body:{amount:500}});const counterRequest=r.body.request;assert.equal(counterRequest.counterFlow,true);assert.equal(counterRequest.quote.payable,425);
  const counterRoutes={};const app={};for(const method of ['get','post','put','patch','delete'])app[method]=(path,...handlers)=>{counterRoutes[method+' '+path]=handlers.at(-1);};
  require('../backend/counter-staff.cjs').registerCounterStaff(app,{database,supabase,auth,merchantRole,customerAuth,normalizePhone:v=>v,signingSecret:()=> 'x'.repeat(64),discount:()=>({amount:0}),points:()=>50,pushCustomer:async()=>{},sendPush:async()=>{},background:()=>{},checkout:async row=>{
    assert.equal(row.couponCode,counterCoupon.code,'counter must forward the coupon into checkout');
    const result=await checkoutWithCoupon({database,code:row.couponCode,merchantId:row.merchantId,customerId:'customer',bill:row.amount,discount:0,rate:10,pointsToRedeem:0,operationKey:'coupon-request-'+row.requestId,run:async()=>{checkouts++;return{data:[{order_id:'counter_order'}]};}});return{status:201,body:{success:true,purchase:result.data[0],discountAmount:result.couponDiscount}};
  }});
  const response={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await counterRoutes['post /api/counter/requests/:id/decision']({counter:{id:staffId,name:'Staff',merchantId:shopId,version:1},params:{id:counterRequest.id},body:{action:'confirm',revision:counterRequest.revision}},response);
  assert.equal(response.code,200);assert.equal(response.body.status,'completed');assert.equal(docs.get('ae_shop_requests/'+counterRequest.id).quote.discountAmount,75);assert.equal(docs.get('ae_customer_manual_coupons/customer/coupons/'+counterCoupon.code).status,'redeemed');
  console.log('PASS: phone lookup, admin-only manual issue, chosen shop/value, repeat-send protection, ownership, fixed checkout destination, atomic single redemption and preserved automatic coupons');
})().catch(e=>{console.error(e);process.exitCode=1;});
