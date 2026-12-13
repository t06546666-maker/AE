const assert=require('node:assert/strict');
const {registerCounterCoupons}=require('../backend/counter-coupons.cjs');
const {checkoutWithCoupon}=require('../backend/checkout-coupon.cjs');
const docs=new Map();let generated=0;
const ref=path=>({path,id:path.split('/').at(-1),collection:name=>collection(path+'/'+name),get:async()=>snap(path),set:async(v,o)=>write(path,v,o),update:async v=>write(path,v,{merge:true})});
const snap=path=>({id:path.split('/').at(-1),exists:docs.has(path),data:()=>structuredClone(docs.get(path))});
const write=(path,v,o)=>docs.set(path,structuredClone(o?.merge?{...(docs.get(path)||{}),...v}:v));
function collection(path){return{doc:id=>ref(path+'/'+(id||String(++generated).padStart(20,'0'))),orderBy(){return this;},limit(){return this;},get:async()=>({docs:[...docs.keys()].filter(k=>k.startsWith(path+'/')&&k.split('/').length===path.split('/').length+1).map(snap)})};}
let queue=Promise.resolve();const store={collection,runTransaction(fn){const job=queue.then(async()=>{const writes=[];const tx={get:async r=>snap(r.path),set:(r,v,o)=>writes.push([r.path,v,o]),update:(r,v)=>writes.push([r.path,v,{merge:true}]),create:(r,v)=>{if(docs.has(r.path))throw Error('Already exists');writes.push([r.path,v]);}};const value=await fn(tx);writes.forEach(args=>write(...args));return value;});queue=job.catch(()=>{});return job;}};const database=async()=>store;

const merchant='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',id='a'.repeat(20),code='b'.repeat(32),routes={};
const staffAuth=()=>{},ready=()=>{};
registerCounterCoupons({post(path,...handlers){routes[path]=handlers;}},{staffAuth,ready,database,subscriptionAccess:async()=>{}});
const path='/api/counter/requests/:id/coupon';assert.equal(routes[path][0],staffAuth);assert.equal(routes[path][1],ready);
const couponPath='ae_customer_manual_coupons/customer/coupons/'+code,requestPath='ae_shop_requests/'+id;
const coupon={customerId:'customer',merchantId:merchant,value:75,revealed:true,status:'available',expiresAt:new Date(Date.now()+86400000).toISOString()};
const row={merchantId:merchant,customerId:'customer',customerCode:'C001',counterFlow:true,status:'pending',revision:1,amount:90,quote:{discountAmount:10,payable:80},expiresAt:Date.now()+600000};
function reset(){write(couponPath,coupon);write(requestPath,row);write('ae_coupon_codes/'+code,{customerId:'customer',manualCouponId:code});write('ae_counter_staff/staff',{merchantId:merchant,enabled:true,version:1});write('ae_counter_settings/'+merchant,{enabled:true});}
async function call(body,merchantId=merchant){const req={params:{id},counter:{id:'staff',merchantId,version:1},body},res={code:200,set(){},status(c){this.code=c;return this;},json(b){this.body=b;return this;}};await routes[path].at(-1)(req,res);return res;}
(async()=>{
 reset();let r=await call({code,revision:1});assert.equal(r.code,200);assert.equal(r.body.value,75);assert.equal(r.body.request.revision,2);assert.equal(docs.get(couponPath).status,'available','attaching must not consume coupon');assert.equal(docs.get(requestPath).quote.payable,80,'base shop rules retained');
 r=await call({code:null,revision:1});assert.equal(r.code,409,'stale form cannot change coupon');
 r=await call({code:null,revision:2});assert.equal(r.code,200);assert.equal(docs.get(requestPath).couponCode,null);
 for(const changes of [{merchantId:other},{customerId:'other'},{status:'redeemed'},{expiresAt:new Date(0).toISOString()}]){reset();if(changes.customerId)write('ae_coupon_codes/'+code,{customerId:'other',manualCouponId:code});else write(couponPath,{...coupon,...changes});r=await call({code,revision:1});assert.notEqual(r.code,200);}
 for(const changes of [{awaitingStaffAmount:true},{status:'completed'},{amount:50},{revision:2}]){reset();write(requestPath,{...row,...changes});assert.notEqual((await call({code,revision:1})).code,200);}
 reset();assert.notEqual((await call({code,revision:1},other)).code,200);
 reset();await call({code,revision:1});let purchases=0;
 const args={database,code,merchantId:merchant,customerId:'customer',bill:90,discount:10,rate:10,pointsToRedeem:0,operationKey:id,run:async()=>{purchases++;return{data:[{order_id:'order'}]};}};
 const result=await checkoutWithCoupon(args);assert.equal(result.couponDiscount,75);assert.equal(docs.get(couponPath).amountPayable,5);assert.equal(docs.get(couponPath).status,'redeemed');await checkoutWithCoupon(args);assert.equal(purchases,1);
 console.log('PASS: normal staff checkout coupon attachment/removal, amount below ₹100, shop/customer isolation, expiry, stale revisions, pending-only, final redemption and retry safety');
})().catch(e=>{console.error(e);process.exitCode=1;});
